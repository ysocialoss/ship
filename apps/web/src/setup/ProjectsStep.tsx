import { Button, Callout, Classes, FormGroup, InputGroup } from '@blueprintjs/core'
import { type FormEvent, useEffect, useState } from 'react'
import { ApiError, projectsApi } from '../api'
import type { PlaneImport } from '../planeImport'
import { PlaneImportFlow } from '../PlaneImportFlow'
import { usePlaneImportForm } from '../planeImportForm'

/** Step 4: import from Plane, create a first project, or start empty. */
export function ProjectsStep({ planeImport, me, onNext, onOwnBack }: {
  planeImport: PlaneImport
  me: string
  onNext: () => void
  /** Whether this shows a Back button of its own. */
  onOwnBack: (shown: boolean) => void
}) {
  const form = usePlaneImportForm(planeImport)
  const [mode, setMode] = useState<'choose' | 'plane' | 'create'>('choose')
  const [name, setName] = useState('')
  const [existing, setExisting] = useState<string[]>([])
  const ownBack = !planeImport.job && mode !== 'choose'
  const choosing = !planeImport.job && mode === 'choose'

  useEffect(() => {
    onOwnBack(ownBack)
    return () => onOwnBack(false)
  }, [ownBack, onOwnBack])

  // So that coming back here doesn't look like nothing was made yet.
  useEffect(() => {
    if (!choosing) return
    let active = true
    projectsApi.list().then(({ projects }) => active && setExisting(projects.map((p) => p.name)), () => {})
    return () => {
      active = false
    }
  }, [choosing])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function create(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await projectsApi.create({ name })
      onNext()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not reach the server')
      setBusy(false)
    }
  }

  // An import that is running (or just finished) shows its progress, also after a reload.
  if (planeImport.job || mode === 'plane') {
    return (
      <div className="setup-plane">
        <PlaneImportFlow
          form={form}
          planeImport={planeImport}
          me={me}
          cancelText="Back"
          links={false}
          onClose={() => (planeImport.job ? onNext() : setMode('choose'))}
        />
      </div>
    )
  }

  if (mode === 'create') {
    return (
      <form className="auth-form" onSubmit={(event) => void create(event)}>
        <FormGroup label="Project name" labelFor="project-name">
          <InputGroup id="project-name" autoFocus maxLength={200} value={name} onValueChange={setName} />
        </FormGroup>
        {error && <Callout intent="danger" role="alert">{error}</Callout>}
        <div className="tfa-actions">
          <Button type="submit" intent="primary" text="Create project" loading={busy} disabled={!name.trim()} />
          <Button variant="minimal" text="Back" onClick={() => setMode('choose')} />
        </div>
      </form>
    )
  }

  return (
    <div className="setup-choices">
      {existing.length > 0 && (
        <Callout intent="success" icon="tick" className="setup-existing">
          You already have {existing.length === 1 ? 'a project' : `${existing.length} projects`}:
          {' '}<strong>{existing.slice(0, 5).join(', ')}</strong>{existing.length > 5 && ` and ${existing.length - 5} more`}.
        </Callout>
      )}
      <p className={Classes.TEXT_MUTED}>You can always import or create more projects later.</p>
      <Button icon="import" alignText="start" text="Import from Plane" onClick={() => setMode('plane')} fill />
      <Button icon="plus" alignText="start" text={existing.length ? 'Create another project' : 'Create a project'} onClick={() => setMode('create')} fill />
      <div className="tfa-actions">
        {existing.length > 0
          ? <Button intent="primary" text="Continue" onClick={onNext} fill />
          : <Button variant="minimal" text="Start empty" onClick={onNext} fill />}
      </div>
    </div>
  )
}
