import {
  Alert, Button, Callout, Classes, Dialog, DialogBody, H4, HTMLTable, type IconName, InputGroup, Spinner, Tab, Tabs, Tag,
} from '@blueprintjs/core'
import { useCallback, useEffect, useState } from 'react'
import type { CreatedAccount } from './accountFiles'
import { ApiError, type ManagedUser, usersApi, type WorkspaceSettings } from './api'
import { unsavedPasswords, useLeaveGuard } from './leaveGuard'
import { TeammatesForm } from './setup/TeammatesForm'
import { useTeammates } from './setup/teammates'
import { WorkspaceForm } from './setup/WorkspaceForm'
import { WebhooksPanel } from './WebhooksPanel'

type TabId = 'people' | 'workspace' | 'webhooks'
type Kind = 'reset' | 'retire' | 'reactivate' | 'promote' | 'step-down'
type Pending = { kind: Kind; user: ManagedUser }

const actions: Record<Kind, { icon: IconName; text: string; label: (username: string) => string }> = {
  promote: { icon: 'shield', text: 'Make admin', label: (u) => `Make @${u} an admin` },
  'step-down': { icon: 'log-out', text: 'Step down', label: () => 'Stop being an admin' },
  reset: { icon: 'key', text: 'Reset password', label: (u) => `Reset @${u}’s password` },
  retire: { icon: 'disable', text: 'Retire account', label: (u) => `Retire @${u}` },
  reactivate: { icon: 'unlock', text: 'Reactivate account', label: (u) => `Reactivate @${u}` },
}

const errorText = (err: unknown) => (err instanceof ApiError ? err.message : 'Could not reach the server')
// Alerts open outside the app's element, so they need the theme passed on.
const alertTheme = () => (document.querySelector('.app-shell.bp6-dark') ? Classes.DARK : undefined)

/** The admin's view: everyone's accounts, the workspace's settings, and webhooks. */
export function AdminDialog({ isOpen, onClose, me, settings, onSettingsChange, onSteppedDown }: {
  isOpen: boolean
  onClose: () => void
  /** The signed-in admin's id. */
  me: string
  settings: WorkspaceSettings
  onSettingsChange: (settings: WorkspaceSettings) => void
  /** The signed-in admin is no longer one. */
  onSteppedDown: () => void
}) {
  const [tab, setTab] = useState<TabId>('people')
  const teammates = useTeammates()
  const leave = useLeaveGuard(teammates.unsaved, unsavedPasswords, { onReload: true })

  function close() {
    teammates.clear()
    onClose()
  }

  return (
    <>
      <Dialog
        isOpen={isOpen}
        onClose={() => leave.guard(close)}
        title="Admin"
        icon="shield"
        usePortal={false}
        className="admin-dialog"
      >
        <DialogBody className="admin-body">
          <Tabs id="admin-tabs" selectedTabId={tab} onChange={(id) => setTab(id as TabId)}>
            <Tab id="people" title="People" panel={isOpen ? <PeoplePanel me={me} teammates={teammates} onSteppedDown={onSteppedDown} /> : undefined} />
            <Tab
              id="workspace"
              title="Workspace"
              panel={<WorkspaceForm settings={settings} submitText="Save" onSaved={onSettingsChange} />}
            />
            <Tab id="webhooks" title="Webhooks" panel={isOpen ? <WebhooksPanel /> : undefined} />
          </Tabs>
        </DialogBody>
      </Dialog>
      {leave.alert}
    </>
  )
}

function PeoplePanel({ me, teammates, onSteppedDown }: {
  me: string
  teammates: ReturnType<typeof useTeammates>
  onSteppedDown: () => void
}) {
  const [users, setUsers] = useState<ManagedUser[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [filter, setFilter] = useState('')
  const [pending, setPending] = useState<Pending | null>(null)
  const [busy, setBusy] = useState<Pending | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const load = useCallback(
    () =>
      usersApi.list().then(
        (r) => {
          setUsers(r.users)
          setLoadError(null)
        },
        (err: unknown) => setLoadError(errorText(err)),
      ),
    [],
  )

  useEffect(() => {
    void load()
  }, [load])

  // New accounts show up in the list as well as with their passwords.
  const { add } = teammates
  const addAndReload = useCallback((account: CreatedAccount) => {
    add(account)
    void load()
  }, [add, load])

  async function run(action: Pending) {
    const { kind, user } = action
    setPending(null)
    setBusy(action)
    setActionError(null)
    try {
      if (kind === 'reset') teammates.add((await usersApi.resetPassword(user.username)).account)
      else if (kind === 'retire') await usersApi.setRetired(user.id, true)
      else if (kind === 'reactivate') await usersApi.setRetired(user.id, false)
      else if (kind === 'promote') await usersApi.setAdmin(user.id, true)
      else {
        await usersApi.setAdmin(user.id, false)
        // The list is admin only now, so don't reload it.
        onSteppedDown()
        return
      }
    } catch (err) {
      setActionError(errorText(err))
    }
    setBusy(null)
    void load()
  }

  const needle = filter.trim().replace(/^@/, '').toLowerCase()
  const shown = users?.filter((u) => u.username.includes(needle)) ?? []
  const activeAdmins = users?.filter((u) => u.isAdmin && !u.retired).length ?? 0

  // Reactivating is harmless, so it needs no confirmation.
  const ask = (kind: Kind, user: ManagedUser) =>
    kind === 'reactivate' ? void run({ kind, user }) : setPending({ kind, user })
  const actionButton = (kind: Kind, user: ManagedUser) => (
    <Button
      key={kind}
      size="small"
      variant="minimal"
      intent={kind === 'retire' ? 'danger' : undefined}
      icon={actions[kind].icon}
      title={actions[kind].text}
      aria-label={actions[kind].label(user.username)}
      loading={busy?.kind === kind && busy.user.id === user.id}
      disabled={busy !== null}
      onClick={() => ask(kind, user)}
    />
  )
  function rowActions(u: ManagedUser): Kind[] {
    if (u.retired) return ['reactivate']
    if (u.id === me) return u.isAdmin && activeAdmins > 1 ? ['step-down'] : []
    return [...(u.isAdmin ? [] : ['promote' as const]), 'reset', 'retire']
  }

  return (
    <div className="admin-people">
      <H4 className="setup-subheading">Add people</H4>
      <p className={Classes.TEXT_MUTED}>
        Each new account gets a temporary password, which the person must change when they first sign in.
      </p>
      <TeammatesForm teammates={{ ...teammates, add: addAndReload }} />

      <div className="admin-people-header">
        <H4 className="setup-subheading">Accounts{users ? ` (${users.length})` : ''}</H4>
        {users && users.length > 5 && (
          <InputGroup
            className="admin-people-filter"
            leftIcon="search"
            placeholder="Filter"
            size="small"
            value={filter}
            onValueChange={setFilter}
            aria-label="Filter accounts"
          />
        )}
      </div>
      {actionError && <Callout intent="danger" role="alert" className="admin-error">{actionError}</Callout>}
      {loadError ? (
        <Callout intent="danger" role="alert" className="admin-error">
          {loadError} <Button size="small" variant="minimal" text="Try again" onClick={() => void load()} />
        </Callout>
      ) : users === null ? (
        <Spinner size={24} className="admin-spinner" />
      ) : (
        <div className="admin-people-scroll">
          <HTMLTable compact className="admin-people-table">
            <thead>
              <tr><th>Username</th><th>Status</th><th>Joined</th><th aria-label="Actions" /></tr>
            </thead>
            <tbody>
              {shown.map((u) => (
                <tr key={u.id} className={u.retired ? 'admin-retired' : undefined}>
                  <td>
                    @{u.username}
                    {u.id === me && <span className={Classes.TEXT_MUTED}> (you)</span>}
                  </td>
                  <td>
                    <div className="admin-tags">
                      {u.retired && <Tag minimal icon="disable" title="Can’t sign in until reactivated">Retired</Tag>}
                      {u.isAdmin && <Tag minimal intent="primary" icon="shield">Admin</Tag>}
                      {u.mustChangePassword && <Tag minimal intent="warning" icon="key" title="Hasn’t chosen their own password yet">Temporary password</Tag>}
                      {u.locked && <Tag minimal intent="danger" icon="lock" title="Too many wrong passwords. Unlocks on its own, or reset the password.">Locked</Tag>}
                      {u.totpEnabled && <Tag minimal icon="mobile-phone" title="Signs in with an authenticator app">Two-factor</Tag>}
                    </div>
                  </td>
                  <td className={Classes.TEXT_MUTED}>{new Date(u.createdAt).toLocaleDateString()}</td>
                  <td className="admin-actions">{rowActions(u).map((kind) => actionButton(kind, u))}</td>
                </tr>
              ))}
              {shown.length === 0 && (
                <tr><td colSpan={4} className={Classes.TEXT_MUTED}>No one matches “{filter}”.</td></tr>
              )}
            </tbody>
          </HTMLTable>
        </div>
      )}

      <Alert
        isOpen={pending !== null}
        icon={pending ? actions[pending.kind].icon : undefined}
        intent={pending?.kind === 'step-down' || pending?.kind === 'promote' ? 'warning' : 'danger'}
        confirmButtonText={pending ? actions[pending.kind].text : undefined}
        cancelButtonText="Cancel"
        className={alertTheme()}
        canEscapeKeyCancel
        onCancel={() => setPending(null)}
        onConfirm={() => pending && void run(pending)}
      >
        {pending?.kind === 'reset' && (
          <p>
            Reset the password of <strong>@{pending.user.username}</strong>? They are signed out everywhere and
            their old password stops working. Two-factor sign-in stays as it is.
          </p>
        )}
        {pending?.kind === 'promote' && (
          <p>
            Make <strong>@{pending.user.username}</strong> an admin? They can then manage everyone’s accounts and
            the workspace’s settings, make others admins, and retire accounts, other admins’ too. Only they can
            give up being an admin.
          </p>
        )}
        {pending?.kind === 'step-down' && (
          <p>
            Stop being an admin? You keep your account and projects, but lose access to this view. Only another
            admin can make you one again.
          </p>
        )}
        {pending?.kind === 'retire' && (
          <p>
            Retire <strong>@{pending.user.username}</strong>? They are signed out and can’t sign in again until
            an admin reactivates the account. Their projects and tasks stay as they are
            {pending.user.isAdmin ? ', and they are still an admin when reactivated' : ''}.
          </p>
        )}
      </Alert>
    </div>
  )
}
