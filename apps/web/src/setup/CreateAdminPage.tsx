import { Button, Callout, Classes, FormGroup, H3, InputGroup } from '@blueprintjs/core'
import { type FormEvent, useState } from 'react'
import { ApiError, setupApi, type User } from '../api'
import { SetupShell } from './SetupShell'

/** Step 1: the first account, which becomes the admin. `onTaken` runs when someone else was faster. */
export function CreateAdminPage({ onCreated, onTaken }: { onCreated: (user: User) => void; onTaken: () => void }) {
  const [code, setCode] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [error, setError] = useState<ApiError | null>(null)
  const [busy, setBusy] = useState(false)
  const mismatch = repeat.length > 0 && repeat !== password
  const fieldError = (name: string) => error?.fieldErrors[name]?.[0]

  async function submit(event: FormEvent) {
    event.preventDefault()
    const missing: Record<string, string[]> = {}
    if (!code.trim()) missing.code = ['Enter the setup code']
    if (!username.trim()) missing.username = ['Choose a username']
    if (password.length < 12) missing.password = ['Use at least 12 characters']
    if (repeat !== password) missing.repeat = [repeat ? 'The passwords don’t match' : 'Repeat the password']
    if (Object.keys(missing).length) return setError(new ApiError(400, 'Check the marked fields', missing))
    setBusy(true)
    setError(null)
    try {
      onCreated((await setupApi.createAdmin(code, username, password)).user)
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) onTaken()
      else setError(err instanceof ApiError ? err : new ApiError(0, 'Could not reach the server'))
    } finally {
      setBusy(false)
    }
  }

  const field = (
    id: string, label: string, value: string, onChange: (value: string) => void,
    options: { type?: string; autoComplete: string; help?: string; error?: string; autoFocus?: boolean },
  ) => (
    <FormGroup
      label={label}
      labelFor={id}
      intent={options.error ? 'danger' : 'none'}
      helperText={options.error ?? options.help}
    >
      <InputGroup
        id={id}
        type={options.type ?? 'text'}
        autoFocus={options.autoFocus}
        autoComplete={options.autoComplete}
        value={value}
        onValueChange={onChange}
        intent={options.error ? 'danger' : 'none'}
      />
    </FormGroup>
  )

  return (
    <SetupShell current={0}>
      <H3>Welcome to Ship</H3>
      <p className={Classes.TEXT_MUTED}>Create your account to start. It will be the admin of this install.</p>
      <form className="auth-form" onSubmit={(event) => void submit(event)}>
        {field('setup-code', 'Setup code', code, setCode, {
          autoComplete: 'off', autoFocus: true, error: fieldError('code'),
          help: 'Printed in the API server’s log when it starts. This proves you run the server.',
        })}
        {field('username', 'Username', username, setUsername, { autoComplete: 'username', error: fieldError('username') })}
        {field('password', 'Password', password, setPassword, {
          type: 'password', autoComplete: 'new-password', error: fieldError('password'), help: 'At least 12 characters.',
        })}
        {field('repeat-password', 'Repeat password', repeat, setRepeat, {
          type: 'password', autoComplete: 'new-password', error: mismatch ? 'The passwords don’t match' : repeat ? undefined : fieldError('repeat'),
        })}
        {error && <Callout intent="danger" icon="error" role="alert">{error.message}</Callout>}
        <div className="tfa-actions">
          <Button
            type="submit"
            intent="primary"
            text="Create account"
            loading={busy}
            fill
          />
        </div>
      </form>
    </SetupShell>
  )
}
