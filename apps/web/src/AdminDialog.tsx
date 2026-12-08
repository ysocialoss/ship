import {
  Alert, Button, Callout, Classes, Dialog, DialogBody, H4, HTMLTable, InputGroup, Spinner, Tab, Tabs, Tag,
} from '@blueprintjs/core'
import { useCallback, useEffect, useState } from 'react'
import type { CreatedAccount } from './accountFiles'
import { ApiError, type ManagedUser, usersApi, type WorkspaceSettings } from './api'
import { unsavedPasswords, useLeaveGuard } from './leaveGuard'
import { TeammatesForm } from './setup/TeammatesForm'
import { useTeammates } from './setup/teammates'
import { WorkspaceForm } from './setup/WorkspaceForm'

type TabId = 'people' | 'workspace'
type Pending = { kind: 'reset' | 'remove'; user: ManagedUser }

const errorText = (err: unknown) => (err instanceof ApiError ? err.message : 'Could not reach the server')
// Alerts open outside the app's element, so they need the theme passed on.
const alertTheme = () => (document.querySelector('.app-shell.bp6-dark') ? Classes.DARK : undefined)

/** The admin's view: everyone's accounts, and the workspace's settings. */
export function AdminDialog({ isOpen, onClose, me, settings, onSettingsChange }: {
  isOpen: boolean
  onClose: () => void
  /** The signed-in admin's id. */
  me: string
  settings: WorkspaceSettings
  onSettingsChange: (settings: WorkspaceSettings) => void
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
            <Tab id="people" title="People" panel={isOpen ? <PeoplePanel me={me} teammates={teammates} /> : undefined} />
            <Tab
              id="workspace"
              title="Workspace"
              panel={<WorkspaceForm settings={settings} submitText="Save" onSaved={onSettingsChange} />}
            />
          </Tabs>
        </DialogBody>
      </Dialog>
      {leave.alert}
    </>
  )
}

function PeoplePanel({ me, teammates }: { me: string; teammates: ReturnType<typeof useTeammates> }) {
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

  async function confirm() {
    if (!pending) return
    const { kind, user } = pending
    setPending(null)
    setBusy(pending)
    setActionError(null)
    try {
      if (kind === 'reset') teammates.add((await usersApi.resetPassword(user.username)).account)
      else await usersApi.remove(user.id)
    } catch (err) {
      setActionError(errorText(err))
    } finally {
      setBusy(null)
      void load()
    }
  }

  const needle = filter.trim().replace(/^@/, '').toLowerCase()
  const shown = users?.filter((u) => u.username.includes(needle)) ?? []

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
                <tr key={u.id}>
                  <td>
                    @{u.username}
                    {u.id === me && <span className={Classes.TEXT_MUTED}> (you)</span>}
                  </td>
                  <td>
                    <div className="admin-tags">
                      {u.isAdmin && <Tag minimal intent="primary" icon="shield">Admin</Tag>}
                      {u.mustChangePassword && <Tag minimal intent="warning" icon="key" title="Hasn’t chosen their own password yet">Temporary password</Tag>}
                      {u.locked && <Tag minimal intent="danger" icon="lock" title="Too many wrong passwords. Unlocks on its own, or reset the password.">Locked</Tag>}
                      {u.totpEnabled && <Tag minimal icon="mobile-phone" title="Signs in with an authenticator app">Two-factor</Tag>}
                    </div>
                  </td>
                  <td className={Classes.TEXT_MUTED}>{new Date(u.createdAt).toLocaleDateString()}</td>
                  <td className="admin-actions">
                    {!u.isAdmin && (
                      <>
                        <Button
                          size="small"
                          variant="minimal"
                          icon="key"
                          title="Reset password"
                          aria-label={`Reset @${u.username}’s password`}
                          loading={busy?.kind === 'reset' && busy.user.id === u.id}
                          disabled={busy !== null}
                          onClick={() => setPending({ kind: 'reset', user: u })}
                        />
                        <Button
                          size="small"
                          variant="minimal"
                          intent="danger"
                          icon="trash"
                          title="Remove account"
                          aria-label={`Remove @${u.username}`}
                          loading={busy?.kind === 'remove' && busy.user.id === u.id}
                          disabled={busy !== null}
                          onClick={() => setPending({ kind: 'remove', user: u })}
                        />
                      </>
                    )}
                  </td>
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
        icon={pending?.kind === 'remove' ? 'trash' : 'key'}
        intent="danger"
        confirmButtonText={pending?.kind === 'remove' ? 'Remove account' : 'Reset password'}
        cancelButtonText="Cancel"
        className={alertTheme()}
        canEscapeKeyCancel
        onCancel={() => setPending(null)}
        onConfirm={() => void confirm()}
      >
        {pending?.kind === 'reset' && (
          <p>
            Reset the password of <strong>@{pending.user.username}</strong>? They are signed out everywhere and
            their old password stops working. Two-factor sign-in stays as it is.
          </p>
        )}
        {pending?.kind === 'remove' && (
          <>
            <p>Remove <strong>@{pending.user.username}</strong>? They are signed out and can’t sign in again.</p>
            <p>
              {pending.user.ownedProjects > 0
                ? <>The <strong>{pending.user.ownedProjects} project{pending.user.ownedProjects === 1 ? '' : 's'}</strong> they own {pending.user.ownedProjects === 1 ? 'is' : 'are'} deleted too, with all {pending.user.ownedProjects === 1 ? 'its' : 'their'} tasks. </>
                : null}
              This can’t be undone.
            </p>
          </>
        )}
      </Alert>
    </div>
  )
}
