import {
  Button, Callout, Checkbox, Classes, DialogBody, DialogFooter, FormGroup, Icon, InputGroup, ProgressBar, Tag,
} from '@blueprintjs/core'
import type { PlaneImportJob } from './api'
import { etaText, jobTitle } from './planeImport'
import type { PlaneImport } from './planeImport'
import type { usePlaneImportForm } from './planeImportForm'
import { PlanePeopleStep } from './PlanePeopleStep'
import { accountKey } from './accountFiles'
import { unsavedPasswords, useLeaveGuard } from './leaveGuard'
import { useSaved } from './savedSecrets'
import { CreatedAccounts } from './CreatedAccounts'
import { projectPath } from './routing'

const count = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`

interface PlaneImportFlowProps {
  form: ReturnType<typeof usePlaneImportForm>
  /** The import itself, which keeps running while this view is closed. */
  planeImport: PlaneImport
  /** The signed-in user's username, to recognise them among the Plane members. */
  me: string
  onClose: () => void
  /** The first screen's way out. */
  cancelText?: string
  /** Links to imported projects, where the app behind can show them. */
  links?: boolean
}

/**
 * Four steps: connect to Plane, pick projects, choose who each Plane member is in ship, then watch the
 * import (or leave it running in the background). Shown in a dialog and in first-run setup.
 */
export function PlaneImportFlow({
  form, planeImport, me, onClose, cancelText = 'Cancel', links = true,
}: PlaneImportFlowProps) {
  const {
    url, setUrl, token, setToken, preview, setPreview, chosen, toggle, comments, setComments, busy, error,
    peopleStep, setPeopleStep, drafts, setDrafts, setPersonStates, peopleBlocked, connect, start, dismiss,
  } = form
  const { job } = planeImport

  function close() {
    dismiss()
    onClose()
  }

  return (
    <>
      {job ? (
        <JobView
          job={job}
          error={planeImport.pollError}
          onClose={close}
          onAgain={dismiss}
          links={links}
          onCancel={() => void planeImport.cancel()}
        />
      ) : preview && peopleStep ? (
        <>
          <DialogBody>
            <PlanePeopleStep
              people={preview.people}
              drafts={drafts}
              me={me}
              canCreate={preview.canCreateAccounts}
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
                <Button onClick={close}>{cancelText}</Button>
                <Button type="submit" intent="primary" loading={busy} disabled={!url.trim() || !token.trim()}>
                  Connect
                </Button>
              </>
            }
          />
        </form>
      )}
    </>
  )
}

type ProjectStatus = PlaneImportJob['projects'][number]['status']

const isActive = (status: ProjectStatus) => status === 'fetching' || status === 'saving'

const statusIcon = (status: ProjectStatus) =>
  status === 'done' ? 'tick-circle'
    : status === 'failed' ? 'error'
    : status === 'cancelled' ? 'disable'
    : status === 'waiting' ? 'circle' : 'refresh'

function JobView({ job, error, links, onClose, onAgain, onCancel }: {
  job: PlaneImportJob
  error: string | null
  links: boolean
  onClose: () => void
  onAgain: () => void
  onCancel: () => void
}) {
  const running = job.status === 'running'
  const saved = useSaved()
  // Closing a finished import forgets it, along with the passwords.
  const leave = useLeaveGuard(!running && job.accounts.some((a) => !saved.has(accountKey(a))), unsavedPasswords)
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
                {links && project.shipProjectId && (
                  <a
                    href={projectPath(project.shipProjectId, 'work-items')}
                    onClick={(event) => {
                      event.preventDefault()
                      leave.guard(() => {
                        window.location.hash = projectPath(project.shipProjectId!, 'work-items')
                        onClose()
                      })
                    }}
                  >
                    Open
                  </a>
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
        {job.accounts.length > 0 && (
          <CreatedAccounts
            accounts={job.accounts}
            note="The passwords are only shown here, and only for an hour."
          />
        )}
        {job.accountProblems.length > 0 && (
          <Callout intent="warning">{job.accountProblems.join('. ')}. Their work items were left unassigned.</Callout>
        )}
        {!running && job.error && <Callout intent="danger" role="alert">{job.error}</Callout>}
        {error && <Callout intent="warning" role="alert">{error}</Callout>}
        {leave.alert}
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
              <Button onClick={() => leave.guard(onAgain)}>Import more</Button>
              <Button intent="primary" onClick={() => leave.guard(onClose)}>Done</Button>
            </>
          )
        }
      />
    </>
  )
}
