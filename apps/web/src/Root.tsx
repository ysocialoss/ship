import { Button, Callout, H3, Spinner } from '@blueprintjs/core'
import { useCallback, useEffect, useState } from 'react'
import { authApi, setupApi, type SetupStatus, type User, type WorkspaceSettings } from './api'
import App from './App'
import { AuthPage } from './AuthPage'
import { ChangePasswordPage } from './ChangePasswordPage'
import { CreateAdminPage } from './setup/CreateAdminPage'
import { choosePage } from './setup/page'
import { SetupPage } from './setup/SetupPage'
import { SetupShell } from './setup/SetupShell'

type State = { status: SetupStatus; user: User | null }

export function Root() {
  const [state, setState] = useState<State | null>(null)
  const [failed, setFailed] = useState(false)
  // Set when the user signs in during this page load (not when restoring a session).
  const [promptTotp, setPromptTotp] = useState(false)

  const load = useCallback(
    () =>
      Promise.all([setupApi.status(), authApi.me().then((r) => r.user, () => null)]).then(
        ([status, user]) => {
          setFailed(false)
          setState({ status, user })
        },
        () => setFailed(true),
      ),
    [],
  )
  useEffect(() => {
    void load()
  }, [load])

  const page = state && choosePage(state.status, state.user)

  // Until setup is finished every address leads to /setup; afterwards it doesn't exist.
  useEffect(() => {
    if (!page) return
    const { pathname, hash } = window.location
    if (page === 'app' || page === 'login') {
      if (pathname === '/setup') window.history.replaceState(null, '', '/')
    } else if (pathname !== '/setup' || hash) {
      window.history.replaceState(null, '', '/setup')
    }
  }, [page])

  if (failed) {
    return (
      <SetupShell>
        <Callout intent="danger" role="alert">Could not reach the server.</Callout>
        <Button className="setup-back" icon="refresh" text="Retry" onClick={() => void load()} />
      </SetupShell>
    )
  }
  if (!state || !page) return <Spinner className="page-spinner" />

  const { status, user } = state
  const setUser = (next: User | null) => setState((s) => s && { ...s, user: next })
  const setStatus = (patch: Partial<SetupStatus>) => setState((s) => s && { ...s, status: { ...s.status, ...patch } })
  const setSettings = (settings: WorkspaceSettings) => setStatus(settings)
  const logout = () => {
    void authApi.logout().finally(() => {
      setPromptTotp(false)
      setUser(null)
    })
  }

  // Closing the offer without turning it on counts as "no", on every device. Profile still has it.
  const closeTotpPrompt = () => {
    setPromptTotp(false)
    if (!user || user.totpEnabled || user.totpPromptDismissed) return
    setUser({ ...user, totpPromptDismissed: true })
    // If this fails, the next sign-in asks once more.
    authApi.totpDismissPrompt().catch(() => {})
  }

  if (page === 'create-admin') {
    return (
      <CreateAdminPage
        onCreated={(admin) => setState({ status: { ...status, adminExists: true, step: 'workspace' }, user: admin })}
        onTaken={() => void load()}
      />
    )
  }
  if (page === 'setup-login' || page === 'login') {
    const finished = page === 'login'
    return (
      <AuthPage
        workspaceName={status.workspaceName}
        registrationOpen={finished && status.registrationOpen}
        note={finished ? undefined : 'Log in as the admin to continue setting up Ship.'}
        onAuthenticated={(u) => {
          // Signed in, the server also says which setup step to resume.
          if (!finished) return void load()
          setPromptTotp(!u.totpEnabled && !u.totpPromptDismissed)
          setUser(u)
        }}
      />
    )
  }
  if (page === 'waiting' || !user) {
    return (
      <SetupShell>
        <H3>Almost there</H3>
        <p>The admin is still setting up Ship.</p>
        <div className="tfa-actions">
          <Button icon="refresh" text="Check again" onClick={() => void load()} />
          <Button variant="minimal" text="Log out" onClick={logout} />
        </div>
      </SetupShell>
    )
  }
  if (page === 'setup') {
    return (
      <SetupPage
        user={user}
        status={status}
        onUserChange={setUser}
        onTwoFactorClose={closeTotpPrompt}
        onSettingsChange={setSettings}
        onStale={() => void load()}
        onFinished={() => setStatus({ complete: true })}
      />
    )
  }
  if (user.mustChangePassword) {
    return <ChangePasswordPage user={user} onChanged={setUser} onLogout={logout} />
  }
  return (
    <App
      user={user}
      onUserChange={setUser}
      promptTotp={promptTotp}
      onPromptTotpClose={closeTotpPrompt}
      onLogout={logout}
      settings={status}
      onSettingsChange={setSettings}
    />
  )
}
