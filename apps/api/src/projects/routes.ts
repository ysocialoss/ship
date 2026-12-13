import { isDeepStrictEqual } from 'node:util';
import { and, asc, eq, inArray, isNull, ne, notInArray, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { type Request, Router } from 'express';
import { z } from 'zod';
import { createTemporaryAccount, resetToTemporaryPassword } from '../auth/accounts.ts';
import { HttpError, noStore, requireAdmin, requireAuth } from '../auth/middleware.ts';
import { username as usernameSchema } from '../auth/routes.ts';
import { db } from '../db/index.ts';
import {
  boardColumns,
  columnColors,
  defaultBoardColumns,
  intakeItems,
  modules,
  type Project,
  projectMembers,
  projects,
  sessions,
  taskAssignees,
  taskModules,
  tasks,
  taskUrgencies,
  users,
} from '../db/schema.ts';
import { dropEdits, emit, emitEdit, projectUrl } from '../webhooks/deliver.ts';

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

const id = z.uuid();
const name = z.string().trim().min(1).max(200);
const description = z.string().max(20_000);
const role = z.enum(['viewer', 'commenter', 'editor']);
const color = z.enum(columnColors);

/** Clients may pick the id (they create items optimistically); otherwise the database does. */
const projectCreate = z.object({ id: id.optional(), name, description: description.optional() });
const projectPatch = z
  .object({ name, description, linkAccess: z.enum(['restricted', 'anyone']), linkRole: role })
  .partial();
const inviteBody = z.object({
  usernames: z.array(z.string().trim().toLowerCase().min(1).max(64)).min(1).max(50),
  role,
});
const memberPatch = z.object({ role });

const checklistItem = z.object({ id: z.string().min(1).max(64), title: z.string().max(500), done: z.boolean() });
const taskFields = z.object({
  columnId: id,
  position: z.number().int().min(0),
  title: z.string().max(200),
  description,
  labels: z.string().max(1000),
  assigneeIds: z
    .array(id)
    .max(20)
    .transform((v) => [...new Set(v)]),
  dueDate: z.union([z.literal(''), z.iso.date()]),
  urgency: z.enum(taskUrgencies),
  moduleIds: z
    .array(id)
    .max(100)
    .transform((v) => [...new Set(v)]),
  checklist: z.array(checklistItem).max(500),
});
const taskCreate = taskFields
  .partial()
  .extend({ id: id.optional(), title: taskFields.shape.title, columnId: taskFields.shape.columnId });
const taskPatch = taskFields.partial();

const columnFields = z.object({
  title: z.string().trim().min(1).max(100),
  color,
  /** A Blueprint icon name; '' or null clears it. */
  icon: z.union([z.string().regex(/^[a-z0-9-]{1,64}$/), z.literal(''), z.null()]).transform((v) => v || null),
  position: z.number().int().min(0),
});
const columnCreate = columnFields.partial({ color: true, icon: true, position: true }).extend({ id: id.optional() });
const columnPatch = columnFields.partial();

const moduleCreate = z.object({ id: id.optional(), name, description: description.optional() });
const modulePatch = z.object({ name, description }).partial();
const intakeCreate = z.object({ id: id.optional(), title: name, description: description.optional() });
const intakePatch = z.object({ title: name, description }).partial();

const searchQuery = z.object({ q: z.string().trim().toLowerCase().max(64).default('') });

// ---------------------------------------------------------------------------
// Access
// ---------------------------------------------------------------------------

type Role = 'owner' | 'viewer' | 'commenter' | 'editor';
type Need = 'read' | 'edit' | 'own';

function userId(req: Request): string {
  return req.auth!.user.id;
}

function allows(role: Role, need: Need): boolean {
  if (need === 'own') return role === 'owner';
  if (need === 'edit') return role === 'owner' || role === 'editor';
  return true;
}

/**
 * Loads a project the current user owns or has accepted an invitation to. Anything else is a
 * 404, so project ids of other people's projects are never confirmed.
 */
async function projectAccess(req: Request, need: Need): Promise<{ project: Project; role: Role }> {
  const projectId = id.safeParse(req.params.projectId);
  if (!projectId.success) throw new HttpError(404, 'Project not found');
  const [row] = await db
    .select({ project: projects, memberRole: projectMembers.role })
    .from(projects)
    .leftJoin(
      projectMembers,
      and(
        eq(projectMembers.projectId, projects.id),
        eq(projectMembers.userId, userId(req)),
        eq(projectMembers.status, 'accepted'),
      ),
    )
    .where(eq(projects.id, projectId.data));
  if (!row) throw new HttpError(404, 'Project not found');
  const role: Role | null =
    row.project.ownerId === userId(req)
      ? 'owner'
      : (row.memberRole ?? (row.project.linkAccess === 'anyone' ? row.project.linkRole : null));
  if (!role) throw new HttpError(404, 'Project not found');
  if (!allows(role, need)) throw new HttpError(403, need === 'own' ? 'Only the owner can do this' : 'You have view-only access');
  return { project: row.project, role };
}

function paramId(req: Request, key: string): string {
  const parsed = id.safeParse(req.params[key]);
  if (!parsed.success) throw new HttpError(404, 'Not found');
  return parsed.data;
}

async function assertModulesInProject(projectId: string, moduleIds: string[] | undefined) {
  if (!moduleIds?.length) return;
  const found = await db
    .select({ id: modules.id })
    .from(modules)
    .where(and(inArray(modules.id, moduleIds), eq(modules.projectId, projectId)));
  if (found.length !== moduleIds.length) throw new HttpError(400, 'Modules must belong to this project');
}

async function assertColumnInProject(projectId: string, columnId: string | undefined) {
  if (!columnId) return;
  const [found] = await db
    .select({ id: boardColumns.id })
    .from(boardColumns)
    .where(and(eq(boardColumns.id, columnId), eq(boardColumns.projectId, projectId)));
  if (!found) throw new HttpError(400, 'Column does not belong to this project');
}

/** Only people who can open the project (owner or accepted member) can be assigned. */
async function assertAssignable(project: Project, assigneeIds: string[] | undefined) {
  const others = (assigneeIds ?? []).filter((a) => a !== project.ownerId);
  if (!others.length) return;
  const members = await db
    .select({ userId: projectMembers.userId })
    .from(projectMembers)
    .where(
      and(
        eq(projectMembers.projectId, project.id),
        inArray(projectMembers.userId, others),
        eq(projectMembers.status, 'accepted'),
      ),
    );
  if (members.length !== others.length) throw new HttpError(400, 'Assignees must be members of this project');
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** People whose invitation to the project is still pending; their assignments are kept but hidden. */
const pendingMembers = (projectId: string) =>
  db
    .select({ userId: projectMembers.userId })
    .from(projectMembers)
    .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.status, 'pending')));

/** Replaces a task's visible assignees, leaving pending invitees' assignments in place. */
async function setAssignees(tx: Tx, projectId: string, taskId: string, assigneeIds: string[]) {
  await tx
    .delete(taskAssignees)
    .where(and(eq(taskAssignees.taskId, taskId), notInArray(taskAssignees.userId, pendingMembers(projectId))));
  if (assigneeIds.length) {
    await tx
      .insert(taskAssignees)
      .values(assigneeIds.map((userId) => ({ taskId, userId })))
      .onConflictDoNothing();
  }
}

/** Removes someone's assignments in a project when they decline, leave or are removed. */
async function unassignFromProject(tx: Tx, projectId: string, userId: string) {
  await tx
    .delete(taskAssignees)
    .where(
      and(
        eq(taskAssignees.userId, userId),
        inArray(taskAssignees.taskId, tx.select({ id: tasks.id }).from(tasks).where(eq(tasks.projectId, projectId))),
      ),
    );
}

/** Visible assignees (owner or accepted members) for each of the given tasks, in assignment order. */
async function assigneesByTask(project: Project, taskIds: string[], on: Tx | typeof db = db): Promise<Map<string, string[]>> {
  const byTask = new Map<string, string[]>();
  if (!taskIds.length) return byTask;
  const rows = await on
    .select({ taskId: taskAssignees.taskId, userId: taskAssignees.userId })
    .from(taskAssignees)
    .leftJoin(
      projectMembers,
      and(eq(projectMembers.projectId, project.id), eq(projectMembers.userId, taskAssignees.userId)),
    )
    .where(
      and(
        inArray(taskAssignees.taskId, taskIds),
        or(eq(taskAssignees.userId, project.ownerId), eq(projectMembers.status, 'accepted')),
      ),
    )
    .orderBy(asc(taskAssignees.createdAt));
  for (const r of rows) byTask.set(r.taskId, [...(byTask.get(r.taskId) ?? []), r.userId]);
  return byTask;
}

function one<T>(rows: T[], what: string): T {
  const [row] = rows;
  if (!row) throw new HttpError(404, `${what} not found`);
  return row;
}

/** Turns a duplicate client-chosen id into a 409 instead of a 500. */
async function insertOnce<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    const code = (err as { code?: string; cause?: { code?: string } }).cause?.code ?? (err as { code?: string }).code;
    if (code === '23505') throw new HttpError(409, 'Already exists');
    throw err;
  }
}

const owners = alias(users, 'owners');

async function serializeProject(project: Project, role: Role) {
  const [owner] = await db.select({ username: users.username }).from(users).where(eq(users.id, project.ownerId));
  const people = await db
    .select({
      userId: projectMembers.userId,
      username: users.username,
      role: projectMembers.role,
      status: projectMembers.status,
      addedAt: projectMembers.createdAt,
    })
    .from(projectMembers)
    .innerJoin(users, eq(users.id, projectMembers.userId))
    .where(eq(projectMembers.projectId, project.id))
    .orderBy(asc(projectMembers.createdAt));
  const { updatedAt: _updatedAt, ...rest } = project;
  return { ...rest, owner: owner?.username ?? '', myRole: role, people };
}

/** Replaces the modules a task is in. */
async function setModules(tx: Tx, taskId: string, moduleIds: string[]) {
  await tx.delete(taskModules).where(eq(taskModules.taskId, taskId));
  if (moduleIds.length) {
    await tx
      .insert(taskModules)
      .values(moduleIds.map((moduleId) => ({ taskId, moduleId })))
      .onConflictDoNothing();
  }
}

/** Module ids for each of the given tasks, in the order the modules were made. */
async function modulesByTask(taskIds: string[], on: Tx | typeof db = db): Promise<Map<string, string[]>> {
  const byTask = new Map<string, string[]>();
  if (!taskIds.length) return byTask;
  const rows = await on
    .select({ taskId: taskModules.taskId, moduleId: taskModules.moduleId })
    .from(taskModules)
    .innerJoin(modules, eq(modules.id, taskModules.moduleId))
    .where(inArray(taskModules.taskId, taskIds))
    .orderBy(asc(modules.createdAt));
  for (const { taskId, moduleId } of rows) byTask.set(taskId, [...(byTask.get(taskId) ?? []), moduleId]);
  return byTask;
}

const serializeTask = <T extends { id: string }>(t: T, assignees: Map<string, string[]>, inModules: Map<string, string[]>) => ({
  ...t,
  moduleIds: inModules.get(t.id) ?? [],
  assigneeIds: assignees.get(t.id) ?? [],
});

async function serializeOneTask<T extends { id: string }>(project: Project, t: T) {
  return serializeTask(t, await assigneesByTask(project, [t.id]), await modulesByTask([t.id]));
}

// ---------------------------------------------------------------------------
// Webhook events
// ---------------------------------------------------------------------------

/** What every event about a project carries. */
function eventBase(req: Request, project: Project, view?: 'intake') {
  const { id, username } = req.auth!.user;
  return { actor: { id, username }, project: { id: project.id, name: project.name }, url: projectUrl(project.id, view) };
}

async function columnTitle(columnId: string): Promise<string | undefined> {
  const [column] = await db.select({ title: boardColumns.title }).from(boardColumns).where(eq(boardColumns.id, columnId));
  return column?.title;
}

function emitAssigned(req: Request, project: Project, task: { id: string; title: string }, assigneeIds: string[]) {
  if (!assigneeIds.length) return;
  const base = eventBase(req, project);
  emit(async () => {
    const people = await db.select({ username: users.username }).from(users).where(inArray(users.id, assigneeIds));
    return { event: 'task.assigned', ...base, task, people: people.map((p) => p.username) };
  });
}

/** The fields of a patch that differ from what was stored, under the names people see. */
function changedFields<T extends object>(before: T, patch: Partial<T>, labels: Partial<Record<keyof T, string>>): string[] {
  return (Object.keys(labels) as (keyof T)[])
    .filter((key) => patch[key] !== undefined && !isDeepStrictEqual(patch[key], before[key]))
    .map((key) => labels[key]!);
}

const sameIds = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

export const projectsRouter = Router();
projectsRouter.use(noStore, requireAuth);

// Projects and invitations ----------------------------------------------------

/** Projects the user owns or has joined, plus invitations still waiting for an answer. */
projectsRouter.get('/', async (req, res) => {
  const me = userId(req);
  const rows = await db
    .select({ project: projects, memberRole: projectMembers.role })
    .from(projects)
    .leftJoin(
      projectMembers,
      and(eq(projectMembers.projectId, projects.id), eq(projectMembers.userId, me), eq(projectMembers.status, 'accepted')),
    )
    .where(or(eq(projects.ownerId, me), sql`${projectMembers.userId} is not null`))
    .orderBy(asc(projects.createdAt));

  const invites = await db
    .select({
      projectId: projects.id,
      projectName: projects.name,
      owner: owners.username,
      role: projectMembers.role,
      invitedAt: projectMembers.createdAt,
    })
    .from(projectMembers)
    .innerJoin(projects, eq(projects.id, projectMembers.projectId))
    .innerJoin(owners, eq(owners.id, projects.ownerId))
    .where(and(eq(projectMembers.userId, me), eq(projectMembers.status, 'pending')))
    .orderBy(asc(projectMembers.createdAt));

  res.json({
    projects: await Promise.all(
      rows.map((r) => serializeProject(r.project, r.project.ownerId === me ? 'owner' : r.memberRole!)),
    ),
    invites,
  });
});

projectsRouter.post('/', async (req, res) => {
  const body = projectCreate.parse(req.body);
  const project = await insertOnce(() =>
    db.transaction(async (tx) => {
      const [created] = await tx.insert(projects).values({ ...body, ownerId: userId(req) }).returning();
      await tx
        .insert(boardColumns)
        .values(defaultBoardColumns.map((c, position) => ({ ...c, position, projectId: created!.id })));
      return created;
    }),
  );
  emit({ event: 'project.created', ...eventBase(req, project!) });
  res.status(201).json({ project: await serializeProject(project!, 'owner') });
});

projectsRouter.post('/:projectId/invite/accept', async (req, res) => {
  const projectId = paramId(req, 'projectId');
  one(
    await db
      .update(projectMembers)
      .set({ status: 'accepted' })
      .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId(req)), eq(projectMembers.status, 'pending')))
      .returning({ projectId: projectMembers.projectId }),
    'Invitation',
  );
  const { project, role } = await projectAccess(req, 'read');
  emit({ event: 'member.joined', ...eventBase(req, project) });
  res.json({ project: await serializeProject(project, role) });
});

projectsRouter.post('/:projectId/invite/decline', async (req, res) => {
  const projectId = paramId(req, 'projectId');
  await db.transaction(async (tx) => {
    one(
      await tx
        .delete(projectMembers)
        .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId(req)), eq(projectMembers.status, 'pending')))
        .returning({ projectId: projectMembers.projectId }),
      'Invitation',
    );
    await unassignFromProject(tx, projectId, userId(req));
  });
  res.status(204).end();
});

/** Project plus all of its data (tasks, modules, intake), matching the client's ProjectData. */
projectsRouter.get('/:projectId', async (req, res) => {
  const { project, role } = await projectAccess(req, 'read');
  const [columnRows, taskRows, moduleRows, intakeRows] = await Promise.all([
    db
      .select()
      .from(boardColumns)
      .where(eq(boardColumns.projectId, project.id))
      .orderBy(asc(boardColumns.position), asc(boardColumns.createdAt)),
    db.select().from(tasks).where(eq(tasks.projectId, project.id)).orderBy(asc(tasks.position), asc(tasks.createdAt)),
    db.select().from(modules).where(eq(modules.projectId, project.id)).orderBy(asc(modules.createdAt)),
    db.select().from(intakeItems).where(eq(intakeItems.projectId, project.id)).orderBy(asc(intakeItems.createdAt)),
  ]);
  const taskIds = taskRows.map((t) => t.id);
  const [assignees, inModules] = await Promise.all([assigneesByTask(project, taskIds), modulesByTask(taskIds)]);
  res.json({
    project: await serializeProject(project, role),
    data: {
      columns: columnRows,
      tasks: taskRows.map((t) => serializeTask(t, assignees, inModules)),
      modules: moduleRows,
      intake: intakeRows,
    },
  });
});

projectsRouter.patch('/:projectId', async (req, res) => {
  const body = projectPatch.parse(req.body);
  // Renaming is editing; changing who can open the project is the owner's call.
  const sharing = body.linkAccess !== undefined || body.linkRole !== undefined;
  const { project, role } = await projectAccess(req, sharing ? 'own' : 'edit');
  const [updated] = await db.update(projects).set(body).where(eq(projects.id, project.id)).returning();
  const changes = changedFields(project, body, { name: 'name', description: 'description' });
  if (updated && changes.length) emitEdit({ event: 'project.updated', ...eventBase(req, updated), changes });
  res.json({ project: await serializeProject(updated!, role) });
});

projectsRouter.delete('/:projectId', async (req, res) => {
  const { project } = await projectAccess(req, 'own');
  await db.delete(projects).where(eq(projects.id, project.id));
  dropEdits(project.id);
  emit({ event: 'project.deleted', ...eventBase(req, project), url: undefined });
  res.status(204).end();
});

// Members -------------------------------------------------------------------

/** Invites existing users by username. Each one sees the project as a pending invitation. */
projectsRouter.post('/:projectId/members', async (req, res) => {
  const { project, role } = await projectAccess(req, 'own');
  const body = inviteBody.parse(req.body);
  const usernames = [...new Set(body.usernames.map((u) => u.replace(/^@/, '').normalize('NFKC')))];
  const found = await db
    .select({ id: users.id, username: users.username })
    .from(users)
    .where(and(inArray(users.username, usernames), ne(users.id, project.ownerId), isNull(users.retiredAt)));
  const missing = usernames.filter((u) => !found.some((f) => f.username === u));
  if (missing.length) throw new HttpError(400, `No user named ${missing.map((u) => '@' + u).join(', ')}`);
  const invited = await db
    .insert(projectMembers)
    .values(found.map((u) => ({ projectId: project.id, userId: u.id, role: body.role, invitedBy: userId(req) })))
    .onConflictDoNothing()
    .returning({ userId: projectMembers.userId });
  if (invited.length) {
    const people = found.filter((u) => invited.some((i) => i.userId === u.id)).map((u) => u.username);
    emit({ event: 'member.invited', ...eventBase(req, project), people });
  }
  res.json({ project: await serializeProject(project, role) });
});

projectsRouter.patch('/:projectId/members/:userId', async (req, res) => {
  const { project, role } = await projectAccess(req, 'own');
  const body = memberPatch.parse(req.body);
  one(
    await db
      .update(projectMembers)
      .set(body)
      .where(and(eq(projectMembers.projectId, project.id), eq(projectMembers.userId, paramId(req, 'userId'))))
      .returning({ userId: projectMembers.userId }),
    'Member',
  );
  res.json({ project: await serializeProject(project, role) });
});

/** The owner removes someone (or withdraws an invitation), or a member leaves. */
projectsRouter.delete('/:projectId/members/:userId', async (req, res) => {
  const target = paramId(req, 'userId');
  const { project } = await projectAccess(req, target === userId(req) ? 'read' : 'own');
  await db.transaction(async (tx) => {
    one(
      await tx
        .delete(projectMembers)
        .where(and(eq(projectMembers.projectId, project.id), eq(projectMembers.userId, target)))
        .returning({ userId: projectMembers.userId }),
      'Member',
    );
    // Someone who can no longer open the project shouldn't stay assigned to its work.
    await unassignFromProject(tx, project.id, target);
  });
  res.status(204).end();
});

// Board columns -------------------------------------------------------------

projectsRouter.post('/:projectId/columns', async (req, res) => {
  const { project } = await projectAccess(req, 'edit');
  const body = columnCreate.parse(req.body);
  const [column] = await insertOnce(() => db.insert(boardColumns).values({ ...body, projectId: project.id }).returning());
  res.status(201).json({ column });
});

projectsRouter.patch('/:projectId/columns/:itemId', async (req, res) => {
  const { project } = await projectAccess(req, 'edit');
  const body = columnPatch.parse(req.body);
  const rows = await db
    .update(boardColumns)
    .set(body)
    .where(and(eq(boardColumns.id, paramId(req, 'itemId')), eq(boardColumns.projectId, project.id)))
    .returning();
  res.json({ column: one(rows, 'Column') });
});

/** Refused while the column still holds work items, and for a project's last column. */
projectsRouter.delete('/:projectId/columns/:itemId', async (req, res) => {
  const { project } = await projectAccess(req, 'edit');
  const columnId = paramId(req, 'itemId');
  await db.transaction(async (tx) => {
    const [held] = await tx
      .select({ id: tasks.id })
      .from(tasks)
      .where(and(eq(tasks.projectId, project.id), eq(tasks.columnId, columnId)))
      .limit(1);
    if (held) throw new HttpError(409, 'Move the work items out of this column first');
    const others = await tx
      .select({ id: boardColumns.id })
      .from(boardColumns)
      .where(and(eq(boardColumns.projectId, project.id), ne(boardColumns.id, columnId)))
      .limit(1);
    if (!others.length) throw new HttpError(409, 'A board needs at least one column');
    one(
      await tx
        .delete(boardColumns)
        .where(and(eq(boardColumns.id, columnId), eq(boardColumns.projectId, project.id)))
        .returning({ id: boardColumns.id }),
      'Column',
    );
  });
  res.status(204).end();
});

// Tasks ---------------------------------------------------------------------

projectsRouter.post('/:projectId/tasks', async (req, res) => {
  const { project } = await projectAccess(req, 'edit');
  const body = taskCreate.parse(req.body);
  await assertColumnInProject(project.id, body.columnId);
  await assertModulesInProject(project.id, body.moduleIds);
  const { assigneeIds, moduleIds, ...fields } = body;
  await assertAssignable(project, assigneeIds);
  const task = await insertOnce(() =>
    db.transaction(async (tx) => {
      const [created] = await tx.insert(tasks).values({ ...fields, projectId: project.id }).returning();
      if (assigneeIds?.length) await setAssignees(tx, project.id, created!.id, assigneeIds);
      if (moduleIds?.length) await setModules(tx, created!.id, moduleIds);
      return created!;
    }),
  );
  const about = { id: task.id, title: task.title };
  const base = eventBase(req, project);
  emit(async () => ({ event: 'task.created', ...base, task: about, to: await columnTitle(task.columnId) }));
  emitAssigned(req, project, about, assigneeIds ?? []);
  res.status(201).json({ task: await serializeOneTask(project, task) });
});

projectsRouter.patch('/:projectId/tasks/:itemId', async (req, res) => {
  const { project } = await projectAccess(req, 'edit');
  const body = taskPatch.parse(req.body);
  await assertColumnInProject(project.id, body.columnId);
  await assertModulesInProject(project.id, body.moduleIds);
  const { assigneeIds, moduleIds, ...fields } = body;
  await assertAssignable(project, assigneeIds);
  const taskId = paramId(req, 'itemId');
  const { task, before } = await db.transaction(async (tx) => {
    const [stored] = await tx
      .select()
      .from(tasks)
      .where(and(eq(tasks.id, taskId), eq(tasks.projectId, project.id)))
      .for('update');
    const before = {
      task: one(stored ? [stored] : [], 'Task'),
      assigneeIds: assigneeIds ? (await assigneesByTask(project, [taskId], tx)).get(taskId) ?? [] : [],
      moduleIds: moduleIds ? (await modulesByTask([taskId], tx)).get(taskId) ?? [] : [],
    };
    // An assignee- or module-only change still touches the row, so updatedAt moves and a missing task is a 404.
    const rows = await tx
      .update(tasks)
      .set({ ...fields, updatedAt: new Date() })
      .where(and(eq(tasks.id, taskId), eq(tasks.projectId, project.id)))
      .returning();
    const updated = one(rows, 'Task');
    if (assigneeIds) await setAssignees(tx, project.id, taskId, assigneeIds);
    if (moduleIds) await setModules(tx, taskId, moduleIds);
    return { task: updated, before };
  });
  const about = { id: task.id, title: task.title };
  const base = eventBase(req, project);
  if (task.columnId !== before.task.columnId) {
    emit(async () => ({
      event: 'task.moved',
      ...base,
      task: about,
      from: await columnTitle(before.task.columnId),
      to: await columnTitle(task.columnId),
    }));
  }
  const assigned = (assigneeIds ?? []).filter((a) => !before.assigneeIds.includes(a));
  emitAssigned(req, project, about, assigned);
  const changes = changedFields(before.task, fields, {
    title: 'title', description: 'description', labels: 'labels', dueDate: 'due date', urgency: 'urgency', checklist: 'checklist',
  });
  if (moduleIds && !sameIds(moduleIds, before.moduleIds)) changes.push('modules');
  // Being assigned has its own event.
  if (assigneeIds && before.assigneeIds.some((a) => !assigneeIds.includes(a))) changes.push('assignees');
  if (changes.length) emitEdit({ event: 'task.updated', ...base, task: about, changes });
  res.json({ task: await serializeOneTask(project, task) });
});

projectsRouter.delete('/:projectId/tasks/:itemId', async (req, res) => {
  const { project } = await projectAccess(req, 'edit');
  const task = one(
    await db
      .delete(tasks)
      .where(and(eq(tasks.id, paramId(req, 'itemId')), eq(tasks.projectId, project.id)))
      .returning({ id: tasks.id, title: tasks.title }),
    'Task',
  );
  dropEdits(project.id, task.id);
  emit({ event: 'task.deleted', ...eventBase(req, project), task });
  res.status(204).end();
});

// Modules -------------------------------------------------------------------

projectsRouter.post('/:projectId/modules', async (req, res) => {
  const { project } = await projectAccess(req, 'edit');
  const body = moduleCreate.parse(req.body);
  const [mod] = await insertOnce(() => db.insert(modules).values({ ...body, projectId: project.id }).returning());
  res.status(201).json({ module: mod });
});

projectsRouter.patch('/:projectId/modules/:itemId', async (req, res) => {
  const { project } = await projectAccess(req, 'edit');
  const body = modulePatch.parse(req.body);
  const rows = await db
    .update(modules)
    .set(body)
    .where(and(eq(modules.id, paramId(req, 'itemId')), eq(modules.projectId, project.id)))
    .returning();
  res.json({ module: one(rows, 'Module') });
});

/** Tasks in the module are kept; they just leave it (its task_modules rows cascade). */
projectsRouter.delete('/:projectId/modules/:itemId', async (req, res) => {
  const { project } = await projectAccess(req, 'edit');
  one(
    await db
      .delete(modules)
      .where(and(eq(modules.id, paramId(req, 'itemId')), eq(modules.projectId, project.id)))
      .returning({ id: modules.id }),
    'Module',
  );
  res.status(204).end();
});

// Intake --------------------------------------------------------------------

projectsRouter.post('/:projectId/intake', async (req, res) => {
  const { project } = await projectAccess(req, 'edit');
  const body = intakeCreate.parse(req.body);
  const [item] = await insertOnce(() => db.insert(intakeItems).values({ ...body, projectId: project.id }).returning());
  emit({ event: 'intake.created', ...eventBase(req, project, 'intake'), intakeItem: { id: item!.id, title: item!.title } });
  res.status(201).json({ item });
});

projectsRouter.patch('/:projectId/intake/:itemId', async (req, res) => {
  const { project } = await projectAccess(req, 'edit');
  const body = intakePatch.parse(req.body);
  const rows = await db
    .update(intakeItems)
    .set(body)
    .where(and(eq(intakeItems.id, paramId(req, 'itemId')), eq(intakeItems.projectId, project.id)))
    .returning();
  res.json({ item: one(rows, 'Intake item') });
});

projectsRouter.delete('/:projectId/intake/:itemId', async (req, res) => {
  const { project } = await projectAccess(req, 'edit');
  one(
    await db
      .delete(intakeItems)
      .where(and(eq(intakeItems.id, paramId(req, 'itemId')), eq(intakeItems.projectId, project.id)))
      .returning({ id: intakeItems.id }),
    'Intake item',
  );
  res.status(204).end();
});

// Users ---------------------------------------------------------------------

/** Username lookup for the share dialog. Prefix match only; returns nothing else about users. */
export const usersRouter = Router();
usersRouter.use(noStore, requireAuth);

/** Admin only: every account, retired ones too, with what an admin needs to manage it. */
usersRouter.get('/', requireAdmin, async (_req, res) => {
  const rows = await db
    .select({
      id: users.id,
      username: users.username,
      isAdmin: users.isAdmin,
      totpEnabled: users.totpEnabled,
      mustChangePassword: users.mustChangePassword,
      lockedUntil: users.lockedUntil,
      retiredAt: users.retiredAt,
      createdAt: users.createdAt,
    })
    .from(users)
    .orderBy(asc(users.username));
  const now = Date.now();
  res.json({
    users: rows.map(({ lockedUntil, retiredAt, ...u }) => ({
      ...u,
      locked: lockedUntil !== null && lockedUntil.getTime() > now,
      retired: retiredAt !== null,
    })),
  });
});

/**
 * Locks the admins' rows and the target's, then checks the caller is still an active admin. Changes
 * that could leave no active admin run under this lock, so two admins retiring each other (or
 * stepping down) at the same moment take turns, and the second sees what the first did.
 */
async function lockAdmins(tx: Tx, actor: string, target: string) {
  const rows = await tx
    .select({ id: users.id, isAdmin: users.isAdmin, retiredAt: users.retiredAt })
    .from(users)
    .where(or(eq(users.isAdmin, true), inArray(users.id, [actor, target])))
    .orderBy(asc(users.id))
    .for('update');
  const me = rows.find((r) => r.id === actor);
  if (!me?.isAdmin || me.retiredAt) throw new HttpError(403, 'Only an admin can do this');
  const user = rows.find((r) => r.id === target);
  if (!user) throw new HttpError(404, 'That account no longer exists');
  return { user, activeAdmins: rows.filter((r) => r.isAdmin && !r.retiredAt) };
}

const accountPatch = z.union([z.strictObject({ isAdmin: z.boolean() }), z.strictObject({ retired: z.boolean() })]);

/**
 * Admin only, one change at a time:
 * - isAdmin: an admin can promote anyone but only step down themselves, and not as the last active admin.
 * - retired: retiring locks an account for good, until an admin reactivates it. It signs the person
 *   out; nothing they made is deleted. Admins can retire other admins, but not themselves, so the
 *   admin doing it always remains.
 */
usersRouter.patch('/:id', requireAdmin, async (req, res) => {
  const target = paramId(req, 'id');
  const me = userId(req);
  const patch = accountPatch.parse(req.body);
  await db.transaction(async (tx) => {
    const { user, activeAdmins } = await lockAdmins(tx, me, target);
    if ('isAdmin' in patch) {
      if (patch.isAdmin) {
        await tx.update(users).set({ isAdmin: true }).where(eq(users.id, target));
        return;
      }
      if (target !== me) throw new HttpError(403, 'Admins can only step down themselves');
      if (!activeAdmins.some((a) => a.id !== me)) {
        throw new HttpError(409, 'Make someone else an admin before stepping down');
      }
      await tx.update(users).set({ isAdmin: false }).where(eq(users.id, target));
    } else if (patch.retired) {
      if (target === me) throw new HttpError(403, 'You can’t retire your own account');
      if (user.retiredAt) return;
      await tx.update(users).set({ retiredAt: new Date() }).where(eq(users.id, target));
      await tx.delete(sessions).where(eq(sessions.userId, target));
    } else {
      await tx.update(users).set({ retiredAt: null }).where(eq(users.id, target));
    }
  });
  res.status(204).end();
});

/** Creates an account for someone else. The temporary password is returned this once and never again. */
usersRouter.post('/', requireAdmin, async (req, res) => {
  const { username } = z.object({ username: usernameSchema }).parse(req.body);
  const account = await createTemporaryAccount(username);
  if (!account) throw new HttpError(409, `@${username} is already taken`);
  res.status(201).json({ account: { username, password: account.password } });
});

/** For someone who lost their password, admins included. An admin changes their own in their profile. */
usersRouter.post('/reset-password', requireAdmin, async (req, res) => {
  const { username } = z.object({ username: usernameSchema }).parse(req.body);
  const [user] = await db.select().from(users).where(eq(users.username, username)).limit(1);
  if (!user) throw new HttpError(404, `There is no account called @${username}`);
  if (user.id === userId(req)) throw new HttpError(403, 'Change your own password in your profile');
  if (user.retiredAt) throw new HttpError(409, `@${username} is retired. Reactivate the account first.`);
  const password = await resetToTemporaryPassword(user.id);
  res.json({ account: { username, password } });
});

usersRouter.get('/search', async (req, res) => {
  const { q } = searchQuery.parse(req.query);
  const needle = q.replace(/^@/, '');
  if (!needle) {
    res.json({ users: [] });
    return;
  }
  const escaped = needle.replace(/[\\%_]/g, (c) => '\\' + c);
  const rows = await db
    .select({ id: users.id, username: users.username })
    .from(users)
    .where(and(sql`${users.username} like ${escaped + '%'}`, ne(users.id, userId(req)), isNull(users.retiredAt)))
    .orderBy(asc(users.username))
    .limit(10);
  res.json({ users: rows });
});
