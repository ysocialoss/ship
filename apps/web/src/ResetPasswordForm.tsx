import { Alert, Button, Callout, Classes, FormGroup, InputGroup } from '@blueprintjs/core'
import { type FormEvent, useState } from 'react'
import type { CreatedAccount } from './accountFiles'
import { ApiError, usersApi } from './api'
import { normalizeUsername, validUsername } from './planeImport'

/** Gives someone who lost their password a new temporary one. */
export function ResetPasswordForm({ onReset }: { onReset: (account: CreatedAccount) => void }) {
  const [username, setUsername] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const name = normalizeUsername(username).replace(/^@/, '')

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!validUsername(name)) return setError('Type the person’s username.')
    setError(null)
    setConfirming(true)
  }

  async function reset() {
    setConfirming(false)
    setBusy(true)
    try {
      onReset((await usersApi.resetPassword(name)).account)
      setUsername('')
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not reach the server')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="auth-form" onSubmit={submit}>
      <FormGroup label="Username" labelFor="reset-username" helperText="Gives them a new temporary password. Two-factor sign-in stays as it is.">
        <InputGroup
          id="reset-username"
          autoComplete="off"
          value={username}
          onValueChange={setUsername}
          rightElement={<Button type="submit" size="small" text="Reset" loading={busy} />}
        />
      </FormGroup>
      {error && <Callout intent="danger" role="alert">{error}</Callout>}
      <Alert
        isOpen={confirming}
        icon="key"
        intent="danger"
        confirmButtonText="Reset password"
        cancelButtonText="Cancel"
        className={document.querySelector('.app-shell.bp6-dark') ? Classes.DARK : undefined}
        canEscapeKeyCancel
        onCancel={() => setConfirming(false)}
        onConfirm={() => void reset()}
      >
        <p>Reset the password of <strong>@{name}</strong>? They are signed out everywhere and their old password stops working.</p>
      </Alert>
    </form>
  )
}
