import type { SetupStatus, User } from '../api'

/** Which page the root shows. Everything but 'login' and 'app' lives at /setup; 'setup-login' does too. */
export type Page = 'create-admin' | 'setup-login' | 'setup' | 'waiting' | 'login' | 'app'

export function choosePage(
  status: Pick<SetupStatus, 'complete' | 'adminExists'>,
  user: Pick<User, 'isAdmin'> | null,
): Page {
  if (status.complete) return user ? 'app' : 'login'
  if (!status.adminExists) return 'create-admin'
  if (!user) return 'setup-login'
  return user.isAdmin ? 'setup' : 'waiting'
}
