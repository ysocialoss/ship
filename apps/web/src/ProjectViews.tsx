import { Button, Card, Classes, Dialog, DialogBody, DialogFooter, FormGroup, H1, H2, Icon, InputGroup, Tag, TextArea } from '@blueprintjs/core'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { ApiError } from './api'
import { MenuSelect } from './MenuSelect'
import { projectPath } from './routing'
import { ShareDialog } from './ShareDialog'
import { canEdit } from './workspace'
import type { IntakeItem, Invite, Module, Project, ProjectData, ProjectRole, Task } from './workspace'

const roleLabel: Record<ProjectRole, string> = {
  owner: 'Owner',
  editor: 'Can edit',
  commenter: 'Can comment',
  viewer: 'Can view',
}

interface ProjectsDialogProps {
  isOpen: boolean
  onClose: () => void
  currentUsername: string
  projects: Project[]
  invites: Invite[]
  onAnswerInvite: (invite: Invite, accept: boolean) => Promise<void>
  activeProjectId?: string
  /** Loaded data of the active project, for its work item count. */
  activeData: ProjectData | null
  onNewProject: () => void
  onUpdate: (projectId: string, patch: Partial<Project>) => void
  onShareChange: (project: Project) => void
  onDelete: (projectId: string) => void
  onLeave: (projectId: string) => void
}

export function ProjectsDialog({
  isOpen, onClose, currentUsername, projects, invites, onAnswerInvite, activeProjectId, activeData,
  onNewProject, onUpdate, onShareChange, onDelete, onLeave,
}: ProjectsDialogProps) {
  const [query, setQuery] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editName, setEditName] = useState('')
  const [removingId, setRemovingId] = useState<string | null>(null)
  const [sharingId, setSharingId] = useState<string | null>(null)
  const [answering, setAnswering] = useState<{ projectId: string; accept: boolean } | null>(null)
  const [inviteError, setInviteError] = useState<{ projectId: string; message: string } | null>(null)
  const sharing = projects.find((project) => project.id === sharingId)

  const needle = query.trim().toLowerCase()
  const matches = (project: Project) => !needle || project.name.toLowerCase().includes(needle)
  const owned = projects.filter((project) => project.myRole === 'owner' && matches(project))
  const shared = projects.filter((project) => project.myRole !== 'owner' && matches(project))
  const showSearch = projects.length > 5
  const noResults = needle !== '' && owned.length + shared.length === 0

  function close() {
    setQuery('')
    setEditingId(null)
    setRemovingId(null)
    setSharingId(null)
    setInviteError(null)
    onClose()
  }

  function newProject() {
    close()
    onNewProject()
  }

  function startRename(project: Project) {
    setRemovingId(null)
    setEditingId(project.id)
    setEditName(project.name)
  }

  function startRemove(project: Project) {
    setEditingId(null)
    setRemovingId(project.id)
  }

  function commitRename(project: Project) {
    const trimmed = editName.trim()
    if (trimmed && trimmed !== project.name) onUpdate(project.id, { name: trimmed })
    setEditingId(null)
  }

  async function answer(invite: Invite, accept: boolean) {
    setAnswering({ projectId: invite.projectId, accept })
    setInviteError(null)
    try {
      await onAnswerInvite(invite, accept)
    } catch (err) {
      setInviteError({ projectId: invite.projectId, message: err instanceof ApiError ? err.message : 'Something went wrong. Try again.' })
    } finally {
      setAnswering(null)
    }
  }

  function renderRow(project: Project) {
    const active = project.id === activeProjectId
    const isOwner = project.myRole === 'owner'
    const people = project.people.filter((person) => person.status === 'accepted').length
    const count = active ? (activeData?.tasks.length ?? null) : null

    if (editingId === project.id) {
      return (
        <li key={project.id} className="projects-row is-editing">
          <ProjectTile name={editName || project.name} />
          <form className="projects-rename" onSubmit={(event) => { event.preventDefault(); commitRename(project) }}>
            <InputGroup
              autoFocus
              aria-label="Project name"
              value={editName}
              onChange={(event) => setEditName(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') { event.stopPropagation(); setEditingId(null) }
              }}
            />
            <Button variant="minimal" size="small" onClick={() => setEditingId(null)}>Cancel</Button>
            <Button type="submit" intent="primary" size="small" disabled={!editName.trim()}>Save</Button>
          </form>
        </li>
      )
    }

    if (removingId === project.id) {
      const what = count ? `its ${count} ${count === 1 ? 'work item' : 'work items'}` : 'everything in it'
      const consequence = isOwner
        ? `This permanently deletes the project and ${what}${people ? ', for everyone it is shared with' : ''}.`
        : `You'll lose access until @${project.owner} invites you again.`
      return (
        <li
          key={project.id}
          className="projects-row is-removing"
          role="group"
          aria-label={(isOwner ? 'Confirm deleting ' : 'Confirm leaving ') + project.name}
          onKeyDown={(event) => {
            if (event.key === 'Escape') { event.stopPropagation(); setRemovingId(null) }
          }}
        >
          <span className="projects-tile is-danger" aria-hidden="true">
            <Icon icon={isOwner ? 'trash' : 'log-out'} size={14} />
          </span>
          <span className="projects-row-text">
            <span className="projects-row-title">{isOwner ? `Delete “${project.name}”?` : `Leave “${project.name}”?`}</span>
            <span className={'projects-row-meta ' + Classes.TEXT_MUTED}>{consequence}</span>
          </span>
          <div className="projects-row-actions is-visible">
            <Button variant="minimal" size="small" onClick={() => setRemovingId(null)}>Cancel</Button>
            <Button
              intent="danger"
              size="small"
              autoFocus
              onClick={() => { (isOwner ? onDelete : onLeave)(project.id); setRemovingId(null) }}
            >
              {isOwner ? 'Delete' : 'Leave'}
            </Button>
          </div>
        </li>
      )
    }

    const meta = isOwner
      ? (people > 0 ? `Shared with ${people} ${people === 1 ? 'person' : 'people'}` : 'Only you')
      : `From @${project.owner} · ${roleLabel[project.myRole]}`

    return (
      <li key={project.id} className={'projects-row' + (active ? ' is-active' : '')}>
        <a
          className="projects-row-main"
          href={projectPath(project.id, 'work-items')}
          aria-current={active ? 'true' : undefined}
          onClick={close}
        >
          <ProjectTile name={project.name} />
          <span className="projects-row-text">
            <span className="projects-row-name">
              <span className="projects-row-title">{project.name}</span>
              {active && <Tag minimal round className="projects-current">Current</Tag>}
            </span>
            <span className={'projects-row-meta ' + Classes.TEXT_MUTED}>
              <Icon icon={isOwner ? (people > 0 ? 'people' : 'lock') : 'person'} size={12} aria-hidden="true" />
              {meta}
            </span>
          </span>
        </a>
        <div className="projects-row-actions">
          {isOwner && (
            <Button variant="minimal" size="small" icon="share" onClick={() => setSharingId(project.id)}>Share</Button>
          )}
          <MenuSelect
            label={'Options for ' + project.name}
            placement="bottom-end"
            entries={[
              ...(isOwner ? [] : [{ id: 'access', text: 'Who has access', icon: 'people' as const, onSelect: () => setSharingId(project.id) }]),
              ...(canEdit(project) ? [{ id: 'rename', text: 'Rename', icon: 'edit' as const, onSelect: () => startRename(project) }] : []),
              isOwner
                ? { id: 'remove', text: 'Delete project…', icon: 'trash' as const, danger: true, onSelect: () => startRemove(project) }
                : { id: 'remove', text: 'Leave project…', icon: 'log-out' as const, danger: true, onSelect: () => startRemove(project) },
            ]}
          >
            <Button variant="minimal" size="small" icon="more" aria-label={'More options for ' + project.name} />
          </MenuSelect>
        </div>
      </li>
    )
  }

  return (
    <>
      <Dialog isOpen={isOpen && !sharing} onClose={close} title="Projects" usePortal={false} className="projects-dialog">
        <div className="projects-toolbar">
          {showSearch ? (
            <InputGroup
              type="search"
              leftIcon="search"
              aria-label="Find a project"
              placeholder="Find a project"
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
              className="projects-search"
            />
          ) : (
            <span className={Classes.TEXT_MUTED}>
              {projects.length} {projects.length === 1 ? 'project' : 'projects'}
            </span>
          )}
          <Button intent="primary" icon="plus" onClick={newProject}>New project</Button>
        </div>
        <DialogBody className="projects-body">
          {invites.length > 0 && (
            <section className="projects-section" aria-labelledby="projects-invites">
              <h3 id="projects-invites" className="projects-section-title">
                Invitations <span className="projects-count">{invites.length}</span>
              </h3>
              <ul className="projects-list">
                {invites.map((invite) => {
                  const busy = answering?.projectId === invite.projectId
                  return (
                    <li key={invite.projectId} className="projects-row is-invite">
                      <span className="projects-tile is-invite" aria-hidden="true"><Icon icon="envelope" size={14} /></span>
                      <span className="projects-row-text">
                        <span className="projects-row-title">{invite.projectName}</span>
                        <span className={'projects-row-meta ' + Classes.TEXT_MUTED}>
                          @{invite.owner} invited you · {roleLabel[invite.role]}
                        </span>
                        {inviteError?.projectId === invite.projectId && (
                          <span className="share-error" role="alert">{inviteError.message}</span>
                        )}
                      </span>
                      <div className="projects-row-actions is-visible">
                        <Button
                          variant="minimal"
                          size="small"
                          disabled={answering !== null}
                          loading={busy && !answering.accept}
                          onClick={() => void answer(invite, false)}
                        >
                          Decline
                        </Button>
                        <Button
                          intent="primary"
                          size="small"
                          disabled={answering !== null}
                          loading={busy && answering.accept}
                          onClick={() => void answer(invite, true)}
                        >
                          Accept
                        </Button>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </section>
          )}

          {projects.length === 0 ? (
            <div className="projects-empty">
              <span className="projects-empty-icon"><Icon icon="folder-new" size={20} aria-hidden="true" /></span>
              <strong>No projects yet</strong>
              <span className={Classes.TEXT_MUTED}>Projects hold your work items, modules and intake.</span>
              <Button intent="primary" icon="plus" onClick={newProject}>Create your first project</Button>
            </div>
          ) : noResults ? (
            <div className="projects-empty">
              <span className="projects-empty-icon"><Icon icon="search" size={18} aria-hidden="true" /></span>
              <span className={Classes.TEXT_MUTED}>No projects match “{query.trim()}”.</span>
            </div>
          ) : (
            <>
              {owned.length > 0 && (
                <section className="projects-section" aria-labelledby="projects-owned">
                  <h3 id="projects-owned" className="projects-section-title">
                    Your projects <span className="projects-count">{owned.length}</span>
                  </h3>
                  <ul className="projects-list">{owned.map(renderRow)}</ul>
                </section>
              )}
              {shared.length > 0 && (
                <section className="projects-section" aria-labelledby="projects-shared">
                  <h3 id="projects-shared" className="projects-section-title">
                    Shared with you <span className="projects-count">{shared.length}</span>
                  </h3>
                  <ul className="projects-list">{shared.map(renderRow)}</ul>
                </section>
              )}
            </>
          )}
        </DialogBody>
      </Dialog>
      {sharing && (
        <ShareDialog
          project={sharing}
          currentUsername={currentUsername}
          onClose={() => setSharingId(null)}
          onChange={onShareChange}
          onUpdate={(patch) => onUpdate(sharing.id, patch)}
        />
      )}
    </>
  )
}

function ProjectTile({ name }: { name: string }) {
  const initial = name.trim().charAt(0).toUpperCase() || '?'
  return <span className="projects-tile" aria-hidden="true">{initial}</span>
}

export function CreateProjectDialog({ isOpen, onClose, onCreate }: {
  isOpen: boolean
  onClose: () => void
  onCreate: (name: string) => void
}) {
  const [name, setName] = useState('')

  function close() {
    setName('')
    onClose()
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) return
    onCreate(trimmed)
    close()
  }

  return (
    <Dialog isOpen={isOpen} onClose={close} title="Create project" icon="folder-new" usePortal={false} className="create-project-dialog">
      <form onSubmit={submit}>
        <DialogBody>
          <p className={Classes.TEXT_MUTED}>Projects hold your work items, modules and intake. You can rename or share it later.</p>
          <FormGroup label="Name" labelFor="create-project-name">
            <InputGroup
              id="create-project-name"
              autoFocus
              autoComplete="off"
              placeholder="e.g. Website relaunch"
              value={name}
              onChange={(event) => setName(event.currentTarget.value)}
            />
          </FormGroup>
        </DialogBody>
        <DialogFooter actions={<>
          <Button onClick={close}>Cancel</Button>
          <Button type="submit" intent="primary" disabled={!name.trim()}>Create project</Button>
        </>} />
      </form>
    </Dialog>
  )
}

interface ProjectViewProps {
  data: ProjectData
  onChange: (data: ProjectData) => void
}

export function ModulesView({ data, onChange }: ProjectViewProps) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) return
    const module: Module = { id: crypto.randomUUID(), name: trimmed, description: description.trim() }
    onChange({ ...data, modules: [...data.modules, module] })
    setName('')
    setDescription('')
  }

  function removeModule(moduleId: string) {
    // Work items keep existing; they just lose their module.
    const tasks: Task[] = data.tasks.map((task) => (task.moduleId === moduleId ? { ...task, moduleId: '' } : task))
    onChange({ ...data, tasks, modules: data.modules.filter((module) => module.id !== moduleId) })
  }

  return (
    <main className="workspace-view">
      <H1 id="modules">Modules</H1>
      <form className="project-form" onSubmit={submit}>
        <FormGroup label="Name" labelFor="module-name">
          <InputGroup id="module-name" placeholder="Module name" value={name} onChange={(event) => setName(event.currentTarget.value)} />
        </FormGroup>
        <FormGroup label="Description" labelFor="module-description">
          <TextArea id="module-description" fill rows={2} value={description} onChange={(event) => setDescription(event.currentTarget.value)} />
        </FormGroup>
        <Button type="submit" intent="primary" disabled={!name.trim()}>Add module</Button>
      </form>
      {data.modules.length === 0 && <p>No modules yet.</p>}
      <ul className="project-list">
        {data.modules.map((module) => {
          const count = data.tasks.filter((task) => task.moduleId === module.id).length
          return (
            <li key={module.id}>
              <Card className="project-card">
                <div className="project-card-header">
                  <H2>{module.name}</H2>
                  <Button variant="minimal" icon="trash" aria-label={'Remove module ' + module.name} onClick={() => removeModule(module.id)} />
                </div>
                {module.description && <p>{module.description}</p>}
                <Tag minimal>{count} {count === 1 ? 'work item' : 'work items'}</Tag>
              </Card>
            </li>
          )
        })}
      </ul>
    </main>
  )
}

export function IntakeView({ data, onChange }: ProjectViewProps) {
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = title.trim()
    if (!trimmed) return
    const item: IntakeItem = {
      id: crypto.randomUUID(),
      title: trimmed,
      description: description.trim(),
      createdAt: new Date().toISOString(),
    }
    onChange({ ...data, intake: [item, ...data.intake] })
    setTitle('')
    setDescription('')
  }

  function accept(item: IntakeItem) {
    const firstColumn = data.columns[0]
    if (!firstColumn) return
    const task: Task = {
      id: crypto.randomUUID(),
      columnId: firstColumn.id,
      title: item.title,
      description: item.description,
      labels: '',
      assigneeIds: [],
      dueDate: '',
      urgency: 'low',
      moduleId: '',
      checklist: [],
    }
    onChange({ ...data, tasks: [...data.tasks, task], intake: data.intake.filter((entry) => entry.id !== item.id) })
  }

  function decline(itemId: string) {
    onChange({ ...data, intake: data.intake.filter((entry) => entry.id !== itemId) })
  }

  return (
    <main className="workspace-view">
      <H1 id="intake">Intake</H1>
      <form className="project-form" onSubmit={submit}>
        <FormGroup label="Title" labelFor="intake-title">
          <InputGroup id="intake-title" placeholder="What needs doing?" value={title} onChange={(event) => setTitle(event.currentTarget.value)} />
        </FormGroup>
        <FormGroup label="Details" labelFor="intake-description">
          <TextArea id="intake-description" fill rows={2} value={description} onChange={(event) => setDescription(event.currentTarget.value)} />
        </FormGroup>
        <Button type="submit" intent="primary" disabled={!title.trim()}>Add to intake</Button>
      </form>
      {data.intake.length === 0 && <p>No intake items yet.</p>}
      <ul className="project-list">
        {data.intake.map((item) => (
          <li key={item.id}>
            <Card className="project-card">
              <H2>{item.title}</H2>
              {item.description && <p>{item.description}</p>}
              <div className="composer-actions">
                <Button intent="primary" disabled={!data.columns[0]} onClick={() => accept(item)}>Accept to {data.columns[0]?.title ?? 'board'}</Button>
                <Button variant="minimal" onClick={() => decline(item.id)}>Decline</Button>
              </div>
            </Card>
          </li>
        ))}
      </ul>
    </main>
  )
}
