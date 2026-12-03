import { Button, Classes, Dialog, DialogBody, DialogFooter, FormGroup, H1, Icon, InputGroup, MenuItem, TextArea } from '@blueprintjs/core'
import { Select } from '@blueprintjs/select'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { colorClass, iconFor } from './boardColumns'
import type { BoardColumn } from './boardColumns'
import { TaskDialog } from './Board'
import { MenuSelect } from './MenuSelect'
import { progressPercent } from './progress'
import { urgencyInfo } from './urgency'
import type { Assignable, Module, ProjectData, Task } from './workspace'

const countLabel = (count: number) => `${count} ${count === 1 ? 'work item' : 'work items'}`
const taskTitle = (task: Task) => task.title.trim() || 'Untitled card'

interface ModulesViewProps {
  data: ProjectData
  people: Assignable[]
  editable: boolean
  onChange: (data: ProjectData) => void
}

export function ModulesView({ data, people, editable, onChange }: ModulesViewProps) {
  const { columns, modules, tasks } = data
  const [query, setQuery] = useState('')
  /** The module whose work items are showing. */
  const [openId, setOpenId] = useState<string | null>(null)
  /** The module in the form dialog: an existing one, 'new', or null when closed. */
  const [editing, setEditing] = useState<Module | 'new' | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const opened = modules.find((module) => module.id === openId)
  const deleting = modules.find((module) => module.id === deletingId)
  const deletingCount = tasks.filter((task) => deletingId !== null && task.moduleIds.includes(deletingId)).length
  const showSearch = modules.length > 5
  const needle = showSearch ? query.trim().toLowerCase() : ''
  const visible = modules.filter((module) =>
    !needle || module.name.toLowerCase().includes(needle) || module.description.toLowerCase().includes(needle))

  function saveModule(fields: Pick<Module, 'name' | 'description'>) {
    if (editing === 'new') {
      const module: Module = { id: crypto.randomUUID(), ...fields }
      onChange({ ...data, modules: [...modules, module] })
      setOpenId(module.id)
      setQuery('')
    } else if (editing) {
      onChange({ ...data, modules: modules.map((module) => (module.id === editing.id ? { ...module, ...fields } : module)) })
    }
    setEditing(null)
  }

  function removeModule(moduleId: string) {
    // Work items keep existing; they just leave this module.
    onChange({
      ...data,
      tasks: tasks.map((task) => (task.moduleIds.includes(moduleId) ? { ...task, moduleIds: task.moduleIds.filter((id) => id !== moduleId) } : task)),
      modules: modules.filter((module) => module.id !== moduleId),
    })
    setDeletingId(null)
  }

  function updateTask(id: string, changes: Partial<Omit<Task, 'id'>>) {
    onChange({ ...data, tasks: tasks.map((task) => (task.id === id ? { ...task, ...changes } : task)) })
  }

  /** Puts a work item at the end of a column, like the board does. */
  function moveTask(id: string, columnId: string) {
    const task = tasks.find((entry) => entry.id === id)
    if (!task || task.columnId === columnId) return
    onChange({ ...data, tasks: [...tasks.filter((entry) => entry.id !== id), { ...task, columnId }] })
  }

  function addToModule(id: string, moduleId: string) {
    const task = tasks.find((entry) => entry.id === id)
    if (task && !task.moduleIds.includes(moduleId)) updateTask(id, { moduleIds: [...task.moduleIds, moduleId] })
  }

  function removeFromModule(id: string, moduleId: string) {
    const task = tasks.find((entry) => entry.id === id)
    if (task) updateTask(id, { moduleIds: task.moduleIds.filter((entry) => entry !== moduleId) })
  }

  function addTask(moduleId: string, title: string) {
    const column = columns[0]
    if (!column) return
    const task: Task = {
      id: crypto.randomUUID(), columnId: column.id, title, moduleIds: [moduleId],
      description: '', labels: '', assigneeIds: [], dueDate: '', urgency: 'low', checklist: [],
    }
    onChange({ ...data, tasks: [...tasks, task] })
  }

  return (
    <main className="workspace-view modules-view">
      <header className="modules-header">
        <H1 id="modules">Modules</H1>
        {modules.length > 0 && editable && (
          <Button intent="primary" icon="plus" onClick={() => setEditing('new')}>New module</Button>
        )}
      </header>

      {showSearch && (
        <InputGroup
          type="search"
          leftIcon="search"
          className="modules-search"
          aria-label="Find a module"
          placeholder="Find a module"
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
        />
      )}

      {modules.length === 0 ? (
        <div className="projects-empty modules-empty">
          <span className="projects-empty-icon"><Icon icon="cube" size={20} aria-hidden="true" /></span>
          <strong>No modules yet</strong>
          <span className={Classes.TEXT_MUTED}>Use modules to group related work items, like a feature or a release.</span>
          {editable && <Button intent="primary" icon="plus" onClick={() => setEditing('new')}>Create a module</Button>}
        </div>
      ) : visible.length === 0 ? (
        <div className="projects-empty">
          <span className={Classes.TEXT_MUTED}>No modules match “{query.trim()}”.</span>
        </div>
      ) : (
        <ul className="modules-grid">
          {visible.map((module) => (
            <ModuleCard
              key={module.id}
              module={module}
              tasks={tasks.filter((task) => task.moduleIds.includes(module.id))}
              columns={columns}
              editable={editable}
              onOpen={() => setOpenId(module.id)}
              onEdit={() => setEditing(module)}
              onDelete={() => setDeletingId(module.id)}
            />
          ))}
        </ul>
      )}

      {editing && (
        <ModuleDialog
          key={editing === 'new' ? 'new' : editing.id}
          module={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)}
          onSave={saveModule}
        />
      )}
      {deleting && (
        <Dialog isOpen usePortal={false} icon="trash" title="Delete module?" onClose={() => setDeletingId(null)}>
          <DialogBody>
            <p>
              <strong>{deleting.name}</strong> will be deleted. This can't be undone.
              {deletingCount > 0 && ` Its ${countLabel(deletingCount)} will stay on the board.`}
            </p>
          </DialogBody>
          <DialogFooter actions={<>
            <Button onClick={() => setDeletingId(null)}>Cancel</Button>
            <Button intent="danger" onClick={() => removeModule(deleting.id)}>Delete module</Button>
          </>} />
        </Dialog>
      )}
      <Dialog
        isOpen={opened !== undefined}
        onClose={() => setOpenId(null)}
        className="module-details-dialog"
        icon="cube"
        title={opened?.name}
        usePortal={false}
      >
        {opened && (
          <ModuleDetails
            key={opened.id}
            module={opened}
            modules={modules}
            tasks={tasks}
            columns={columns}
            people={people}
            editable={editable}
            onOpenTask={setSelectedId}
            onMoveTask={moveTask}
            onIncludeTask={(id) => addToModule(id, opened.id)}
            onRemoveTask={(id) => removeFromModule(id, opened.id)}
            onAddTask={(title) => addTask(opened.id, title)}
          />
        )}
      </Dialog>
      <TaskDialog
        task={tasks.find((task) => task.id === selectedId)}
        columns={columns}
        modules={modules}
        people={people}
        onClose={() => setSelectedId(null)}
        onChange={updateTask}
        onMove={moveTask}
      />
    </main>
  )
}

function ModuleCard({ module, tasks, columns, editable, onOpen, onEdit, onDelete }: {
  module: Module
  /** The work items in this module. */
  tasks: Task[]
  columns: BoardColumn[]
  editable: boolean
  onOpen: () => void
  onEdit: () => void
  onDelete: () => void
}) {
  const done = tasks.filter((task) => task.columnId === columns.at(-1)?.id).length
  return (
    <li className="module-card">
      <div className="module-card-header">
        <button type="button" className="module-card-title" aria-haspopup="dialog" onClick={onOpen}>{module.name}</button>
        {editable && (
          <div className="module-card-menu">
            <MenuSelect
              label={'Options for ' + module.name}
              placement="bottom-end"
              entries={[
                { id: 'edit', text: 'Edit module', icon: 'edit', onSelect: onEdit },
                { id: 'delete', text: 'Delete module…', icon: 'trash', danger: true, onSelect: onDelete },
              ]}
            >
              <Button variant="minimal" size="small" icon="more" aria-label={'Options for ' + module.name} />
            </MenuSelect>
          </div>
        )}
      </div>
      {module.description && <p className={'module-excerpt ' + Classes.TEXT_MUTED}>{module.description}</p>}
      <div className="module-card-footer">
        <ProgressCircle percent={progressPercent(tasks, columns)} empty={tasks.length === 0} />
        <span className={'module-count ' + Classes.TEXT_MUTED}>
          {tasks.length === 0 ? 'No work items' : `${done} of ${tasks.length} done`}
        </span>
      </div>
    </li>
  )
}

/** Contents of the module dialog: its work items, and ways to add more. */
function ModuleDetails({
  module, modules, tasks, columns, people, editable,
  onOpenTask, onMoveTask, onIncludeTask, onRemoveTask, onAddTask,
}: {
  module: Module
  modules: Module[]
  /** Every work item in the project; the dialog picks out its own and offers the rest. */
  tasks: Task[]
  columns: BoardColumn[]
  people: Assignable[]
  editable: boolean
  onOpenTask: (id: string) => void
  onMoveTask: (id: string, columnId: string) => void
  /** Adds an existing work item to this module; it stays in its other modules. */
  onIncludeTask: (id: string) => void
  onRemoveTask: (id: string) => void
  onAddTask: (title: string) => void
}) {
  const [title, setTitle] = useState('')
  // Listed in board order, so the rows line up with the status counts.
  const groups = columns
    .map((column) => ({ column, items: tasks.filter((task) => task.moduleIds.includes(module.id) && task.columnId === column.id) }))
    .filter(({ items }) => items.length > 0)
  const count = groups.reduce((sum, { items }) => sum + items.length, 0)
  const others = tasks
    .filter((task) => !task.moduleIds.includes(module.id))
    // Work items without a module come first: they are the likelier pick.
    .sort((a, b) => Number(a.moduleIds.length > 0) - Number(b.moduleIds.length > 0))

  /** Names of the modules a work item is in, apart from the one given. */
  const moduleNames = (task: Task, except?: string) =>
    modules.filter(({ id }) => id !== except && task.moduleIds.includes(id)).map(({ name }) => name)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!title.trim()) return
    onAddTask(title.trim())
    setTitle('')
  }

  return (
    <DialogBody className="module-panel">
      {module.description && <p className="module-description">{module.description}</p>}
      {groups.length > 0 && (
        <ul className="module-legend" aria-label="Work items by status">
          {groups.map(({ column, items }) => (
            <li key={column.id}>
              <span className={'module-dot ' + colorClass(column.color)} aria-hidden="true" />
              {column.title} <span className={Classes.TEXT_MUTED}>{items.length}</span>
            </li>
          ))}
        </ul>
      )}
      {count > 0 ? (
        <ul className="module-items">
          {groups.flatMap(({ column, items }) => items.map((task) => (
            <ModuleItem
              key={task.id}
              task={task}
              column={column}
              columns={columns}
              people={people}
              editable={editable}
              onOpen={() => onOpenTask(task.id)}
              onMove={(columnId) => onMoveTask(task.id, columnId)}
              otherModules={moduleNames(task, module.id)}
              onRemove={() => onRemoveTask(task.id)}
            />
          )))}
        </ul>
      ) : (
        <p className={'module-none ' + Classes.TEXT_MUTED}>No work items in this module yet.</p>
      )}
      {editable && (
        <div className="module-add">
          <form className="module-add-form" onSubmit={submit}>
            <Icon icon="plus" size={14} aria-hidden="true" />
            <input
              className="task-inline-input"
              aria-label={'New work item in ' + module.name}
              placeholder="New work item"
              maxLength={200}
              disabled={columns.length === 0}
              value={title}
              onChange={(event) => setTitle(event.currentTarget.value)}
            />
            {title.trim() && <Button type="submit" size="small" intent="primary">Add</Button>}
          </form>
          {others.length > 0 && (
            <Select<Task>
              items={others}
              resetOnSelect
              resetOnQuery
              inputProps={{ placeholder: 'Find a work item', 'aria-label': 'Find a work item' }}
              popoverProps={{ placement: 'bottom-end' }}
              popoverContentProps={{ className: 'module-picker' }}
              itemPredicate={(search, task) => taskTitle(task).toLowerCase().includes(search.trim().toLowerCase())}
              itemRenderer={(task, { handleClick, handleFocus, modifiers, ref }) => (
                <MenuItem
                  key={task.id}
                  ref={ref}
                  active={modifiers.active}
                  roleStructure="listoption"
                  text={taskTitle(task)}
                  title={moduleNames(task).length > 0 ? 'In ' + moduleNames(task).join(', ') : undefined}
                  onClick={handleClick}
                  onFocus={handleFocus}
                />
              )}
              noResults={<MenuItem disabled text="No matching work items" roleStructure="listoption" />}
              onItemSelect={(task) => onIncludeTask(task.id)}
            >
              <Button variant="minimal" size="small" icon="search" aria-label={'Add existing work item to ' + module.name}>Add existing</Button>
            </Select>
          )}
        </div>
      )}
    </DialogBody>
  )
}

/** A ring that fills clockwise, with the percentage inside. */
function ProgressCircle({ percent, empty }: { percent: number; empty: boolean }) {
  return (
    <span
      className={'module-progress' + (percent === 100 ? ' is-done' : '')}
      role="img"
      aria-label={empty ? 'No progress yet' : percent + '% complete'}
    >
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <circle className="module-progress-track" cx="20" cy="20" r="17" />
        {percent > 0 && (
          <circle
            className="module-progress-fill"
            cx="20"
            cy="20"
            r="17"
            pathLength={100}
            strokeDasharray={`${percent} 100`}
            transform="rotate(-90 20 20)"
          />
        )}
      </svg>
      <span aria-hidden="true">{empty ? '–' : percent + '%'}</span>
    </span>
  )
}

function ModuleItem({ task, column, columns, people, otherModules, editable, onOpen, onMove, onRemove }: {
  task: Task
  column: BoardColumn
  columns: BoardColumn[]
  people: Assignable[]
  /** Names of the other modules this work item is in. */
  otherModules: string[]
  editable: boolean
  onOpen: () => void
  onMove: (columnId: string) => void
  onRemove: () => void
}) {
  const title = taskTitle(task)
  const urgency = urgencyInfo(task.urgency)
  const assignees = people.filter(({ id }) => task.assigneeIds.includes(id)).map(({ username }) => '@' + username)
  const ticked = task.checklist.filter((item) => item.done).length
  const statusIcon = <Icon icon={iconFor(column)} className={'lane-icon ' + colorClass(column.color)} size={14} />

  return (
    <li className="module-item">
      {editable ? (
        <MenuSelect
          label="Status"
          entries={columns.map((entry) => ({
            id: entry.id,
            text: entry.title,
            icon: <Icon icon={iconFor(entry)} className={'lane-icon ' + colorClass(entry.color)} />,
            selected: entry.id === task.columnId,
            onSelect: () => onMove(entry.id),
          }))}
        >
          <Button variant="minimal" size="small" icon={statusIcon} aria-label={`Status of ${title}: ${column.title}`} />
        </MenuSelect>
      ) : (
        <span className="module-item-status" title={column.title}>{statusIcon}</span>
      )}
      <button type="button" className="module-item-title" onClick={onOpen}>{title}</button>
      <span className={'module-item-meta ' + Classes.TEXT_MUTED}>
        {otherModules.length > 0 && (
          <span className="module-item-others" role="img" title={'Also in ' + otherModules.join(', ')} aria-label={'Also in ' + otherModules.join(', ')}>
            <Icon icon="cube" size={12} aria-hidden="true" /> +{otherModules.length}
          </span>
        )}
        {task.checklist.length > 0 && (
          <span
            className="module-item-others"
            role="img"
            title="Checklist"
            aria-label={ticked + ' of ' + task.checklist.length + ' checklist items complete'}
          >
            <Icon icon="tick" size={12} aria-hidden="true" /> {ticked}/{task.checklist.length}
          </span>
        )}
        {assignees.length > 0 && (
          <span className="module-item-people" title={assignees.join(', ')}>
            {assignees[0]}{assignees.length > 1 && ` +${assignees.length - 1}`}
          </span>
        )}
        {task.dueDate && <span className="module-item-due">Due {task.dueDate}</span>}
        <Icon icon={urgency.icon} title={urgency.label + ' urgency'} className={'lane-icon ' + colorClass(urgency.color)} size={14} />
      </span>
      {editable && (
        <Button
          className="module-item-remove"
          variant="minimal"
          size="small"
          icon="cross"
          title="Remove from module"
          aria-label={`Remove ${title} from module`}
          onClick={onRemove}
        />
      )}
    </li>
  )
}

function ModuleDialog({ module, onClose, onSave }: {
  /** The module to edit, or undefined to create one. */
  module?: Module
  onClose: () => void
  onSave: (fields: Pick<Module, 'name' | 'description'>) => void
}) {
  const [name, setName] = useState(module?.name ?? '')
  const [description, setDescription] = useState(module?.description ?? '')

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!name.trim()) return
    onSave({ name: name.trim(), description: description.trim() })
  }

  return (
    <Dialog isOpen onClose={onClose} title={module ? 'Edit module' : 'New module'} icon="cube" usePortal={false} className="create-project-dialog module-dialog">
      <form onSubmit={submit}>
        <DialogBody>
          <FormGroup label="Name" labelFor="module-name">
            <InputGroup id="module-name" autoFocus autoComplete="off" maxLength={200} value={name} onChange={(event) => setName(event.currentTarget.value)} />
          </FormGroup>
          <FormGroup label="Description" labelInfo="(optional)" labelFor="module-description">
            <TextArea id="module-description" fill rows={3} value={description} onChange={(event) => setDescription(event.currentTarget.value)} />
          </FormGroup>
        </DialogBody>
        <DialogFooter actions={<>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" intent="primary" disabled={!name.trim()}>{module ? 'Save' : 'Create module'}</Button>
        </>} />
      </form>
    </Dialog>
  )
}
