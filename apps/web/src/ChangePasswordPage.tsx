import { Button, Callout, Card, Classes, FormGroup, H3, InputGroup, Intent } from '@blueprintjs/core'
import { type FormEvent, useState, useSyncExternalStore } from 'react'
import { ApiError, authApi, type User } from './api'
import { darkPreference } from './media'

type Props = {
  user: User
  onChanged: (user: User) => void
  onLogout: () => void
}

/**
 * Shown instead of the app to accounts on a temporary password (e.g. made by a Plane import).
 * The server refuses everything else until the password is changed.
 */
export function ChangePasswordPage({ user, onChanged, onLogout }: Props) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [repeat, setRepeat] = useState('')
  const [error, setError] = useState<ApiError | null>(null)
  const [loading, setLoading] = useState(false)
  const darkMode = useSyncExternalStore(darkPreference.subscribe, darkPreference.getSnapshot)
  const pageClass = darkMode ? `auth-page app-shell ${Classes.DARK}` : 'auth-page app-shell'
  const mismatch = repeat.length > 0 && next !== repeat
  const fieldError = (name: string) => error?.fieldErrors[name]?.[0]

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (mismatch) return
    setLoading(true)
    setError(null)
    try {
      onChanged((await authApi.changePassword(current, next)).user)
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'Could not reach the server'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className={pageClass}>
      <Card className="auth-card">
        <div className="auth-brand">
          <span className="ship-logo ship-logo-lg" aria-hidden="true" />
          <span>Ship</span>
        </div>
        <H3>Choose your password</H3>
        <p className={Classes.TEXT_MUTED}>
          Welcome, @{user.username}. Your account was set up with a temporary password. Pick your own to start using ship.
        </p>
        <form className="auth-form" onSubmit={(event) => void submit(event)}>
          {/* Lets password managers save the new password under the right username. */}
          <input type="text" name="username" autoComplete="username" value={user.username} readOnly hidden />
          <FormGroup label="Temporary password" labelFor="current-password">
            <InputGroup
              id="current-password"
              type="password"
              autoFocus
              autoComplete="current-password"
              value={current}
              onValueChange={setCurrent}
            />
          </FormGroup>
          <FormGroup
            label="New password"
            labelFor="new-password"
            intent={fieldError('newPassword') ? Intent.DANGER : Intent.NONE}
            helperText={fieldError('newPassword') ?? 'At least 12 characters.'}
          >
            <InputGroup
              id="new-password"
              type="password"
              autoComplete="new-password"
              value={next}
              onValueChange={setNext}
              intent={fieldError('newPassword') ? Intent.DANGER : Intent.NONE}
            />
          </FormGroup>
          <FormGroup
            label="Repeat new password"
            labelFor="repeat-password"
            intent={mismatch ? Intent.DANGER : Intent.NONE}
            helperText={mismatch ? 'The passwords don’t match' : undefined}
          >
            <InputGroup
              id="repeat-password"
              type="password"
              autoComplete="new-password"
              value={repeat}
              onValueChange={setRepeat}
              intent={mismatch ? Intent.DANGER : Intent.NONE}
            />
          </FormGroup>
          {error && !fieldError('newPassword') && (
            <Callout intent={Intent.DANGER} icon="error">{error.message}</Callout>
          )}
          <Button
            type="submit"
            intent={Intent.PRIMARY}
            text="Set password"
            loading={loading}
            disabled={!current || !next || next !== repeat}
            fill
          />
          <Button variant="minimal" text="Log out" onClick={onLogout} fill />
        </form>
      </Card>
    </div>
  )
}
