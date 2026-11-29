/**
 * Turns one Plane project's data into ship rows. Pure (no I/O, ids come from `newId`) so it can be
 * tested with fixtures.
 */
import { randomUUID } from 'node:crypto';
import { type ChecklistItem, type columnColors, type TaskUrgency, taskUrgencies } from '../db/schema.ts';
import type {
  PlaneComment,
  PlaneCycle,
  PlaneIntakeItem,
  PlaneIssue,
  PlaneLabel,
  PlaneMember,
  PlaneModule,
  PlaneProject,
  PlaneState,
} from './plane.ts';

type Color = (typeof columnColors)[number];

export interface PlaneDump {
  project: PlaneProject;
  states: PlaneState[];
  labels: PlaneLabel[];
  issues: PlaneIssue[];
  /** Comments per issue id. */
  comments: Map<string, PlaneComment[]>;
  modules: PlaneModule[];
  /** Issue ids per module id. */
  moduleIssues: Map<string, string[]>;
  cycles: PlaneCycle[];
  /** Issue ids per cycle id. */
  cycleIssues: Map<string, string[]>;
  intake: PlaneIntakeItem[];
  /** Workspace members, for names (comment authors, assignees). */
  members: PlaneMember[];
  /** Project members, for invitations. */
  projectMembers: PlaneMember[];
}

export interface MapOptions {
  ownerId: string;
  /** Plane member id → ship user id, for people with a matching ship username. */
  shipUsers: Map<string, string>;
  newId?: () => string;
}

export interface ImportRows {
  project: { id: string; name: string; description: string };
  columns: { id: string; title: string; color: Color; icon: string; position: number }[];
  modules: { id: string; name: string; description: string }[];
  tasks: {
    id: string;
    columnId: string;
    position: number;
    title: string;
    description: string;
    labels: string;
    dueDate: string;
    urgency: TaskUrgency;
    moduleId: string | null;
    checklist: ChecklistItem[];
  }[];
  assignees: { taskId: string; userId: string }[];
  intake: { id: string; title: string; description: string }[];
  /** Ship users to invite, by role. Never includes the owner. */
  invites: { userId: string; role: 'viewer' | 'editor' }[];
  stats: {
    workItems: number;
    columns: number;
    modules: number;
    intake: number;
    comments: number;
    assignments: number;
    unmatchedAssignees: number;
    invites: number;
    truncated: number;
  };
}

// Limits from the projects API validation (routes.ts).
const MAX = { name: 200, title: 200, column: 100, description: 20_000, labels: 1000 };

const clip = (text: string, max: number) => (text.length > max ? text.slice(0, max - 1) + '…' : text);
const oneLine = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();

// ---------------------------------------------------------------------------
// Colors and icons
// ---------------------------------------------------------------------------

/** Reference hues (degrees) for ship's saturated column colors. */
const hues: [Color, number][] = [
  ['red', 358],
  ['rose', 335],
  ['orange', 28],
  ['gold', 45],
  ['green', 145],
  ['teal', 175],
  ['blue', 215],
  ['indigo', 252],
  ['violet', 290],
];

/** Closest ship column color to a Plane hex color. Unsaturated, very dark or very light → gray. */
export function nearestColor(hex: string | null | undefined): Color {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec((hex ?? '').trim());
  if (!m) return 'gray';
  const full = m[1]!.length === 3 ? [...m[1]!].map((c) => c + c).join('') : m[1]!;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (s < 0.25 || l < 0.12 || l > 0.92) return 'gray';
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  let best: Color = 'gray';
  let bestDist = Infinity;
  for (const [color, ref] of hues) {
    const dist = Math.min(Math.abs(h - ref), 360 - Math.abs(h - ref));
    if (dist < bestDist) [best, bestDist] = [color, dist];
  }
  return best;
}

const groupIcons: Record<string, string> = {
  backlog: 'inbox',
  unstarted: 'circle',
  started: 'time',
  completed: 'tick-circle',
  cancelled: 'ban-circle',
  triage: 'inbox',
};

const groupOrder = ['triage', 'backlog', 'unstarted', 'started', 'completed', 'cancelled'];

// ---------------------------------------------------------------------------
// HTML → text
// ---------------------------------------------------------------------------

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

function decode(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+|#39);/gi, (all, code: string) => {
    if (code[0] === '#') {
      const n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : all;
    }
    return entities[code.toLowerCase()] ?? all;
  });
}

/** Plane stores rich text as HTML; ship descriptions are plain text, so keep the structure readably. */
export function htmlToText(html: string | null | undefined): string {
  if (!html) return '';
  let s = html.replace(/\r/g, '');
  s = s.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, '');
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<h([1-6])[^>]*>/gi, (_m, n: string) => '\n' + '#'.repeat(Number(n)) + ' ');
  s = s.replace(/<li[^>]*data-checked="true"[^>]*>/gi, '\n- [x] ');
  s = s.replace(/<li[^>]*data-checked="false"[^>]*>/gi, '\n- [ ] ');
  s = s.replace(/<li[^>]*>/gi, '\n- ');
  s = s.replace(/<blockquote[^>]*>/gi, '\n> ');
  s = s.replace(/<pre[^>]*>/gi, '\n```\n').replace(/<\/pre>/gi, '\n```\n');
  s = s.replace(/<img[^>]*alt="([^"]*)"[^>]*>/gi, (_m, alt: string) => `[image${alt ? ': ' + alt : ''}]`);
  s = s.replace(/<img[^>]*>/gi, '[image]');
  s = s.replace(/<a[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, text: string) => {
    const label = text.replace(/<[^>]+>/g, '').trim();
    return label && label !== href ? `${label} (${href})` : href;
  });
  s = s.replace(/<\/(p|div|h[1-6]|ul|ol|li|blockquote|tr|table)>/gi, '\n');
  s = s.replace(/<[^>]+>/g, '');
  s = decode(s);
  return s
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// ---------------------------------------------------------------------------
// Mapping
// ---------------------------------------------------------------------------

/** Plane priorities share ship's urgency names; Plane's "none", or anything unknown or missing, is low. */
export function urgencyFromPriority(priority: string | null | undefined): TaskUrgency {
  const value = (priority ?? '').trim().toLowerCase();
  return (taskUrgencies as readonly string[]).includes(value) ? (value as TaskUrgency) : 'low';
}

/** Ship labels are comma-separated, so a comma inside a name would split it. */
const labelName = (name: string) => oneLine(name.replace(/,/g, ' '));

export function memberName(m: PlaneMember | undefined): string {
  if (!m) return 'Unknown';
  return (
    oneLine(m.display_name) ||
    oneLine([m.first_name, m.last_name].filter(Boolean).join(' ')) ||
    (m.email ?? '').split('@')[0] ||
    'Unknown'
  );
}

/** Usernames a Plane member might have in ship, most likely first. Ship usernames are NFKC + lowercase. */
export function usernameCandidates(m: PlaneMember): string[] {
  const norm = (v: string | null | undefined) => (v ?? '').normalize('NFKC').trim().toLowerCase();
  const out = [norm(m.display_name), norm((m.email ?? '').split('@')[0])].filter((v) => v && v.length <= 64);
  return [...new Set(out)];
}

/**
 * A valid ship username for a Plane member (3–32 of a-z 0-9 . _ -, starting and ending alphanumeric),
 * based on their display name or email, for when they need a new account.
 */
export function suggestUsername(m: PlaneMember): string {
  const fullName = [m.first_name, m.last_name].filter(Boolean).join(' ').normalize('NFKC').toLowerCase();
  for (const candidate of [...usernameCandidates(m), fullName]) {
    const cleaned = candidate
      .replace(/[^a-z0-9._-]+/g, '.')
      .replace(/([._-])[._-]+/g, '$1')
      .replace(/^[._-]+|[._-]+$/g, '')
      .slice(0, 32)
      .replace(/[._-]+$/, '');
    if (cleaned.length >= 3) return cleaned;
    if (cleaned.length > 0) return (cleaned + '.user').slice(0, 32);
  }
  return 'plane.user';
}

function issueKey(project: PlaneProject, issue: PlaneIssue): string {
  return project.identifier && issue.sequence_id != null ? `${project.identifier}-${issue.sequence_id}` : '';
}

function invertMembership(map: Map<string, string[]>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const [groupId, issueIds] of map) {
    for (const issueId of issueIds) out.set(issueId, [...(out.get(issueId) ?? []), groupId]);
  }
  return out;
}

export function mapPlaneProject(dump: PlaneDump, opts: MapOptions): ImportRows {
  const newId = opts.newId ?? randomUUID;
  const { project } = dump;
  const memberById = new Map(dump.members.map((m) => [m.id, m]));
  for (const m of dump.projectMembers) if (!memberById.has(m.id)) memberById.set(m.id, m);
  const stats: ImportRows['stats'] = {
    workItems: 0,
    columns: 0,
    modules: 0,
    intake: 0,
    comments: 0,
    assignments: 0,
    unmatchedAssignees: 0,
    invites: 0,
    truncated: 0,
  };

  // Columns, from states. Triage states only matter if a work item sits in one.
  const usedStates = new Set(dump.issues.map((i) => i.state).filter(Boolean));
  const states = dump.states
    .filter((s) => s.group !== 'triage' || usedStates.has(s.id))
    .sort(
      (a, b) =>
        groupOrder.indexOf(a.group ?? '') - groupOrder.indexOf(b.group ?? '') || (a.sequence ?? 0) - (b.sequence ?? 0),
    );
  const columns: ImportRows['columns'] = states.map((s, position) => ({
    id: newId(),
    title: clip(oneLine(s.name) || 'Untitled', MAX.column),
    color: nearestColor(s.color),
    icon: groupIcons[s.group ?? ''] ?? 'circle',
    position,
  }));
  if (!columns.length) columns.push({ id: newId(), title: 'To do', color: 'gray', icon: 'circle', position: 0 });
  const columnByState = new Map(states.map((s, i) => [s.id, columns[i]!.id]));
  const stateById = new Map(dump.states.map((s) => [s.id, s]));
  stats.columns = columns.length;

  const modules: ImportRows['modules'] = dump.modules.map((m) => ({
    id: newId(),
    name: clip(oneLine(m.name) || 'Untitled module', MAX.name),
    description: clip(htmlToText(m.description), MAX.description),
  }));
  const moduleByPlane = new Map(dump.modules.map((m, i) => [m.id, modules[i]!]));
  stats.modules = modules.length;

  const labelById = new Map(dump.labels.map((l) => [l.id, labelName(l.name)]));
  const cycleById = new Map(dump.cycles.map((c) => [c.id, labelName(c.name)]));
  const modulesOfIssue = invertMembership(dump.moduleIssues);
  const cyclesOfIssue = invertMembership(dump.cycleIssues);
  const taskIdByIssue = new Map(dump.issues.map((i) => [i.id, newId()]));
  const issueById = new Map(dump.issues.map((i) => [i.id, i]));

  // Positions follow Plane's sort order within each column.
  const sorted = [...dump.issues].sort(
    (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || (a.sequence_id ?? 0) - (b.sequence_id ?? 0),
  );
  const nextPosition = new Map<string, number>();
  const assignees: ImportRows['assignees'] = [];
  const invited = new Map<string, 'viewer' | 'editor'>();

  const tasks: ImportRows['tasks'] = sorted.map((issue) => {
    const taskId = taskIdByIssue.get(issue.id)!;
    const columnId = (issue.state && columnByState.get(issue.state)) || columns[0]!.id;
    const position = nextPosition.get(columnId) ?? 0;
    nextPosition.set(columnId, position + 1);

    const moduleIds = (modulesOfIssue.get(issue.id) ?? []).filter((id) => moduleByPlane.has(id));
    const [firstModule, ...otherModules] = moduleIds;
    const labels = [
      ...(issue.labels ?? []).map((id) => labelById.get(id)).filter((l): l is string => !!l),
      ...(cyclesOfIssue.get(issue.id) ?? []).map((id) => cycleById.get(id)).filter(Boolean).map((c) => `Cycle: ${c}`),
      ...otherModules.map((id) => `Module: ${labelName(moduleByPlane.get(id)!.name)}`),
    ];

    // Assignees: everyone with a ship account; the rest are named in the footer.
    const unmatched: string[] = [];
    for (const planeId of issue.assignees ?? []) {
      const userId = opts.shipUsers.get(planeId);
      if (!userId) {
        unmatched.push(memberName(memberById.get(planeId)));
        continue;
      }
      assignees.push({ taskId, userId });
      // Someone has to be able to open the project for the assignment to show.
      if (userId !== opts.ownerId && !invited.has(userId)) invited.set(userId, 'editor');
    }
    stats.unmatchedAssignees += unmatched.length;

    // Description: body, then a footer with what has no field of its own.
    const footer: string[] = [];
    const key = issueKey(project, issue);
    footer.push(key ? `Imported from Plane: ${key}` : 'Imported from Plane');
    const parent = issue.parent ? issueById.get(issue.parent) : undefined;
    if (parent) footer.push(`Sub-item of ${issueKey(project, parent) || oneLine(parent.name)}`);
    if (unmatched.length) footer.push(`Plane assignees without a ship account: ${unmatched.join(', ')}`);
    const comments = [...(dump.comments.get(issue.id) ?? [])].sort((a, b) =>
      (a.created_at ?? '').localeCompare(b.created_at ?? ''),
    );
    stats.comments += comments.length;
    const commentText = comments.map((c) => {
      const when = (c.created_at ?? '').slice(0, 10);
      const body = htmlToText(c.comment_html) || oneLine(c.comment_stripped);
      return `${memberName(memberById.get(c.actor ?? ''))}${when ? ' · ' + when : ''}\n${body}`;
    });
    const parts = [htmlToText(issue.description_html) || (issue.description_stripped ?? '').trim()];
    parts.push('---\n' + footer.join('\n'));
    if (commentText.length) parts.push('— Comments from Plane —\n\n' + commentText.join('\n\n'));
    let description = parts.filter(Boolean).join('\n\n');
    if (description.length > MAX.description) {
      stats.truncated++;
      description = description.slice(0, MAX.description - 40) + '\n\n[… truncated during import]';
    }

    return {
      id: taskId,
      columnId,
      position,
      title: clip(oneLine(issue.name) || 'Untitled', MAX.title),
      description,
      labels: clip([...new Set(labels)].join(', '), MAX.labels),
      dueDate: /^\d{4}-\d{2}-\d{2}$/.test(issue.target_date ?? '') ? issue.target_date! : '',
      urgency: urgencyFromPriority(issue.priority),
      moduleId: firstModule ? moduleByPlane.get(firstModule)!.id : null,
      checklist: [],
    };
  });
  stats.workItems = tasks.length;
  stats.assignments = assignees.length;

  // Sub-items stay their own tasks and also show up as a checklist on the parent.
  const taskById = new Map(tasks.map((t) => [t.id, t]));
  for (const issue of sorted) {
    if (!issue.parent || !taskIdByIssue.has(issue.parent)) continue;
    const parentTask = taskById.get(taskIdByIssue.get(issue.parent)!)!;
    if (parentTask.checklist.length >= 500) continue;
    const group = stateById.get(issue.state ?? '')?.group;
    parentTask.checklist.push({
      id: newId(),
      title: clip(oneLine(issue.name) || 'Untitled', 500),
      done: group === 'completed' || group === 'cancelled',
    });
  }

  // Project members with a ship account are invited too (assignees above are already in).
  for (const m of dump.projectMembers) {
    const userId = opts.shipUsers.get(m.id);
    if (!userId || userId === opts.ownerId) continue;
    const role = (m.role ?? 15) >= 15 ? 'editor' : 'viewer';
    if (invited.get(userId) !== 'editor') invited.set(userId, role);
  }
  const invites = [...invited].map(([userId, role]) => ({ userId, role }));
  stats.invites = invites.length;

  // Only intake items still waiting for triage; accepted ones are already work items.
  const intake: ImportRows['intake'] = dump.intake
    .filter((item) => item.status == null || item.status === -2 || item.status === 0)
    .map((item) => ({
      id: newId(),
      title: clip(oneLine(item.issue_detail?.name) || oneLine(issueById.get(item.issue ?? '')?.name) || 'Untitled', MAX.title),
      description: clip(htmlToText(item.issue_detail?.description_html), MAX.description),
    }));
  stats.intake = intake.length;

  return {
    project: {
      id: newId(),
      name: clip(oneLine(project.name) || 'Imported project', MAX.name),
      description: clip(htmlToText(project.description) || (project.description ?? ''), MAX.description),
    },
    columns,
    modules,
    tasks,
    assignees,
    intake,
    invites,
    stats,
  };
}
