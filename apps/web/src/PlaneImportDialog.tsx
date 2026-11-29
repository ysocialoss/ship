import {
  Button, Callout, Checkbox, Classes, Dialog, DialogBody, DialogFooter, FormGroup, Icon, InputGroup, ProgressBar, Tag,
} from '@blueprintjs/core'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { ApiError, importApi } from './api'
import type { PlaneImportJob, PlanePreview } from './api'
import { choicesFrom, draftsFor, etaText, jobTitle } from './planeImport'
import type { PersonDraft, PersonState, PlaneImport } from './planeImport'
import { PlanePeopleStep } from './PlanePeopleStep'
import { projectPath } from './routing'

interface PlaneImportDialogProps {
  isOpen: boolean
  onClose: () => void
  /** The app-wide import, which keeps running while this dialog is closed. */
  planeImport: PlaneImport
  /** The signed-in user's username, to recognise them among the Plane members. */
  me: string
}

const count = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`

const errorText = (err: unknown) => (err instanceof ApiError ? err.message : 'Something went wrong. Try again.')

/**
 * Four steps: connect to Plane, pick projects, choose who each Plane member is in ship, then watch the
 * import (or leave it running in the background).
 */
export function PlaneImportDialog({ isOpen, onClose, planeImport, me }: PlaneImportDialogProps) {
  const [url, setUrl] = useState('')
  const [token, setToken] = useState('')
  const [preview, setPreview] = useState<PlanePreview | null>(null)
  const [chosen, setChosen] = useState<Set<string>>(new Set())
  const [comments, setComments] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [peopleStep, setPeopleStep] = useState(false)
  const [drafts, setDrafts] = useState<Record<string, PersonDraft>>({})
  const [personStates, setPersonStates] = useState<Record<string, PersonState>>({})
  const { job } = planeImport
  const peopleBlocked = Object.values(personStates).some((s) => s === 'invalid' || s === 'checking')

  function reset() {
    setPreview(null)
    setError(null)
    setChosen(new Set())
    setPeopleStep(false)
    setDrafts({})
    setPersonStates({})
    // The token is only needed for this one import; don't keep it around.
    setToken('')
  }

  /** Closing never stops a running import; a finished one is dismissed. */
  function close() {
    if (job && job.status !== 'running') {
      planeImport.clear()
      reset()
    }
    onClose()
  }

  function importMore() {
    planeImport.clear()
    reset()
  }

  async function connect(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const result = await importApi.planePreview(url, token)
      setPreview(result)
      setChosen(new Set(result.projects.filter((p) => !p.alreadyInShip).map((p) => p.id)))
      setDrafts(draftsFor(result.people))
      setPersonStates({})
      setPeopleStep(false)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  async function start() {
    setBusy(true)
    setError(null)
    try {
      const people = preview ? choicesFrom(preview.people, drafts) : []
      await planeImport.start(url, token, [...chosen], comments, people)
      // The server holds the token for the job; the form doesn't need it any more.
      setToken('')
      setPreview(null)
      setPeopleStep(false)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  const toggle = (id: string) =>
    setChosen((set) => {
      const next = new Set(set)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  return (
    <Dialog
      isOpen={isOpen}
      onClose={close}
      title="Import from Plane"
      icon="import"
      usePortal={false}
      className="plane-import-dialog"
    >
      {job ? (
        <JobView
          job={job}
          error={planeImport.pollError}
          onClose={close}
          onAgain={importMore}
          onCancel={() => void planeImport.cancel()}
        />
      ) : preview && peopleStep ? (
        <>
          <DialogBody>
            <PlanePeopleStep
              people={preview.people}
              drafts={drafts}
              me={me}
              onChange={(planeId, draft) => setDrafts((all) => ({ ...all, [planeId]: draft }))}
              onStates={setPersonStates}
            />
            {error && <Callout intent="danger" role="alert">{error}</Callout>}
          </DialogBody>
          <DialogFooter
            actions={
              <>
                <Button onClick={() => setPeopleStep(false)} disabled={busy}>Back</Button>
                <Button
                  intent="primary"
                  icon="import"
                  onClick={() => void start()}
                  loading={busy}
                  disabled={peopleBlocked}
                >
                  Import {chosen.size} {chosen.size === 1 ? 'project' : 'projects'}
                </Button>
              </>
            }
          />
        </>
      ) : preview ? (
        <>
          <DialogBody>
            <p>
              Found <strong>{preview.projects.length}</strong> {preview.projects.length === 1 ? 'project' : 'projects'} in
              {' '}<strong>{preview.workspace}</strong>. Pick what to bring over:
            </p>
            {preview.projects.length === 0 ? (
              <Callout>This workspace has no projects your token can see.</Callout>
            ) : (
              <div className="plane-import-list">
                {preview.projects.map((project) => (
                  <Checkbox key={project.id} checked={chosen.has(project.id)} onChange={() => toggle(project.id)}>
                    {project.name}
                    {project.identifier && <span className={Classes.TEXT_MUTED}> · {project.identifier}</span>}
                    {project.alreadyInShip && <Tag minimal className="plane-import-tag">Already in ship</Tag>}
                  </Checkbox>
                ))}
              </div>
            )}
            <Checkbox checked={comments} onChange={() => setComments((v) => !v)}>
              Include comments
              <span className={Classes.TEXT_MUTED}> (slower: Plane allows 60 requests a minute, one per work item)</span>
            </Checkbox>
            <p className={Classes.TEXT_MUTED}>
              Work items, states, priorities (as urgency), labels, modules, cycles (as labels), sub-items, intake and assignees are imported.
              {preview.people.length > 0
                ? ' Next, choose which ship account each Plane member becomes.'
                : ' People with the same username in ship are invited, and their assignments show once they accept.'}
              {' '}The import runs in the background, so you can keep working meanwhile.
            </p>
            {error && <Callout intent="danger" role="alert">{error}</Callout>}
          </DialogBody>
          <DialogFooter
            actions={
              <>
                <Button onClick={() => setPreview(null)} disabled={busy}>Back</Button>
                {preview.people.length > 0 ? (
                  <Button intent="primary" rightIcon="arrow-right" onClick={() => setPeopleStep(true)} disabled={!chosen.size}>
                    Next: people
                  </Button>
                ) : (
                  <Button intent="primary" icon="import" onClick={() => void start()} loading={busy} disabled={!chosen.size}>
                    Import {chosen.size} {chosen.size === 1 ? 'project' : 'projects'}
                  </Button>
                )}
              </>
            }
          />
        </>
      ) : (
        <form onSubmit={(event) => void connect(event)}>
          <DialogBody>
            <FormGroup
              label="Plane workspace address"
              labelFor="plane-url"
              helperText="Open your workspace in Plane and copy the address, e.g. https://plane.example.com/my-team"
            >
              <InputGroup
                id="plane-url"
                type="url"
                required
                autoFocus
                placeholder="https://plane.example.com/my-team"
                value={url}
                onChange={(event) => setUrl(event.currentTarget.value)}
              />
            </FormGroup>
            <FormGroup
              label="Plane API token"
              labelFor="plane-token"
              helperText="In Plane: Profile settings → Personal access tokens → Add token. It is used for this import only and never saved."
            >
              <InputGroup
                id="plane-token"
                type="password"
                required
                autoComplete="off"
                placeholder="plane_api_…"
                value={token}
                onChange={(event) => setToken(event.currentTarget.value)}
              />
            </FormGroup>
            {error && <Callout intent="danger" role="alert">{error}</Callout>}
          </DialogBody>
          <DialogFooter
            actions={
              <>
                <Button onClick={close}>Cancel</Button>
                <Button type="submit" intent="primary" loading={busy} disabled={!url.trim() || !token.trim()}>
                  Connect
                </Button>
              </>
            }
          />
        </form>
      )}
    </Dialog>
  )
}

type ProjectStatus = PlaneImportJob['projects'][number]['status']

const isActive = (status: ProjectStatus) => status === 'fetching' || status === 'saving'

const statusIcon = (status: ProjectStatus) =>
  status === 'done' ? 'tick-circle'
    : status === 'failed' ? 'error'
    : status === 'cancelled' ? 'disable'
    : status === 'waiting' ? 'circle' : 'refresh'

function JobView({ job, error, onClose, onAgain, onCancel }: {
  job: PlaneImportJob
  error: string | null
  onClose: () => void
  onAgain: () => void
  onCancel: () => void
}) {
  const running = job.status === 'running'
  const imported = job.projects.filter((p) => p.status === 'done')
  const settled = job.projects.filter((p) => p.status !== 'waiting' && !isActive(p.status)).length
  const current = job.projects.find((p) => isActive(p.status))
  const eta = etaText(current?.etaSeconds)
  const total = (key: 'workItems' | 'modules' | 'comments' | 'intake' | 'invites' | 'unmatchedAssignees') =>
    imported.reduce((sum, p) => sum + (p.stats?.[key] ?? 0), 0)

  return (
    <>
      <DialogBody>
        <div className="plane-import-overall">
          <div className="plane-import-row">
            <strong>{jobTitle(job)}</strong>
            <span className={Classes.TEXT_MUTED}>
              {running
                ? `${Math.floor(job.progress * 100)}% · ${settled} of ${count(job.projects.length, 'project')}`
                : `${imported.length} of ${count(job.projects.length, 'project')} imported`}
            </span>
          </div>
          {(running || job.status === 'done') && (
            <ProgressBar
              intent={running ? 'primary' : 'success'}
              animate={running}
              stripes={running}
              value={running ? Math.max(job.progress, 0.02) : 1}
            />
          )}
          {running && !current && job.step && (
            <div className={Classes.TEXT_MUTED + ' plane-import-detail'}>{job.step}</div>
          )}
          {running && current && (
            <div className={Classes.TEXT_MUTED + ' plane-import-detail'}>
              {current.name}: {current.step}
              {current.total > 0 && ` ${Math.min(current.done + 1, current.total)} of ${current.total}`}
              {eta && ` · ${eta}`}
            </div>
          )}
        </div>
        <ul className="plane-import-progress">
          {job.projects.map((project) => (
            <li key={project.planeId}>
              <div className="plane-import-row">
                <Icon
                  icon={statusIcon(project.status)}
                  intent={project.status === 'done' ? 'success' : project.status === 'failed' ? 'danger' : 'none'}
                />
                <strong>{project.name}</strong>
                <span className={Classes.TEXT_MUTED}>
                  {isActive(project.status) ? `${Math.floor(project.progress * 100)}%` : project.step}
                </span>
                {project.shipProjectId && (
                  <a href={projectPath(project.shipProjectId, 'work-items')} onClick={onClose}>Open</a>
                )}
              </div>
              {isActive(project.status) && <ProgressBar intent="primary" stripes={false} value={project.progress} />}
              {project.error && <div className="plane-import-error">{project.error}</div>}
            </li>
          ))}
        </ul>
        {!running && imported.length > 0 && (
          <Callout intent="success" icon="tick">
            Imported {count(imported.length, 'project')} with {count(total('workItems'), 'work item')},
            {' '}{count(total('modules'), 'module')}, {count(total('intake'), 'intake item')} and {count(total('comments'), 'comment')}.
            {total('invites') > 0 && ` Invited ${count(total('invites'), 'person', 'people')} with the same username in ship.`}
            {total('unmatchedAssignees') > 0 &&
              ` ${count(total('unmatchedAssignees'), 'assignee')} had no ship account and ${total('unmatchedAssignees') === 1 ? 'is' : 'are'} named in the work item descriptions.`}
            {' '}Pages, views and attachments aren't imported.
          </Callout>
        )}
        {job.accounts.length > 0 && <CreatedAccounts accounts={job.accounts} />}
        {job.accountProblems.length > 0 && (
          <Callout intent="warning">{job.accountProblems.join('. ')}. Their work items were left unassigned.</Callout>
        )}
        {!running && job.error && <Callout intent="danger" role="alert">{job.error}</Callout>}
        {error && <Callout intent="warning" role="alert">{error}</Callout>}
      </DialogBody>
      <DialogFooter
        actions={
          running ? (
            <>
              <Button variant="minimal" intent="danger" onClick={onCancel} disabled={job.cancelling}>
                Cancel import
              </Button>
              <Button intent="primary" onClick={onClose}>Continue in background</Button>
            </>
          ) : (
            <>
              <Button onClick={onAgain}>Import more</Button>
              <Button intent="primary" onClick={onClose}>Done</Button>
            </>
          )
        }
      />
    </>
  )
}

/** The accounts this import made, with their temporary passwords, for the importer to hand on. */
function CreatedAccounts({ accounts }: { accounts: PlaneImportJob['accounts'] }) {
  const [copied, setCopied] = useState(false)
  const text = accounts.map((a) => `${a.planeName}\t@${a.username}\t${a.password}`).join('\n')

  function copy() {
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    }, () => {})
  }

  return (
    <Callout icon="key" className="plane-accounts" title={`New accounts (${accounts.length})`}>
      <p>
        Send each person their username and temporary password. They must choose their own password when
        they first sign in. The passwords are only shown here, and only for an hour.
      </p>
      <table className={Classes.HTML_TABLE + ' ' + Classes.COMPACT + ' plane-accounts-table'}>
        <thead>
          <tr><th>Plane member</th><th>Username</th><th>Temporary password</th></tr>
        </thead>
        <tbody>
          {accounts.map((a) => (
            <tr key={a.username}>
              <td>{a.planeName}</td>
              <td>@{a.username}</td>
              <td><code>{a.password}</code></td>
            </tr>
          ))}
        </tbody>
      </table>
      <Button size="small" icon={copied ? 'tick' : 'duplicate'} onClick={copy}>
        {copied ? 'Copied' : 'Copy all'}
      </Button>
    </Callout>
  )
}
