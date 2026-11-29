/**
 * Minimal client for Plane's public REST API (`/api/v1`, `X-API-Key`), used by the importer.
 * Works the same against Plane Cloud and self-hosted instances.
 */

export interface PlaneProject {
  id: string;
  name: string;
  description?: string | null;
  identifier?: string | null;
  archived_at?: string | null;
}
export interface PlaneState {
  id: string;
  name: string;
  color?: string | null;
  group?: 'backlog' | 'unstarted' | 'started' | 'completed' | 'cancelled' | 'triage' | string | null;
  sequence?: number | null;
}
export interface PlaneLabel {
  id: string;
  name: string;
}
export interface PlaneIssue {
  id: string;
  name: string;
  description_html?: string | null;
  description_stripped?: string | null;
  priority?: 'urgent' | 'high' | 'medium' | 'low' | 'none' | string | null;
  state?: string | null;
  labels?: string[] | null;
  assignees?: string[] | null;
  target_date?: string | null;
  sequence_id?: number | null;
  sort_order?: number | null;
  parent?: string | null;
  created_at?: string | null;
  archived_at?: string | null;
}
export interface PlaneComment {
  id: string;
  comment_html?: string | null;
  comment_stripped?: string | null;
  actor?: string | null;
  created_at?: string | null;
}
export interface PlaneModule {
  id: string;
  name: string;
  description?: string | null;
}
export interface PlaneCycle {
  id: string;
  name: string;
}
export interface PlaneIntakeItem {
  id: string;
  /** -2 pending, -1 declined, 0 snoozed, 1 accepted, 2 duplicate. */
  status?: number | null;
  issue?: string | null;
  issue_detail?: { name?: string | null; description_html?: string | null } | null;
}
export interface PlaneMember {
  id: string;
  display_name?: string | null;
  email?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  /** 20 admin, 15 member, 5 guest (older instances: 10 viewer). */
  role?: number | null;
}

export class PlaneError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type Page<T> = { results?: T[]; next_cursor?: string; next_page_results?: boolean };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export class PlaneClient {
  private readonly base: string;
  private readonly token: string;
  private readonly workspace: string;
  /** Called before each request, so the job can report what it is doing. */
  onRequest?: () => void;

  constructor(baseUrl: string, token: string, workspace: string) {
    this.base = baseUrl.replace(/\/+$/, '');
    this.token = token;
    this.workspace = workspace;
  }

  private async request<T>(path: string, attempt = 0): Promise<T> {
    this.onRequest?.();
    let res: Response;
    try {
      res = await fetch(`${this.base}/api/v1${path}`, {
        headers: { 'X-API-Key': this.token, Accept: 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new PlaneError(502, `Could not reach Plane at ${this.base}`);
    }
    if (res.status === 429 && attempt < 8) {
      // 60 requests a minute per key; wait for the window to reset.
      const reset = Number(res.headers.get('x-ratelimit-reset'));
      const wait = reset ? Math.max(1000, reset * 1000 - Date.now() + 500) : 5000 * (attempt + 1);
      await sleep(Math.min(wait, 65_000));
      return this.request(path, attempt + 1);
    }
    if (res.status >= 500 && attempt < 2) {
      await sleep(2000 * (attempt + 1));
      return this.request(path, attempt + 1);
    }
    if (res.status === 401 || res.status === 403) {
      throw new PlaneError(401, 'Plane rejected the API token, or it has no access to this workspace');
    }
    if (!res.ok) throw new PlaneError(res.status, `Plane answered ${res.status} for ${path}`);
    try {
      return (await res.json()) as T;
    } catch {
      throw new PlaneError(502, 'Plane sent a response that is not JSON. Check the URL.');
    }
  }

  /** Follows cursor pagination. Accepts both paginated and plain-array responses. */
  private async list<T>(path: string): Promise<T[]> {
    const out: T[] = [];
    let cursor: string | undefined;
    for (let pages = 0; pages < 1000; pages++) {
      const sep = path.includes('?') ? '&' : '?';
      const page = await this.request<Page<T> | T[]>(
        `${path}${sep}per_page=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
      );
      if (Array.isArray(page)) return [...out, ...page];
      out.push(...(page.results ?? []));
      if (!page.next_page_results || !page.next_cursor) break;
      cursor = page.next_cursor;
    }
    return out;
  }

  /** Tries each path in turn, moving on when a path is unknown to this Plane version. */
  private async listFirst<T>(paths: string[], optional = false): Promise<T[]> {
    for (const path of paths) {
      try {
        return await this.list<T>(path);
      } catch (err) {
        if (!(err instanceof PlaneError) || err.status !== 404) throw err;
      }
    }
    if (optional) return [];
    throw new PlaneError(404, `Plane has none of ${paths.join(', ')}`);
  }

  private get ws() {
    return `/workspaces/${encodeURIComponent(this.workspace)}`;
  }
  private project(id: string) {
    return `${this.ws}/projects/${encodeURIComponent(id)}`;
  }

  projects() {
    return this.list<PlaneProject>(`${this.ws}/projects/`);
  }
  states(projectId: string) {
    return this.list<PlaneState>(`${this.project(projectId)}/states/`);
  }
  labels(projectId: string) {
    return this.list<PlaneLabel>(`${this.project(projectId)}/labels/`);
  }
  issues(projectId: string) {
    const p = this.project(projectId);
    return this.listFirst<PlaneIssue>([`${p}/work-items/`, `${p}/issues/`]);
  }
  comments(projectId: string, issueId: string) {
    const p = this.project(projectId);
    const i = encodeURIComponent(issueId);
    return this.listFirst<PlaneComment>([`${p}/work-items/${i}/comments/`, `${p}/issues/${i}/comments/`], true);
  }
  modules(projectId: string) {
    return this.listFirst<PlaneModule>([`${this.project(projectId)}/modules/`], true);
  }
  moduleIssues(projectId: string, moduleId: string) {
    const m = `${this.project(projectId)}/modules/${encodeURIComponent(moduleId)}`;
    return this.listFirst<PlaneIssue>([`${m}/module-issues/`, `${m}/work-items/`], true);
  }
  cycles(projectId: string) {
    return this.listFirst<PlaneCycle>([`${this.project(projectId)}/cycles/`], true);
  }
  cycleIssues(projectId: string, cycleId: string) {
    const c = `${this.project(projectId)}/cycles/${encodeURIComponent(cycleId)}`;
    return this.listFirst<PlaneIssue>([`${c}/cycle-issues/`, `${c}/work-items/`], true);
  }
  intake(projectId: string) {
    const p = this.project(projectId);
    return this.listFirst<PlaneIntakeItem>([`${p}/intake-issues/`, `${p}/inbox-issues/`], true);
  }
  workspaceMembers() {
    return this.listFirst<PlaneMember | { member?: PlaneMember; role?: number }>([`${this.ws}/members/`], true).then(
      (rows) =>
        rows.map((row) =>
          'member' in row && row.member ? { ...row.member, role: row.role ?? row.member.role } : (row as PlaneMember),
        ),
    );
  }
  projectMembers(projectId: string) {
    return this.listFirst<PlaneMember | { member?: PlaneMember; role?: number }>(
      [`${this.project(projectId)}/members/`],
      true,
    ).then((rows) =>
      rows.map((row) =>
        'member' in row && row.member ? { ...row.member, role: row.role ?? row.member.role } : (row as PlaneMember),
      ),
    );
  }
}

/**
 * Splits whatever the user pasted (a workspace page URL like `https://plane.example.com/acme/projects/`)
 * into the instance origin and the workspace slug.
 */
export function parsePlaneUrl(input: string): { baseUrl: string; workspace: string } | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password) return null;
  const [first] = url.pathname.split('/').filter(Boolean);
  // Plane's own top-level routes are not workspace slugs.
  const reserved = new Set(['god-mode', 'profile', 'accounts', 'sign-in', 'sign-up', 'api', 'invitations', 'onboarding']);
  if (!first || reserved.has(first)) return null;
  return { baseUrl: url.origin, workspace: decodeURIComponent(first) };
}
