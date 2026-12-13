import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { type Request, Router } from 'express';
import { z } from 'zod';
import { createTemporaryAccount } from '../auth/accounts.ts';
import { HttpError, noStore, requireAuth } from '../auth/middleware.ts';
import { username as usernameSchema } from '../auth/routes.ts';
import { db } from '../db/index.ts';
import { boardColumns, intakeItems, modules, projectMembers, projects, taskAssignees, taskModules, tasks, users } from '../db/schema.ts';
import { getSettings } from '../setup/settings.ts';
import { emit, projectUrl } from '../webhooks/deliver.ts';
import {
  type ImportRows, mapPlaneProject, memberName, type PlaneDump, suggestUsername, usernameCandidates,
} from './mapPlane.ts';
import {
  type PlaneComment, PlaneClient, PlaneError, type PlaneMember, type PlaneProject, parsePlaneUrl,
} from './plane.ts';

// ---------------------------------------------------------------------------
// Jobs: one import at a time per user, held in memory. The token lives only as long as the job.
// The import runs in the background; the web app polls it and can close the dialog meanwhile.
// ---------------------------------------------------------------------------

type ProjectStatus = 'waiting' | 'fetching' | 'saving' | 'done' | 'failed' | 'cancelled';

interface ProjectProgress {
  planeId: string;
  name: string;
  status: ProjectStatus;
  step: string;
  /** For steps with a known size, e.g. comments fetched so far. */
  done: number;
  total: number;
  /** 0..1 for this project as a whole, never going backwards. */
  progress: number;
  /** Rough seconds left for this project, once the amount of work is known. */
  etaSeconds?: number;
  shipProjectId?: string;
  stats?: ImportRows['stats'];
  error?: string;
}

/** An account made for a Plane member during the import, with its temporary password. */
interface CreatedAccount {
  planeName: string;
  username: string;
  /** Shown to the importer to hand on; the account must change it on first sign-in. */
  password: string;
}

interface Job {
  id: string;
  userId: string;
  /** When registration is closed, only admins may create accounts for Plane members. */
  canCreateAccounts: boolean;
  status: 'running' | 'done' | 'failed' | 'cancelled';
  startedAt: number;
  finishedAt?: number;
  cancelRequested: boolean;
  /** What the job does before it starts on the projects, e.g. creating accounts. */
  step?: string;
  projects: ProjectProgress[];
  accounts: CreatedAccount[];
  /** People whose chosen username could not be used, so they were left unassigned. */
  accountProblems: string[];
  error?: string;
}

const jobs = new Map<string, Job>();
const KEEP_FINISHED_MS = 60 * 60 * 1000;

function sweepJobs() {
  const now = Date.now();
  for (const [id, job] of jobs) if (job.finishedAt && now - job.finishedAt > KEEP_FINISHED_MS) jobs.delete(id);
}

class CancelledError extends Error {}

const message = (err: unknown) =>
  err instanceof PlaneError || err instanceof HttpError ? err.message : 'Something went wrong while importing';

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

const connectBody = z.object({
  /** Any page of the Plane workspace, e.g. https://plane.example.com/acme/projects/ */
  url: z.string().trim().min(1).max(2000),
  token: z.string().trim().min(8).max(500),
});
const startBody = connectBody.extend({
  projectIds: z.array(z.string().min(1).max(64)).min(1).max(200),
  comments: z.boolean().default(true),
  /**
   * Who each Plane member becomes in ship: an existing username to link, a new username to create
   * an account for, or null to leave them out. Members not listed are matched by username if possible.
   */
  people: z
    .array(z.object({ planeId: z.string().min(1).max(64), username: usernameSchema.nullable() }))
    .max(500)
    .default([]),
});

function connect(body: z.infer<typeof connectBody>) {
  const target = parsePlaneUrl(body.url);
  if (!target) throw new HttpError(400, 'Paste the address of your Plane workspace, e.g. https://plane.example.com/my-team');
  return { target, client: new PlaneClient(target.baseUrl, body.token, target.workspace) };
}

const userId = (req: Request) => req.auth!.user.id;

const canCreateAccounts = async (req: Request) =>
  req.auth!.user.isAdmin || (await getSettings()).registrationOpen;

// ---------------------------------------------------------------------------
// Progress
// ---------------------------------------------------------------------------

/** Lists read before the size of the rest is known: states, labels, work items, modules, cycles, intake, members. */
const LIST_CALLS = 7;
/** Share of a project's bar spent on those lists; the rest is split by the number of calls still to make. */
const LIST_SHARE = 0.08;

/**
 * Tracks one project's work in units (one Plane call each, plus a few for saving) and turns it into a
 * steadily rising fraction. The units are only known once the lists are in, so the bar has two parts.
 */
class ProjectMeter {
  private listsDone = 0;
  private unitsDone = 0;
  private unitsTotal = 0;
  private unitsStartedAt = 0;
  private readonly progress: ProjectProgress;

  constructor(progress: ProjectProgress) {
    this.progress = progress;
  }

  step(text: string, done = 0, total = 0) {
    Object.assign(this.progress, { step: text, done, total });
  }

  listDone() {
    this.listsDone = Math.min(LIST_CALLS, this.listsDone + 1);
    this.update();
  }

  /** Called once the lists are in, with the number of units still to do. */
  plan(units: number) {
    this.listsDone = LIST_CALLS;
    this.unitsTotal = Math.max(1, units);
    this.unitsStartedAt = Date.now();
    this.update();
  }

  unitDone(count = 1) {
    this.unitsDone = Math.min(this.unitsTotal, this.unitsDone + count);
    this.update();
  }

  private update() {
    const lists = (this.listsDone / LIST_CALLS) * LIST_SHARE;
    const units = this.unitsTotal ? (this.unitsDone / this.unitsTotal) * (1 - LIST_SHARE) : 0;
    this.progress.progress = Math.max(this.progress.progress, Math.min(0.99, lists + units));
    // Plane is rate limited, so the pace so far is a fair guess for the rest.
    const elapsed = (Date.now() - this.unitsStartedAt) / 1000;
    if (this.unitsTotal && this.unitsDone >= 3 && elapsed > 2) {
      this.progress.etaSeconds = Math.round(((this.unitsTotal - this.unitsDone) * elapsed) / this.unitsDone);
    }
  }
}

const finished = (status: ProjectStatus) => status === 'done' || status === 'failed' || status === 'cancelled';

function jobProgress(job: Job) {
  if (!job.projects.length) return 0;
  const sum = job.projects.reduce((total, p) => total + (finished(p.status) ? 1 : p.progress), 0);
  return sum / job.projects.length;
}

// ---------------------------------------------------------------------------
// Fetch, map and save one project
// ---------------------------------------------------------------------------

async function matchShipUsers(members: PlaneMember[]): Promise<Map<string, string>> {
  const candidates = new Map(members.map((m) => [m.id, usernameCandidates(m)]));
  const all = [...new Set([...candidates.values()].flat())];
  if (!all.length) return new Map();
  const found = await db.select({ id: users.id, username: users.username }).from(users).where(inArray(users.username, all));
  const byName = new Map(found.map((u) => [u.username, u.id]));
  const out = new Map<string, string>();
  for (const [planeId, names] of candidates) {
    const match = names.map((n) => byName.get(n)).find(Boolean);
    if (match) out.set(planeId, match);
  }
  return out;
}

/** Units the save step counts for, so a big project's save shows on the bar too. */
const saveUnits = (issueCount: number) => Math.max(2, Math.ceil(issueCount / 100));

async function fetchProject(
  client: PlaneClient,
  project: PlaneProject,
  members: PlaneMember[],
  withComments: boolean,
  meter: ProjectMeter,
): Promise<PlaneDump> {
  const planeId = project.id;
  const list = async <T>(text: string, read: () => Promise<T>) => {
    meter.step(text);
    const result = await read();
    meter.listDone();
    return result;
  };

  const states = await list('Reading states', () => client.states(planeId));
  const labels = await list('Reading labels', () => client.labels(planeId));
  const issues = await list('Reading work items', () => client.issues(planeId));
  const planeModules = await list('Reading modules', () => client.modules(planeId));
  const cycles = await list('Reading cycles', () => client.cycles(planeId));
  const intake = await list('Reading intake', () => client.intake(planeId));
  const projectMembersList = await list('Reading members', () => client.projectMembers(planeId));

  meter.plan(planeModules.length + cycles.length + (withComments ? issues.length : 0) + saveUnits(issues.length));

  const moduleIssues = new Map<string, string[]>();
  for (const [i, m] of planeModules.entries()) {
    meter.step('Reading module items', i, planeModules.length);
    moduleIssues.set(m.id, (await client.moduleIssues(planeId, m.id)).map((row) => issueIdOf(row)));
    meter.unitDone();
  }

  const cycleIssues = new Map<string, string[]>();
  for (const [i, c] of cycles.entries()) {
    meter.step('Reading cycle items', i, cycles.length);
    cycleIssues.set(c.id, (await client.cycleIssues(planeId, c.id)).map((row) => issueIdOf(row)));
    meter.unitDone();
  }

  const comments = new Map<string, PlaneComment[]>();
  if (withComments) {
    for (const [i, issue] of issues.entries()) {
      meter.step('Reading comments', i, issues.length);
      comments.set(issue.id, await client.comments(planeId, issue.id));
      meter.unitDone();
    }
  }

  return {
    project,
    states,
    labels,
    issues,
    comments,
    modules: planeModules,
    moduleIssues,
    cycles,
    cycleIssues,
    intake,
    members,
    projectMembers: projectMembersList,
  };
}

/** Module/cycle membership endpoints return either the work item itself or a link row pointing at it. */
function issueIdOf(row: { id: string; issue?: unknown }): string {
  return typeof row.issue === 'string' ? row.issue : row.id;
}

function chunks<T>(rows: T[], size = 500): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}

/**
 * Everything for one project in one transaction, so a failure leaves nothing half-imported.
 * Accounts made by this import join straight away; existing people get an invitation to accept.
 */
async function saveProject(ownerId: string, rows: ImportRows, createdIds: Set<string>) {
  await db.transaction(async (tx) => {
    const projectId = rows.project.id;
    await tx.insert(projects).values({ ...rows.project, ownerId });
    await tx.insert(boardColumns).values(rows.columns.map((c) => ({ ...c, projectId })));
    for (const part of chunks(rows.modules)) await tx.insert(modules).values(part.map((m) => ({ ...m, projectId })));
    for (const part of chunks(rows.tasks)) await tx.insert(tasks).values(part.map((t) => ({ ...t, projectId })));
    // Invitations stay pending until accepted; assignments to pending people show once they accept.
    for (const part of chunks(rows.invites)) {
      await tx
        .insert(projectMembers)
        .values(
          part.map((i) => ({
            projectId,
            userId: i.userId,
            role: i.role,
            invitedBy: ownerId,
            status: createdIds.has(i.userId) ? ('accepted' as const) : ('pending' as const),
          })),
        )
        .onConflictDoNothing();
    }
    for (const part of chunks(rows.assignees)) await tx.insert(taskAssignees).values(part).onConflictDoNothing();
    for (const part of chunks(rows.taskModules)) await tx.insert(taskModules).values(part).onConflictDoNothing();
    for (const part of chunks(rows.intake)) await tx.insert(intakeItems).values(part.map((i) => ({ ...i, projectId })));
  });
}

// ---------------------------------------------------------------------------
// People: link Plane members to ship accounts, creating placeholder accounts where asked
// ---------------------------------------------------------------------------

type PersonChoice = z.infer<typeof startBody>['people'][number];

/**
 * Resolves the importer's choices to ship user ids. Existing usernames are linked (and invited as usual);
 * new ones get an account with a temporary password that must be changed on first sign-in.
 * Returns the ids of the accounts it created, whose memberships need no accepting.
 */
async function resolvePeople(
  job: Job,
  members: PlaneMember[],
  choices: PersonChoice[],
  shipUsers: Map<string, string>,
): Promise<Set<string>> {
  const created = new Set<string>();
  const wanted = choices.filter((c): c is PersonChoice & { username: string } => c.username !== null);
  if (!wanted.length) return created;
  const nameOf = new Map(members.map((m) => [m.id, memberName(m)]));
  const names = [...new Set(wanted.map((c) => c.username))];
  const existing = await db.select({ id: users.id, username: users.username }).from(users).where(inArray(users.username, names));
  const idByName = new Map(existing.map((u) => [u.username, u.id]));

  for (const [i, choice] of wanted.entries()) {
    if (job.cancelRequested) throw new CancelledError();
    job.step = `Setting up accounts ${i + 1} of ${wanted.length}`;
    let id = idByName.get(choice.username);
    if (!id && !job.canCreateAccounts) {
      job.accountProblems.push(`@${choice.username} has no account, and only an admin can create one`);
    } else if (!id) {
      const account = await createTemporaryAccount(choice.username);
      if (account) {
        id = account.id;
        created.add(id);
        job.accounts.push({
          planeName: nameOf.get(choice.planeId) ?? choice.username, username: choice.username, password: account.password,
        });
      } else {
        // Taken between the preview and now: link to that account instead of failing the import.
        const [taken] = await db.select({ id: users.id }).from(users).where(eq(users.username, choice.username));
        id = taken?.id;
        if (!id) job.accountProblems.push(`Could not create @${choice.username}`);
      }
      if (id) idByName.set(choice.username, id);
    }
    if (id) shipUsers.set(choice.planeId, id);
  }
  job.step = undefined;
  return created;
}

async function runJob(
  job: Job,
  client: PlaneClient,
  chosen: PlaneProject[],
  withComments: boolean,
  people: PersonChoice[],
) {
  // Every Plane call checks for a cancel, so stopping takes effect within one request.
  client.onRequest = () => {
    if (job.cancelRequested) throw new CancelledError();
  };
  const skipRest = (step: string, status: ProjectStatus, error?: string) => {
    for (const rest of job.projects) if (rest.status === 'waiting') Object.assign(rest, { status, step, error });
  };
  const clear = { etaSeconds: undefined, done: 0, total: 0 };
  try {
    job.step = 'Reading members';
    const members = await client.workspaceMembers();
    // People the importer made a choice for (including "leave out") are not matched automatically.
    const decided = new Set(people.map((p) => p.planeId));
    const shipUsers = await matchShipUsers(members.filter((m) => !decided.has(m.id)));
    const createdIds = await resolvePeople(job, members, people, shipUsers);
    job.step = undefined;
    for (const [index, progress] of job.projects.entries()) {
      if (job.cancelRequested) break;
      const meter = new ProjectMeter(progress);
      try {
        progress.status = 'fetching';
        const dump = await fetchProject(client, chosen[index]!, members, withComments, meter);
        // Project members can include people the workspace listing left out (e.g. guests).
        const extra = dump.projectMembers.filter((m) => !shipUsers.has(m.id) && !decided.has(m.id));
        for (const [planeId, shipId] of await matchShipUsers(extra)) shipUsers.set(planeId, shipId);

        // From here the project is saved as a whole; a cancel waits for it to finish.
        progress.status = 'saving';
        meter.step('Saving to ship');
        const rows = mapPlaneProject(dump, { ownerId: job.userId, shipUsers });
        // Accounts made by this import join directly; only existing people get an invitation.
        rows.stats.invites = rows.invites.filter((i) => !createdIds.has(i.userId)).length;
        await saveProject(job.userId, rows, createdIds);
        // One event for the whole project, not one for each imported item.
        emit(async () => {
          const [importer] = await db.select({ username: users.username }).from(users).where(eq(users.id, job.userId));
          return {
            event: 'project.created',
            actor: { id: job.userId, username: importer?.username ?? '' },
            project: { id: rows.project.id, name: rows.project.name },
            url: projectUrl(rows.project.id),
          };
        });
        Object.assign(progress, {
          ...clear, status: 'done', step: 'Imported', progress: 1, shipProjectId: rows.project.id, stats: rows.stats,
        });
      } catch (err) {
        if (err instanceof CancelledError) {
          Object.assign(progress, { ...clear, status: 'cancelled', step: 'Cancelled' });
          break;
        }
        if (!(err instanceof PlaneError || err instanceof HttpError)) console.error('Plane import failed', err);
        Object.assign(progress, { ...clear, status: 'failed', step: 'Failed', error: message(err) });
        // A bad token or unreachable server will fail every project the same way.
        if (err instanceof PlaneError && (err.status === 401 || err.status === 502)) {
          skipRest('Skipped', 'failed', err.message);
          break;
        }
      }
    }
    if (job.cancelRequested) {
      skipRest('Cancelled', 'cancelled');
      job.status = 'cancelled';
    } else {
      job.status = job.projects.some((p) => p.status === 'done') ? 'done' : 'failed';
    }
  } catch (err) {
    if (err instanceof CancelledError) {
      skipRest('Cancelled', 'cancelled');
      job.status = 'cancelled';
    } else {
      if (!(err instanceof PlaneError)) console.error('Plane import failed', err);
      job.status = 'failed';
      job.error = message(err);
      skipRest('Skipped', 'failed', job.error);
    }
  } finally {
    client.onRequest = undefined;
    job.finishedAt = Date.now();
  }
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

export const importRouter = Router();
importRouter.use(noStore, requireAuth);

/** Checks the URL and token and lists the workspace's projects. */
importRouter.post('/plane/preview', async (req, res) => {
  const body = connectBody.parse(req.body);
  const { target, client } = connect(body);
  let planeProjects;
  try {
    planeProjects = await client.projects();
  } catch (err) {
    if (err instanceof PlaneError && err.status === 404) {
      throw new HttpError(400, `No workspace "${target.workspace}" at ${target.baseUrl}. Check the address.`);
    }
    if (err instanceof PlaneError) throw new HttpError(err.status === 401 ? 400 : 502, err.message);
    throw err;
  }
  const mine = await db.select({ name: projects.name }).from(projects).where(eq(projects.ownerId, userId(req)));
  const taken = new Set(mine.map((p) => p.name.trim().toLowerCase()));
  res.json({
    baseUrl: target.baseUrl,
    workspace: target.workspace,
    canCreateAccounts: await canCreateAccounts(req),
    people: await previewPeople(client, req.auth!.user.username),
    projects: planeProjects
      .filter((p) => !p.archived_at)
      .map((p) => ({
        id: p.id,
        name: p.name,
        identifier: p.identifier ?? '',
        alreadyInShip: taken.has(p.name.trim().toLowerCase()),
      })),
  });
});

/**
 * Plane members with a suggested ship account: an existing user with a matching username if there is
 * one, otherwise a new username to create.
 */
async function previewPeople(client: PlaneClient, me: string) {
  let members: PlaneMember[];
  try {
    members = await client.workspaceMembers();
  } catch (err) {
    if (err instanceof PlaneError) return [];
    throw err;
  }
  const matched = await matchShipUsers(members);
  const matchedIds = [...new Set(matched.values())];
  const names = matchedIds.length
    ? await db.select({ id: users.id, username: users.username }).from(users).where(inArray(users.id, matchedIds))
    : [];
  const nameById = new Map(names.map((u) => [u.id, u.username]));
  // A cleaned-up suggestion can still collide with someone else's account; say so rather than promise a new one.
  const suggestions = new Map(members.filter((m) => !matched.has(m.id)).map((m) => [m.id, suggestUsername(m)]));
  const taken = suggestions.size
    ? await db.select({ username: users.username }).from(users).where(inArray(users.username, [...new Set(suggestions.values())]))
    : [];
  const takenNames = new Set(taken.map((u) => u.username));
  return members
    .map((m) => {
      const existing = nameById.get(matched.get(m.id) ?? '');
      const username = existing ?? suggestions.get(m.id)!;
      return {
        planeId: m.id,
        name: memberName(m),
        email: m.email ?? '',
        username,
        exists: existing !== undefined || takenNames.has(username),
        isYou: username === me,
      };
    })
    .sort((a, b) => Number(b.isYou) - Number(a.isYou) || a.name.localeCompare(b.name));
}

const latestJob = (uid: string) =>
  [...jobs.values()].filter((j) => j.userId === uid).sort((a, b) => b.startedAt - a.startedAt)[0];

importRouter.post('/plane', async (req, res) => {
  sweepJobs();
  const body = startBody.parse(req.body);
  const running = [...jobs.values()].find((j) => j.userId === userId(req) && j.status === 'running');
  if (running) throw new HttpError(409, 'An import is already running');
  const mayCreate = await canCreateAccounts(req);
  const { client } = connect(body);
  let planeProjects;
  try {
    planeProjects = await client.projects();
  } catch (err) {
    if (err instanceof PlaneError) throw new HttpError(err.status === 401 ? 400 : 502, err.message);
    throw err;
  }
  const chosen = planeProjects.filter((p) => body.projectIds.includes(p.id));
  if (!chosen.length) throw new HttpError(400, 'None of the chosen projects exist in Plane');

  const job: Job = {
    id: randomUUID(),
    userId: userId(req),
    canCreateAccounts: mayCreate,
    status: 'running',
    startedAt: Date.now(),
    cancelRequested: false,
    accounts: [],
    accountProblems: [],
    projects: chosen.map((p) => ({
      planeId: p.id, name: p.name, status: 'waiting', step: 'Waiting', done: 0, total: 0, progress: 0,
    })),
  };
  jobs.set(job.id, job);
  void runJob(job, client, chosen, body.comments, body.people);
  res.status(202).json({ job: serializeJob(job) });
});

/** The user's most recent import, so the web app can pick a running one back up after a reload. */
importRouter.get('/plane/latest', (req, res) => {
  sweepJobs();
  const job = latestJob(userId(req));
  res.json({ job: job ? serializeJob(job) : null });
});

importRouter.get('/plane/:jobId', (req, res) => {
  const job = jobs.get(String(req.params.jobId));
  if (!job || job.userId !== userId(req)) throw new HttpError(404, 'Import not found');
  res.json({ job: serializeJob(job) });
});

/** Stops a running import. Projects already imported stay; one being saved finishes first. */
importRouter.delete('/plane/:jobId', (req, res) => {
  const job = jobs.get(String(req.params.jobId));
  if (!job || job.userId !== userId(req)) throw new HttpError(404, 'Import not found');
  if (job.status === 'running') job.cancelRequested = true;
  res.json({ job: serializeJob(job) });
});

function serializeJob(job: Job) {
  const { userId: _userId, canCreateAccounts: _can, cancelRequested, ...rest } = job;
  return { ...rest, cancelling: cancelRequested && job.status === 'running', progress: jobProgress(job) };
}
