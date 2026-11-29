import { Spinner } from '@blueprintjs/core'
import { useEffect, useState } from 'react'
import { authApi, type User } from './api'
import App from './App'
import { AuthPage } from './AuthPage'
import { ChangePasswordPage } from './ChangePasswordPage'

export function Root() {
  const [user, setUser] = useState<User | null | undefined>(undefined)
  // Set when the user signs in during this page load (not when restoring a session).
  const [promptTotp, setPromptTotp] = useState(false)

  useEffect(() => {
    authApi.me().then((r) => setUser(r.user), () => setUser(null))
  }, [])

  if (user === undefined) return <Spinner className="page-spinner" />
  if (user === null) {
    return (
      <AuthPage
        onAuthenticated={(u) => {
          setPromptTotp(!u.totpEnabled)
          setUser(u)
        }}
      />
    )
  }
  const logout = () => {
    void authApi.logout().finally(() => {
      setPromptTotp(false)
      setUser(null)
    })
  }
  if (user.mustChangePassword) {
    return <ChangePasswordPage user={user} onChanged={setUser} onLogout={logout} />
  }
  return (
    <App
      user={user}
      onUserChange={setUser}
      promptTotp={promptTotp}
      onPromptTotpClose={() => setPromptTotp(false)}
      onLogout={logout}
    />
  )
}
