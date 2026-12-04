import { Button, Callout, FormGroup, InputGroup, Switch } from '@blueprintjs/core'
import { type FormEvent, type ReactNode, useState } from 'react'
import { ApiError, settingsApi, type WorkspaceSettings } from '../api'

/** Name and registration, used by setup and by the admin's settings dialog. */
export function WorkspaceForm({ settings, submitText, onSaved, actions }: {
  settings: WorkspaceSettings
  submitText: string
  onSaved: (settings: WorkspaceSettings) => void
  /** Extra buttons after the submit button, e.g. Skip. Hidden once something changed, so no edit gets lost. */
  actions?: ReactNode
}) {
  const [name, setName] = useState(settings.workspaceName)
  const [open, setOpen] = useState(settings.registrationOpen)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      onSaved(await settingsApi.update({ workspaceName: name, registrationOpen: open }))
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not reach the server')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="auth-form" onSubmit={(event) => void submit(event)}>
      <FormGroup label="Workspace name" labelFor="workspace-name">
        <InputGroup id="workspace-name" maxLength={60} value={name} onValueChange={setName} />
      </FormGroup>
      <Switch checked={open} onChange={() => setOpen((v) => !v)}>
        Anyone who can open this site may register
      </Switch>
      {error && <Callout intent="danger" role="alert">{error}</Callout>}
      <div className="tfa-actions">
        <Button type="submit" intent="primary" text={submitText} loading={busy} disabled={!name.trim()} />
        {name === settings.workspaceName && open === settings.registrationOpen && actions}
      </div>
    </form>
  )
}
