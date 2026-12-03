import { Button, Classes, Dialog, DialogBody, DialogFooter, H1, Icon, InputGroup, TextArea } from '@blueprintjs/core'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { AssigneeSelect } from './AssigneeSelect'
import { Property } from './Board'
import { colorClass, iconFor } from './boardColumns'
import { Dropdown } from './Dropdown'
import { ModuleSelect } from './ModuleSelect'
import { urgencies } from './urgency'
import type { Assignable, IntakeItem, ProjectData, Task } from './workspace'

/** Where an accepted request goes on the board. */
type Placement = Pick<Task, 'columnId' | 'urgency' | 'assigneeIds' | 'moduleIds'>

function addedLabel(createdAt: string) {
  const date = new Date(createdAt)
  if (Number.isNaN(date.getTime())) return ''
  const midnight = (day: Date) => new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime()
  const days = Math.round((midnight(new Date()) - midnight(date)) / 86_400_000)
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days < 7) return days + ' days ago'
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}

interface IntakeViewProps {
  data: ProjectData
  people: Assignable[]
  editable: boolean
  onChange: (data: ProjectData) => void
}

export function IntakeView({ data, people, editable, onChange }: IntakeViewProps) {
  const { columns, intake, tasks } = data
  const [title, setTitle] = useState('')
  const [query, setQuery] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)
  const [decliningId, setDecliningId] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState('')

  const opened = intake.find((item) => item.id === openId)
  const declining = intake.find((item) => item.id === decliningId)
  const firstColumn = columns[0]
  const showSearch = intake.length > 5
  const needle = showSearch ? query.trim().toLowerCase() : ''
  const visible = intake
    .filter((item) => !needle || item.title.toLowerCase().includes(needle) || item.description.toLowerCase().includes(needle))
    // Newest first, whatever order they were loaded in.
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = title.trim()
    if (!trimmed) return
    const item: IntakeItem = { id: crypto.randomUUID(), title: trimmed, description: '', createdAt: new Date().toISOString() }
    onChange({ ...data, intake: [item, ...intake] })
    setTitle('')
    setQuery('')
    setAnnouncement(trimmed + ' added to intake')
  }

  function update(id: string, changes: Partial<Pick<IntakeItem, 'title' | 'description'>>) {
    onChange({ ...data, intake: intake.map((item) => (item.id === id ? { ...item, ...changes } : item)) })
  }

  function accept(item: IntakeItem, placement: Placement) {
    const task: Task = {
      id: crypto.randomUUID(),
      title: item.title,
      description: item.description,
      labels: '',
      dueDate: '',
      checklist: [],
      ...placement,
    }
    onChange({ ...data, tasks: [...tasks, task], intake: intake.filter((entry) => entry.id !== item.id) })
    setOpenId(null)
    setAnnouncement(`${item.title} accepted to ${columns.find(({ id }) => id === placement.columnId)?.title ?? 'the board'}`)
  }

  function decline(item: IntakeItem) {
    onChange({ ...data, intake: intake.filter((entry) => entry.id !== item.id) })
    setDecliningId(null)
    setOpenId(null)
    setAnnouncement(item.title + ' declined')
  }

  return (
    <main className="workspace-view intake-view">
      <header className="intake-header">
        <H1 id="intake">Intake</H1>
        <p className={Classes.TEXT_MUTED}>Review new requests before they go on the board.</p>
      </header>

      {editable && (
        <form className="intake-add" onSubmit={add}>
          <Icon icon="plus" size={16} aria-hidden="true" />
          <input
            className="task-inline-input"
            aria-label="New request"
            placeholder="Add a request"
            maxLength={200}
            autoComplete="off"
            value={title}
            onChange={(event) => setTitle(event.currentTarget.value)}
          />
          <Button type="submit" intent="primary" size="small" disabled={!title.trim()}>Add</Button>
        </form>
      )}

      {intake.length > 0 && (
        <div className="intake-toolbar">
          <h2 className="intake-heading">
            To review <span className={Classes.TEXT_MUTED}>{intake.length}</span>
          </h2>
          {showSearch && (
            <InputGroup
              type="search"
              leftIcon="search"
              aria-label="Find a request"
              placeholder="Find a request"
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
            />
          )}
        </div>
      )}

      {intake.length === 0 ? (
        <div className="projects-empty intake-empty">
          <span className="projects-empty-icon"><Icon icon="inbox" size={20} aria-hidden="true" /></span>
          <strong>Nothing to review</strong>
          <span className={Classes.TEXT_MUTED}>New requests wait here until someone accepts or declines them.</span>
        </div>
      ) : visible.length === 0 ? (
        <div className="projects-empty">
          <span className={Classes.TEXT_MUTED}>No requests match “{query.trim()}”.</span>
        </div>
      ) : (
        <ul className="intake-list">
          {visible.map((item) => (
            <li key={item.id} className="intake-item">
              <div className="intake-text">
                <button type="button" className="intake-title" aria-haspopup="dialog" onClick={() => setOpenId(item.id)}>{item.title}</button>
                {item.description && <p className={'intake-excerpt ' + Classes.TEXT_MUTED}>{item.description}</p>}
                <span className={'intake-date ' + Classes.TEXT_MUTED}>{addedLabel(item.createdAt)}</span>
              </div>
              {editable && (
                <div className="intake-actions">
                  <Button variant="minimal" size="small" aria-label={'Decline ' + item.title} onClick={() => setDecliningId(item.id)}>Decline</Button>
                  <Button
                    variant="outlined"
                    size="small"
                    icon="tick"
                    disabled={!firstColumn}
                    title={firstColumn && 'Accept to ' + firstColumn.title}
                    aria-label={`Accept ${item.title} to ${firstColumn?.title ?? 'the board'}`}
                    onClick={() => firstColumn && accept(item, { columnId: firstColumn.id, urgency: 'low', assigneeIds: [], moduleIds: [] })}
                  >
                    Accept
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <Dialog
        isOpen={opened !== undefined}
        onClose={() => setOpenId(null)}
        className="task-dialog"
        aria-label="Request details"
        title={opened && (
          <span className="task-dialog-crumb"><Icon icon="inbox" className={'lane-icon ' + colorClass('gray')} size={14} /> Intake · {addedLabel(opened.createdAt)}</span>
        )}
        usePortal={false}
      >
        {opened && (
          <IntakeDetails
            key={opened.id}
            item={opened}
            data={data}
            people={people}
            editable={editable}
            onChange={(changes) => update(opened.id, changes)}
            onAccept={(placement) => accept(opened, placement)}
            onDecline={() => setDecliningId(opened.id)}
          />
        )}
      </Dialog>
      {declining && (
        <Dialog isOpen usePortal={false} icon="trash" title="Decline request?" onClose={() => setDecliningId(null)}>
          <DialogBody>
            <p><strong>{declining.title}</strong> will be deleted. This can't be undone.</p>
          </DialogBody>
          <DialogFooter actions={<>
            <Button onClick={() => setDecliningId(null)}>Cancel</Button>
            <Button intent="danger" onClick={() => decline(declining)}>Decline request</Button>
          </>} />
        </Dialog>
      )}
      <div className="board-announcement" role="status">{announcement}</div>
    </main>
  )
}

/** Contents of the review dialog: the request itself, then where it should go on the board. */
function IntakeDetails({ item, data, people, editable, onChange, onAccept, onDecline }: {
  item: IntakeItem
  data: ProjectData
  people: Assignable[]
  editable: boolean
  onChange: (changes: Partial<Pick<IntakeItem, 'title' | 'description'>>) => void
  onAccept: (placement: Placement) => void
  onDecline: () => void
}) {
  const { columns, modules } = data
  // Kept apart from the saved title, which can't be empty.
  const [title, setTitle] = useState(item.title)
  const [placement, setPlacement] = useState<Placement>({
    columnId: columns[0]?.id ?? '', urgency: 'low', assigneeIds: [], moduleIds: [],
  })
  const set = (changes: Partial<Placement>) => setPlacement((current) => ({ ...current, ...changes }))

  return (
    <>
      <DialogBody className="task-details">
        <textarea
          className="task-title-input"
          aria-label="Title"
          placeholder="Title"
          rows={1}
          maxLength={200}
          readOnly={!editable}
          value={title}
          onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault() }}
          onChange={(event) => {
            const next = event.currentTarget.value.replace(/\n/g, ' ')
            setTitle(next)
            if (next.trim()) onChange({ title: next.trim() })
          }}
        />
        <TextArea
          className="task-description-input"
          aria-label="Description"
          placeholder={editable ? 'Add a description…' : 'No description'}
          autoResize
          fill
          maxLength={20_000}
          readOnly={!editable}
          value={item.description}
          onChange={(event) => onChange({ description: event.currentTarget.value })}
        />
        {editable && columns.length > 0 && (
          <section className="task-section" aria-labelledby="intake-accept-heading">
            <h3 id="intake-accept-heading" className="task-section-heading">When accepted</h3>
            <Property icon="layout-skew-grid" label="Status" htmlFor="intake-column">
              <Dropdown
                id="intake-column"
                minimal
                value={placement.columnId}
                options={columns.map((column) => ({
                  value: column.id,
                  label: column.title,
                  icon: <Icon icon={iconFor(column)} className={'lane-icon ' + colorClass(column.color)} />,
                }))}
                onChange={(columnId) => set({ columnId })}
              />
            </Property>
            <Property icon="flag" label="Urgency" htmlFor="intake-urgency">
              <Dropdown
                id="intake-urgency"
                minimal
                value={placement.urgency}
                options={urgencies.map(({ value, label, icon, color }) => ({
                  value,
                  label,
                  icon: <Icon icon={icon} className={'lane-icon ' + colorClass(color)} />,
                }))}
                onChange={(urgency) => set({ urgency })}
              />
            </Property>
            <Property icon="person" label="Assignees" htmlFor="intake-assignees">
              <AssigneeSelect id="intake-assignees" value={placement.assigneeIds} people={people} onChange={(assigneeIds) => set({ assigneeIds })} />
            </Property>
            <Property icon="cube" label="Modules" htmlFor="intake-modules">
              <ModuleSelect id="intake-modules" value={placement.moduleIds} modules={modules} onChange={(moduleIds) => set({ moduleIds })} />
            </Property>
          </section>
        )}
      </DialogBody>
      {editable && (
        <DialogFooter actions={<>
          <Button variant="minimal" onClick={onDecline}>Decline</Button>
          <Button
            intent="primary"
            icon="tick"
            disabled={!title.trim() || !columns.some(({ id }) => id === placement.columnId)}
            onClick={() => onAccept(placement)}
          >
            Accept
          </Button>
        </>} />
      )}
    </>
  )
}
