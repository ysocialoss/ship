import type { Invite, Project, ProjectData, ShareRole } from './workspace'
export type User = {
  id: string
  username: string
  totpEnabled: boolean
  /** Said no to two-factor before, so don't offer it after sign-in. */
  totpPromptDismissed: boolean
  /** On a temporary password (e.g. an account made by a Plane import): must pick a new one first. */
  mustChangePassword: boolean
  isAdmin: boolean
  createdAt: string
}

export class ApiError extends Error {
  status: number
  fieldErrors: Record<string, string[] | undefined>
  constructor(status: number, message: string, fieldErrors: Record<string, string[] | undefined> = {}) {
    super(message)
    this.status = status
    this.fieldErrors = fieldErrors
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  return call<T>(method, '/api/auth' + path, body)
}

export async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = res.status === 204 ? null : await res.json().catch(() => null)
  if (!res.ok) throw new ApiError(res.status, data?.error ?? 'Request failed', data?.issues)
  return data as T
}

export const authApi = {
  me: () => request<{ user: User }>('GET', '/me'),
  register: (username: string, password: string) =>
    request<{ user: User }>('POST', '/register', { username, password }),
  login: (username: string, password: string) =>
    request<{ mfaRequired: true } | { mfaRequired: false; user: User }>('POST', '/login', { username, password }),
  loginTotp: (code: string) => request<{ user: User }>('POST', '/login/totp', { code }),
  logout: () => request<null>('POST', '/logout'),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ user: User }>('POST', '/password', { currentPassword, newPassword }),
  totpSetup: (password: string) => request<{ secret: string; uri: string }>('POST', '/totp/setup', { password }),
  totpEnable: (code: string) => request<{ recoveryCodes: string[] }>('POST', '/totp/enable', { code }),
  totpDismissPrompt: () => request<null>('POST', '/totp/dismiss-prompt'),
  totpDisable: (password: string, code: string) => request<null>('POST', '/totp/disable', { password, code }),
  regenerateRecoveryCodes: (password: string, code: string) =>
    request<{ recoveryCodes: string[] }>('POST', '/totp/recovery-codes', { password, code }),
}

const p = (projectId: string) => '/api/projects/' + encodeURIComponent(projectId)

export const projectsApi = {
  list: () => call<{ projects: Project[]; invites: Invite[] }>('GET', '/api/projects'),
  get: (projectId: string) => call<{ project: Project; data: ProjectData }>('GET', p(projectId)),
  create: (body: { id?: string; name: string; description?: string }) =>
    call<{ project: Project }>('POST', '/api/projects', body),
  update: (projectId: string, patch: Partial<Pick<Project, 'name' | 'description' | 'linkAccess' | 'linkRole'>>) =>
    call<{ project: Project }>('PATCH', p(projectId), patch),
  remove: (projectId: string) => call<null>('DELETE', p(projectId)),
  acceptInvite: (projectId: string) => call<{ project: Project }>('POST', p(projectId) + '/invite/accept'),
  declineInvite: (projectId: string) => call<null>('POST', p(projectId) + '/invite/decline'),
  invite: (projectId: string, usernames: string[], role: ShareRole) =>
    call<{ project: Project }>('POST', p(projectId) + '/members', { usernames, role }),
  setMemberRole: (projectId: string, userId: string, role: ShareRole) =>
    call<{ project: Project }>('PATCH', p(projectId) + '/members/' + userId, { role }),
  removeMember: (projectId: string, userId: string) => call<null>('DELETE', p(projectId) + '/members/' + userId),
  /** kind is 'columns' | 'tasks' | 'modules' | 'intake'. */
  createItem: (projectId: string, kind: string, body: object) => call<unknown>('POST', p(projectId) + '/' + kind, body),
  updateItem: (projectId: string, kind: string, id: string, body: object) =>
    call<unknown>('PATCH', p(projectId) + '/' + kind + '/' + id, body),
  removeItem: (projectId: string, kind: string, id: string) =>
    call<null>('DELETE', p(projectId) + '/' + kind + '/' + id),
}

export interface PlanePreview {
  baseUrl: string
  workspace: string
  canCreateAccounts: boolean
  projects: { id: string; name: string; identifier: string; alreadyInShip: boolean }[]
  /** Workspace members with a suggested ship username; exists says it is already taken by an account. */
  people: { planeId: string; name: string; email: string; username: string; exists: boolean; isYou: boolean }[]
}

/** Who a Plane member becomes: a ship username (linked if it exists, created if not), or null to leave out. */
export interface PlanePersonChoice {
  planeId: string
  username: string | null
}

export interface PlaneImportJob {
  id: string
  status: 'running' | 'done' | 'failed' | 'cancelled'
  /** A cancel was asked for and takes effect after the current request. */
  cancelling: boolean
  /** 0..1 across all projects. */
  progress: number
  startedAt: number
  finishedAt?: number
  /** What runs before the projects, e.g. setting up accounts. */
  step?: string
  /** Accounts made for Plane members, with temporary passwords to hand on. */
  accounts: { planeName: string; username: string; password: string }[]
  accountProblems: string[]
  error?: string
  projects: {
    planeId: string
    name: string
    status: 'waiting' | 'fetching' | 'saving' | 'done' | 'failed' | 'cancelled'
    step: string
    done: number
    total: number
    /** 0..1 for this project. */
    progress: number
    etaSeconds?: number
    shipProjectId?: string
    error?: string
    stats?: {
      workItems: number
      columns: number
      modules: number
      intake: number
      comments: number
      assignments: number
      unmatchedAssignees: number
      invites: number
      truncated: number
    }
  }[]
}

export const importApi = {
  planePreview: (url: string, token: string) => call<PlanePreview>('POST', '/api/import/plane/preview', { url, token }),
  planeStart: (url: string, token: string, projectIds: string[], comments: boolean, people: PlanePersonChoice[]) =>
    call<{ job: PlaneImportJob }>('POST', '/api/import/plane', { url, token, projectIds, comments, people }),
  planeStatus: (jobId: string) =>
    call<{ job: PlaneImportJob }>('GET', '/api/import/plane/' + encodeURIComponent(jobId)),
  planeLatest: () => call<{ job: PlaneImportJob | null }>('GET', '/api/import/plane/latest'),
  planeCancel: (jobId: string) =>
    call<{ job: PlaneImportJob }>('DELETE', '/api/import/plane/' + encodeURIComponent(jobId)),
}

export type SetupStep = 'workspace' | 'two-factor' | 'projects' | 'teammates' | 'finish'

export interface WorkspaceSettings {
  workspaceName: string
  registrationOpen: boolean
}

export interface SetupStatus extends WorkspaceSettings {
  complete: boolean
  adminExists: boolean
  /** Where to resume; only sent to the signed-in admin. */
  step?: SetupStep
}

export const setupApi = {
  status: () => call<SetupStatus>('GET', '/api/setup'),
  createAdmin: (code: string, username: string, password: string) =>
    call<{ user: User }>('POST', '/api/setup/admin', { code, username, password }),
  saveStep: (step: SetupStep) => call<null>('PATCH', '/api/setup/step', { step }),
  complete: () => call<null>('POST', '/api/setup/complete'),
}

export const settingsApi = {
  update: (patch: Partial<WorkspaceSettings>) => call<WorkspaceSettings>('PATCH', '/api/settings', patch),
}

/** An account as the admin view lists it. */
export type ManagedUser = {
  id: string
  username: string
  isAdmin: boolean
  totpEnabled: boolean
  mustChangePassword: boolean
  /** Locked for a while after too many wrong passwords. */
  locked: boolean
  /** Can't sign in until an admin reactivates the account. Accounts are never deleted. */
  retired: boolean
  createdAt: string
}

export const usersApi = {
  /** Admin only. */
  list: () => call<{ users: ManagedUser[] }>('GET', '/api/users'),
  /** Admin only. Retiring signs the person out and keeps them out; nothing they made is deleted. */
  setRetired: (id: string, retired: boolean) =>
    call<null>('PATCH', '/api/users/' + encodeURIComponent(id), { retired }),
  /** Admin only. Anyone can be made an admin; only you can stop being one, and not as the last admin. */
  setAdmin: (id: string, isAdmin: boolean) =>
    call<null>('PATCH', '/api/users/' + encodeURIComponent(id), { isAdmin }),
  /** Admin only. The temporary password is returned this once. */
  create: (username: string) =>
    call<{ account: { username: string; password: string } }>('POST', '/api/users', { username }),
  /** Admin only, for anyone but yourself. Signs the person out; the new temporary password is returned this once. */
  resetPassword: (username: string) =>
    call<{ account: { username: string; password: string } }>('POST', '/api/users/reset-password', { username }),
  search: (q: string) =>
    call<{ users: { id: string; username: string }[] }>('GET', '/api/users/search?q=' + encodeURIComponent(q)),
}

export type WebhookEventName =
  | 'project.created' | 'project.updated' | 'project.deleted'
  | 'task.created' | 'task.updated' | 'task.moved' | 'task.assigned' | 'task.deleted'
  | 'intake.created'
  | 'member.invited' | 'member.joined'

export type Webhook = {
  id: string
  name: string
  /** The start of the URL. The whole URL is never sent back, since anyone who has it can post to it. */
  urlHint: string | null
  discord: boolean
  events: WebhookEventName[]
  enabled: boolean
  lastDeliveryAt: string | null
  /** Why the last delivery failed, or null if it arrived. */
  lastError: string | null
  createdAt: string
}

export type WebhookInput = { name: string; url: string; events: WebhookEventName[]; enabled: boolean }

const webhookPath = (id: string) => '/api/webhooks/' + encodeURIComponent(id)

/** Admin only. */
export const webhooksApi = {
  list: () => call<{ webhooks: Webhook[] }>('GET', '/api/webhooks'),
  create: (body: Omit<WebhookInput, 'enabled'>) => call<{ webhook: Webhook }>('POST', '/api/webhooks', body),
  update: (id: string, patch: Partial<WebhookInput>) => call<{ webhook: Webhook }>('PATCH', webhookPath(id), patch),
  remove: (id: string) => call<null>('DELETE', webhookPath(id)),
  /** Sends a test message and waits for the answer. */
  test: (id: string) => call<null>('POST', webhookPath(id) + '/test'),
}
