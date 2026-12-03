import {
  Button, Card, Checkbox, Dialog, DialogBody, DialogFooter, FormGroup, H1, H2, Icon, ProgressBar,
  InputGroup, Tag, TextArea,
} from '@blueprintjs/core'
import { AssigneeSelect } from './AssigneeSelect'
import { Dropdown } from './Dropdown'
import { ModuleSelect } from './ModuleSelect'
import { MenuSelect } from './MenuSelect'
import type { MenuEntry } from './MenuSelect'
import {
  DndContext, DragOverlay, MouseSensor, TouchSensor, pointerWithin,
  useDraggable, useDroppable, useSensor, useSensors,
} from '@dnd-kit/core'
import type { CollisionDetection, DragEndEvent, DragMoveEvent } from '@dnd-kit/core'
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { FormEvent, MouseEvent as ReactMouseEvent, ReactNode } from 'react'
import { colorClass, columnColors, columnIconChoices, iconFor } from './boardColumns'
import type { BoardColumn } from './boardColumns'
import type { IconName } from '@blueprintjs/core'
import type { Assignable, Module, Task } from './workspace'
import { urgencies } from './urgency'
import { BulkActions } from './BulkActions'
import { CardBadges } from './CardBadges'
import type { CardEditing } from './CardBadges'

/**
 * Presses inside [data-no-drag] (like a card's ⋯ menu) don't start a drag. Filtering here instead
 * of stopping the event lets it still reach the document, where open menus listen for outside clicks.
 */
const startsDrag = (event: Event) => !(event.target instanceof Element && event.target.closest('[data-no-drag]'))

class BoardMouseSensor extends MouseSensor {
  static activators = [{
    eventName: 'onMouseDown' as const,
    handler: ({ nativeEvent }: { nativeEvent: MouseEvent }) => nativeEvent.button === 0 && startsDrag(nativeEvent),
  }]
}

class BoardTouchSensor extends TouchSensor {
  static activators = [{
    eventName: 'onTouchStart' as const,
    handler: ({ nativeEvent }: { nativeEvent: TouchEvent }) => nativeEvent.touches.length === 1 && startsDrag(nativeEvent),
  }]
}

const DateInput = lazy(async () => {
  const { DateInput } = await import('@blueprintjs/datetime')
  return { default: DateInput }
})

interface DropTarget {
  column: string
  cardId?: string
  after: boolean
}

export function Board({ columns, tasks, modules, people, editable, onChange }: {
  columns: BoardColumn[]
  tasks: Task[]
  modules: Module[]
  /** Who work items can be assigned to. */
  people: Assignable[]
  /** Whether the current user may change the board's columns. */
  editable: boolean
  onChange: (changes: { columns?: BoardColumn[]; tasks?: Task[] }) => void
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [deletingCardId, setDeletingCardId] = useState<string | null>(null)
  const [draggedId, setDraggedId] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null)
  const [announcement, setAnnouncement] = useState('')
  /** Cards picked for selection (Shift + click), not to be confused with the one open in details. */
  const [checkedIds, setCheckedIds] = useState<ReadonlySet<string>>(new Set())
  const shiftHeld = useShiftHeld()
  // Cards that were deleted elsewhere simply drop out of the selection.
  const checked = new Set(tasks.filter((task) => checkedIds.has(task.id)).map((task) => task.id))
  // While Shift is held, or once something is selected, every card shows its selection circle.
  const selecting = editable && (shiftHeld || checked.size > 0)
  const selected = tasks.find((task) => task.id === selectedId)
  const dragged = tasks.find((task) => task.id === draggedId)
  const draggedColumn = columns.find((column) => column.id === dragged?.columnId)
  const deleting = columns.find((column) => column.id === deletingId)
  const deletingCard = tasks.find((task) => task.id === deletingCardId)

  const detectCollision: CollisionDetection = (args) => {
    const hits = pointerWithin(args)
    const card = hits.find(({ id }) => !columns.some((column) => column.id === id))
    return card ? [card] : hits
  }
  const sensors = useSensors(
    useSensor(BoardMouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(BoardTouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
  )

  function saveTasks(next: Task[]) {
    onChange({ tasks: next })
  }

  function toggleChecked(id: string) {
    const next = new Set(checked)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setCheckedIds(next)
    setAnnouncement(next.size === 0 ? 'Selection cleared' : next.size + (next.size === 1 ? ' card' : ' cards') + ' selected')
  }

  const checkedTasks = tasks.filter((task) => checked.has(task.id))

  function updateChecked(changes: (task: Task) => Partial<Omit<Task, 'id' | 'columnId'>>) {
    saveTasks(tasks.map((task) => checked.has(task.id) ? { ...task, ...changes(task) } : task))
    setAnnouncement(checked.size + (checked.size === 1 ? ' card' : ' cards') + ' updated')
  }

  /** Moves the selected cards to the end of a column, keeping their order. Ones already there stay put. */
  function moveChecked(columnId: string) {
    const moving = checkedTasks.filter((task) => task.columnId !== columnId)
    if (!moving.length) return
    const ids = new Set(moving.map((task) => task.id))
    saveTasks([...tasks.filter((task) => !ids.has(task.id)), ...moving.map((task) => ({ ...task, columnId }))])
    setAnnouncement(moving.length + (moving.length === 1 ? ' card' : ' cards') + ' moved to ' + columnTitle(columnId))
  }

  function deleteChecked() {
    saveTasks(tasks.filter((task) => !checked.has(task.id)))
    setAnnouncement(checked.size + (checked.size === 1 ? ' card' : ' cards') + ' deleted')
    setCheckedIds(new Set())
  }

  // Escape clears the selection, unless a dialog, menu or popover is open and should get the key instead.
  const hasDialog = selected !== undefined || deletingId !== null || deletingCardId !== null
  useEffect(() => {
    if (checkedIds.size === 0 || hasDialog) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('.bp6-overlay-open')) return
      setCheckedIds(new Set())
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [checkedIds, hasDialog])

  const columnTitle = (id: string) => columns.find((entry) => entry.id === id)?.title

  function addColumn(title: string) {
    onChange({ columns: [...columns, { id: crypto.randomUUID(), title, color: 'gray', icon: null }] })
    setAnnouncement('Column ' + title + ' added')
  }

  function updateColumn(id: string, changes: Partial<Omit<BoardColumn, 'id'>>) {
    onChange({ columns: columns.map((column) => column.id === id ? { ...column, ...changes } : column) })
  }

  function shiftColumn(id: string, by: -1 | 1) {
    const from = columns.findIndex((column) => column.id === id)
    const to = from + by
    if (from < 0 || to < 0 || to >= columns.length) return
    const next = [...columns]
    const [column] = next.splice(from, 1)
    next.splice(to, 0, column!)
    onChange({ columns: next })
    setAnnouncement(column!.title + ' moved ' + (by < 0 ? 'left' : 'right'))
  }

  /** Removes a column; its work items go to moveTo, keeping their order. */
  function removeColumn(id: string, moveTo?: string) {
    const removed = columns.find((column) => column.id === id)
    if (!removed || columns.length < 2) return
    const held = tasks.filter((task) => task.columnId === id)
    if (held.length && !moveTo) return
    const nextTasks = held.length
      ? [...tasks.filter((task) => task.columnId !== id), ...held.map((task) => ({ ...task, columnId: moveTo! }))]
      : tasks
    onChange({ columns: columns.filter((column) => column.id !== id), tasks: nextTasks })
    setAnnouncement('Column ' + removed.title + ' deleted'
      + (held.length ? ', ' + held.length + (held.length === 1 ? ' card' : ' cards') + ' moved to ' + columnTitle(moveTo!) : ''))
  }

  function addTask(columnId: string, title: string) {
    const task: Task = {
      id: crypto.randomUUID(), columnId, title,
      description: '', labels: '', assigneeIds: [], dueDate: '', urgency: 'low', moduleIds: [], checklist: [],
    }
    saveTasks([...tasks, task])
    setAnnouncement(title + ' added to ' + columnTitle(columnId))
  }

  function updateTask(id: string, changes: Partial<Omit<Task, 'id' | 'columnId'>>) {
    saveTasks(tasks.map((task) => task.id === id ? { ...task, ...changes } : task))
  }

  function duplicateTask(id: string) {
    const index = tasks.findIndex((task) => task.id === id)
    const original = tasks[index]
    if (!original) return
    const copy: Task = {
      ...original,
      id: crypto.randomUUID(),
      title: original.title + ' (copy)',
      checklist: original.checklist.map((item) => ({ ...item, id: crypto.randomUUID() })),
    }
    saveTasks([...tasks.slice(0, index + 1), copy, ...tasks.slice(index + 1)])
    setAnnouncement(copy.title + ' added to ' + columnTitle(copy.columnId))
  }

  function removeTask(id: string) {
    const task = tasks.find((item) => item.id === id)
    if (!task) return
    saveTasks(tasks.filter((item) => item.id !== id))
    setAnnouncement((task.title.trim() || 'Untitled card') + ' deleted')
  }

  function moveTask(id: string, column: string, targetId?: string, placeAfter = false) {
    if (id === targetId) return

    const task = tasks.find((item) => item.id === id)
    if (!task) return

    const next = tasks.filter((item) => item.id !== id)
    const index = next.findIndex((item) => item.id === targetId && item.columnId === column)
    const offset = placeAfter ? 1 : 0
    next.splice(index < 0 ? next.length : index + offset, 0, { ...task, columnId: column })
    saveTasks(next)
    setAnnouncement(task.title + ' moved to ' + columnTitle(column))
  }

  function getDropTarget({ active, over }: DragMoveEvent): DropTarget | null {
    if (!over || over.id === active.id) return null

    const lane = columns.find((column) => column.id === over.id)
    if (lane) return { column: lane.id, after: false }

    const card = tasks.find((task) => task.id === over.id)
    const translated = active.rect.current.translated
    if (!card || !translated) return null

    const after = translated.top + translated.height / 2 > over.rect.top + over.rect.height / 2
    return { column: card.columnId, cardId: card.id, after }
  }

  function previewDrop(event: DragMoveEvent) {
    const next = getDropTarget(event)
    setDropTarget((previous) => (
      previous?.column === next?.column && previous?.cardId === next?.cardId && previous?.after === next?.after
        ? previous
        : next
    ))
  }

  function clearDrag() {
    setDraggedId(null)
    setDropTarget(null)
  }

  function finishDrag(event: DragEndEvent) {
    const target = getDropTarget(event)
    if (target && typeof event.active.id === 'string') {
      moveTask(event.active.id, target.column, target.cardId, target.after)
    }
    clearDrag()
  }
  return (
    <main className="board">
      <H1 id="work-items">Work Items</H1>
      <div className="board-announcement" role="status">{announcement}</div>
      <DndContext
        sensors={sensors}
        collisionDetection={detectCollision}
        onDragStart={({ active }) => setDraggedId(String(active.id))}
        onDragMove={previewDrop}
        onDragOver={previewDrop}
        onDragCancel={clearDrag}
        onDragEnd={finishDrag}
      >
        <div className="board-lanes" role="region" aria-label="Kanban columns">
          {columns.map((column, index) => {
            const cards = tasks.filter((task) => task.columnId === column.id)

            return (
              <DropLane key={column.id} id={column.id} highlighted={dropTarget?.column === column.id}>
                <LaneContent
                  column={column}
                  count={cards.length}
                  onAdd={(title) => addTask(column.id, title)}
                  manage={editable ? {
                    isFirst: index === 0,
                    isLast: index === columns.length - 1,
                    isOnly: columns.length === 1,
                    onRename: (title) => updateColumn(column.id, { title }),
                    onColor: (color) => updateColumn(column.id, { color }),
                    onIcon: (icon) => updateColumn(column.id, { icon }),
                    onShift: (by) => shiftColumn(column.id, by),
                    onDelete: () => (cards.length ? setDeletingId(column.id) : removeColumn(column.id)),
                  } : undefined}
                >
                  <ul className="board-cards">
                    {cards.map((task) => {
                      const marker = dropTarget?.cardId === task.id && draggedId !== task.id
                        ? dropTarget.after ? 'after' : 'before'
                        : undefined
                      return (
                        <DragCard key={task.id} id={task.id} marker={marker} checked={checked.has(task.id)}>
                          <CardContent
                            task={task}
                            column={column}
                            people={people}
                            onOpen={(event) => {
                              if (editable && event?.shiftKey) toggleChecked(task.id)
                              else setSelectedId(task.id)
                            }}
                            edit={editable ? {
                              columns,
                              onChange: (changes) => updateTask(task.id, changes),
                              onMove: (columnId) => moveTask(task.id, columnId),
                              onOpen: () => setSelectedId(task.id),
                            } : undefined}
                          />
                          {selecting ? (
                            <CardCheck task={task} checked={checked.has(task.id)} onToggle={() => toggleChecked(task.id)} />
                          ) : editable && (
                            <CardMenu
                              task={task}
                              columns={columns}
                              onEdit={() => setSelectedId(task.id)}
                              onDuplicate={() => duplicateTask(task.id)}
                              onMove={(columnId) => moveTask(task.id, columnId)}
                              onDelete={() => setDeletingCardId(task.id)}
                            />
                          )}
                        </DragCard>
                      )
                    })}
                  </ul>
                </LaneContent>
              </DropLane>
            )
          })}
          {editable && <AddColumn onAdd={addColumn} />}
        </div>
        <DragOverlay>
          {dragged && draggedColumn && (
            <div className="board-drag-preview" aria-hidden="true">
              <Card className="board-card">
                <CardContent task={dragged} column={draggedColumn} people={people} />
              </Card>
            </div>
          )}
        </DragOverlay>
      </DndContext>
      {editable && checkedTasks.length > 0 && (
        <BulkActions
          selected={checkedTasks}
          columns={columns}
          people={people}
          onUpdate={updateChecked}
          onMove={moveChecked}
          onDelete={deleteChecked}
          onClear={() => setCheckedIds(new Set())}
        />
      )}
      <TaskDialog
        task={selected}
        columns={columns}
        modules={modules}
        people={people}
        onClose={() => setSelectedId(null)}
        onChange={updateTask}
        onMove={moveTask}
      />
      {deletingCard && (
        <Dialog
          isOpen
          usePortal={false}
          icon="trash"
          title="Delete card?"
          onClose={() => setDeletingCardId(null)}
        >
          <DialogBody>
            <p><strong>{deletingCard.title.trim() || 'Untitled card'}</strong> will be deleted. This can't be undone.</p>
          </DialogBody>
          <DialogFooter actions={<>
            <Button onClick={() => setDeletingCardId(null)}>Cancel</Button>
            <Button
              intent="danger"
              onClick={() => {
                removeTask(deletingCard.id)
                setDeletingCardId(null)
              }}
            >
              Delete card
            </Button>
          </>} />
        </Dialog>
      )}
      {deleting && (
        <DeleteColumnDialog
          key={deleting.id}
          column={deleting}
          others={columns.filter((column) => column.id !== deleting.id)}
          count={tasks.filter((task) => task.columnId === deleting.id).length}
          onCancel={() => setDeletingId(null)}
          onConfirm={(moveTo) => {
            removeColumn(deleting.id, moveTo)
            setDeletingId(null)
          }}
        />
      )}
    </main>
  )
}

function DeleteColumnDialog({ column, others, count, onCancel, onConfirm }: {
  column: BoardColumn
  others: BoardColumn[]
  count: number
  onCancel: () => void
  onConfirm: (moveTo: string) => void
}) {
  const [moveTo, setMoveTo] = useState(others[0]?.id ?? '')
  return (
    <Dialog isOpen usePortal={false} icon="trash" title={'Delete ' + column.title + '?'} onClose={onCancel}>
      <DialogBody>
        <p>
          <strong>{column.title}</strong> holds {count} {count === 1 ? 'card' : 'cards'}.
          Choose where {count === 1 ? 'it goes' : 'they go'} before the column is deleted.
        </p>
        <FormGroup label="Move cards to" labelFor="delete-column-target">
          <Dropdown
            id="delete-column-target"
            fill
            value={moveTo}
            options={others.map(({ id, title }) => ({ value: id, label: title }))}
            onChange={setMoveTo}
          />
        </FormGroup>
      </DialogBody>
      <DialogFooter actions={<>
        <Button onClick={onCancel}>Cancel</Button>
        <Button intent="danger" disabled={!moveTo} onClick={() => onConfirm(moveTo)}>Delete column</Button>
      </>} />
    </Dialog>
  )
}

function AddColumn({ onAdd }: { onAdd: (title: string) => void }) {
  const [isOpen, setIsOpen] = useState(false)
  const [title, setTitle] = useState('')

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!title.trim()) return
    onAdd(title.trim())
    setTitle('')
  }

  function close() {
    setIsOpen(false)
    setTitle('')
  }

  if (!isOpen) {
    return (
      <button type="button" className="board-lane board-add-column board-add-column-trigger" onClick={() => setIsOpen(true)}>
        <Icon icon="plus" />
        Add column
      </button>
    )
  }

  return (
    <section className="board-lane board-add-column" aria-label="Add column">
      <form className="card-composer" onSubmit={submit} onKeyDown={(event) => { if (event.key === 'Escape') close() }}>
        <InputGroup
          autoFocus
          aria-label="New column name"
          placeholder="Column name"
          maxLength={100}
          value={title}
          onChange={(event) => setTitle(event.currentTarget.value)}
        />
        <div className="composer-actions">
          <Button type="submit" intent="primary" disabled={!title.trim()}>Add column</Button>
          <Button variant="minimal" onClick={close}>Cancel</Button>
        </div>
      </form>
    </section>
  )
}

function DropLane({ id, highlighted, children }: {
  id: string
  highlighted: boolean
  children: ReactNode
}) {
  const { setNodeRef } = useDroppable({ id })
  return (
    <section
      ref={setNodeRef}
      className={highlighted ? 'board-lane is-drop-lane' : 'board-lane'}
      aria-labelledby={id + '-heading'}
    >
      {children}
    </section>
  )
}

/** Whether Shift is currently held down. Resets when the window loses focus mid-press. */
function useShiftHeld() {
  const [held, setHeld] = useState(false)
  useEffect(() => {
    const update = (event: KeyboardEvent) => setHeld(event.shiftKey)
    const release = () => setHeld(false)
    window.addEventListener('keydown', update)
    window.addEventListener('keyup', update)
    window.addEventListener('blur', release)
    return () => {
      window.removeEventListener('keydown', update)
      window.removeEventListener('keyup', update)
      window.removeEventListener('blur', release)
    }
  }, [])
  return held
}

function DragCard({ id, marker, checked, children }: {
  id: string
  marker?: 'after' | 'before'
  checked?: boolean
  children: ReactNode
}) {
  const { isDragging, listeners, setNodeRef } = useDraggable({ id })
  const { setNodeRef: setDropRef } = useDroppable({ id })

  return (
    <li ref={setDropRef} className="board-slot" data-drop={marker}>
      <div ref={setNodeRef} {...listeners}>
        <Card className={['board-card', isDragging && 'is-dragging', checked && 'is-checked'].filter(Boolean).join(' ')}>
          {children}
        </Card>
      </div>
    </li>
  )
}

/** Takes the place of the card's ⋯ menu while selecting. */
function CardCheck({ task, checked, onToggle }: { task: Task; checked: boolean; onToggle: () => void }) {
  return (
    <div className="card-menu card-check" data-no-drag>
      <Button
        variant="minimal"
        size="small"
        icon={<Icon icon={checked ? 'tick-circle' : 'circle'} className="card-check-icon" />}
        role="checkbox"
        aria-checked={checked}
        aria-label={'Select ' + (task.title.trim() || 'Untitled card')}
        onClick={onToggle}
      />
    </div>
  )
}

/** Card actions, shown on hover. Dialogs open only once the menu has closed and handed focus back. */
function CardMenu({ task, columns, onEdit, onDuplicate, onMove, onDelete }: {
  task: Task
  columns: BoardColumn[]
  onEdit: () => void
  onDuplicate: () => void
  onMove: (columnId: string) => void
  onDelete: () => void
}) {
  const pending = useRef<(() => void) | null>(null)
  const title = task.title.trim() || 'Untitled card'
  // Most-used first: open it, then move it on; copying is rarer, and deleting always comes last.
  const entries: MenuEntry[] = [
    { id: 'edit', text: 'Edit', icon: 'edit', onSelect: () => { pending.current = onEdit } },
    ...columns.map((column, index) => ({
      id: 'move-' + column.id,
      text: column.title,
      selected: column.id === task.columnId,
      dividerTitle: index === 0 ? 'Move to' : undefined,
      onSelect: () => { if (column.id !== task.columnId) onMove(column.id) },
    })),
    { id: 'duplicate', text: 'Duplicate', icon: 'duplicate', dividerBefore: true, onSelect: onDuplicate },
    { id: 'delete', text: 'Delete', icon: 'trash', dividerBefore: true, onSelect: () => { pending.current = onDelete } },
  ]

  return (
    <div className="card-menu" data-no-drag>
      <MenuSelect
        entries={entries}
        label={title + ' actions'}
        placement="bottom-end"
        onClosed={() => {
          const action = pending.current
          pending.current = null
          action?.()
        }}
      >
        <Button variant="minimal" size="small" icon="more" aria-label={title + ' actions'} />
      </MenuSelect>
    </div>
  )
}

function CardContent({ task, column, people, onOpen, edit }: {
  people: Assignable[]
  task: Task
  column: BoardColumn
  onOpen?: (event?: ReactMouseEvent) => void
  /** When the card may be changed, its tags open menus to change it. */
  edit?: CardEditing
}) {
  const title = task.title.trim() || 'Untitled card'

  return (
    <>
      {onOpen ? (
        <button type="button" className="board-card-title" onClick={onOpen}>{title}</button>
      ) : (
        <span className="board-card-title">{title}</span>
      )}
      <CardBadges task={task} column={column} people={people} edit={edit} />
    </>
  )
}

interface LaneManagement {
  isFirst: boolean
  isLast: boolean
  isOnly: boolean
  onRename: (title: string) => void
  onColor: (color: BoardColumn['color']) => void
  onIcon: (icon: string | null) => void
  onShift: (by: -1 | 1) => void
  onDelete: () => void
}

function IconPickerDialog({ column, onPick, onClose }: {
  column: BoardColumn
  onPick: (icon: string | null) => void
  onClose: () => void
}) {
  const [query, setQuery] = useState('')
  const needle = query.trim().toLowerCase().replace(/\s+/g, '-')
  const shown = columnIconChoices.filter((icon) => !needle || icon.includes(needle))
  const label = (icon: string) => icon.replace(/-/g, ' ')

  return (
    <Dialog isOpen usePortal={false} title={'Icon for ' + column.title} onClose={onClose} className="icon-picker-dialog">
      <DialogBody>
        <InputGroup
          autoFocus
          leftIcon="search"
          aria-label="Filter icons"
          placeholder="Filter icons"
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
        />
        <div className="icon-picker-grid" role="group" aria-label="Icons">
          {!needle && (
            <Button
              variant="minimal"
              className="icon-picker-none"
              aria-pressed={column.icon === null}
              active={column.icon === null}
              onClick={() => onPick(null)}
            >
              None
            </Button>
          )}
          {shown.map((icon) => (
            <Button
              key={icon}
              variant="minimal"
              icon={icon}
              aria-label={label(icon)}
              title={label(icon)}
              aria-pressed={column.icon === icon}
              active={column.icon === icon}
              onClick={() => onPick(icon)}
            />
          ))}
        </div>
        {shown.length === 0 && <p className="bp6-text-muted">No icons match.</p>}
      </DialogBody>
    </Dialog>
  )
}

function LaneContent({ column, count, onAdd, manage, children }: {
  column: BoardColumn
  count: number
  onAdd: (title: string) => void
  /** Column actions; absent for people who can't edit the board. */
  manage?: LaneManagement
  children: ReactNode
}) {
  const [isOpen, setIsOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [renaming, setRenaming] = useState(false)
  const [name, setName] = useState(column.title)
  const menuButton = useRef<HTMLButtonElement>(null)
  const [pickingIcon, setPickingIcon] = useState(false)
  // The menu hands focus back to its button as it closes, which would blur a rename field or
  // dialog opened from it at once, so those wait until it has closed.
  const pendingAction = useRef<(() => void) | null>(null)

  function startRename() {
    setName(column.title)
    setRenaming(true)
  }

  function finishRename(save: boolean) {
    if (!renaming) return
    const trimmed = name.trim()
    if (save && trimmed && trimmed !== column.title) manage?.onRename(trimmed)
    setRenaming(false)
    menuButton.current?.focus()
  }

  const moves: MenuEntry[] = manage ? [
    ...(manage.isFirst ? [] : [{ id: 'left', text: 'Move left', icon: 'arrow-left' as const, onSelect: () => manage.onShift(-1) }]),
    ...(manage.isLast ? [] : [{ id: 'right', text: 'Move right', icon: 'arrow-right' as const, onSelect: () => manage.onShift(1) }]),
  ] : []
  if (moves[0]) moves[0] = { ...moves[0], dividerBefore: true }
  // Naming and look first (icon sits right above the colors), then arranging, then deleting.
  const menu: MenuEntry[] = manage ? [
    { id: 'rename', text: 'Rename', icon: 'edit', onSelect: () => { pendingAction.current = startRename } },
    { id: 'icon', text: 'Icon…', icon: iconFor(column), onSelect: () => { pendingAction.current = () => setPickingIcon(true) } },
    ...columnColors.map(({ color, label }, index) => ({
      id: 'color-' + color,
      text: label,
      icon: <span className={'color-swatch ' + colorClass(color)} aria-hidden="true" />,
      selected: column.color === color,
      dividerTitle: index === 0 ? 'Color' : undefined,
      onSelect: () => manage.onColor(color),
    })),
    ...moves,
    ...(manage.isOnly ? [] : [{ id: 'delete', text: 'Delete column', icon: 'trash' as const, dividerBefore: true, onSelect: manage.onDelete }]),
  ] : []
  const trigger = useRef<HTMLElement | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const composerId = column.id + '-composer'

  useLayoutEffect(() => {
    if (!isOpen && trigger.current) {
      trigger.current.focus()
      trigger.current = null
    }
  }, [isOpen])

  function open(button: HTMLElement) {
    trigger.current = button
    if (isOpen) {
      input.current?.focus()
      return
    }
    setIsOpen(true)
  }

  function close() {
    setIsOpen(false)
    setTitle('')
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!title.trim()) return
    onAdd(title.trim())
    setTitle('')
    input.current?.focus()
  }

  return (
    <>
      <header className="lane-header">
        {renaming ? (
          <form
            className="lane-rename"
            onSubmit={(event) => { event.preventDefault(); finishRename(true) }}
            onKeyDown={(event) => { if (event.key === 'Escape') finishRename(false) }}
          >
            <InputGroup
              autoFocus
              size="small"
              aria-label={'Rename column ' + column.title}
              maxLength={100}
              value={name}
              onFocus={(event) => event.currentTarget.select()}
              onChange={(event) => setName(event.currentTarget.value)}
              onBlur={() => finishRename(true)}
            />
          </form>
        ) : (
          <div className="lane-title">
            {column.icon && <Icon className={'lane-icon ' + colorClass(column.color)} icon={column.icon as IconName} aria-hidden="true" />}
            <H2 id={column.id + '-heading'} onDoubleClick={manage ? startRename : undefined}>{column.title}</H2>
            <Tag minimal aria-label={count + (count === 1 ? ' card' : ' cards')}>{count}</Tag>
          </div>
        )}
        <div className="lane-actions">
          {manage && (
            <MenuSelect
              entries={menu}
              label={column.title + ' column options'}
              placement="bottom-end"
              onClosed={() => {
                const action = pendingAction.current
                pendingAction.current = null
                action?.()
              }}
            >
              <Button
                ref={menuButton}
                className="lane-menu"
                variant="minimal"
                size="small"
                icon="more"
                aria-label={column.title + ' column options'}
              />
            </MenuSelect>
          )}
          <Button
          className="lane-quick-add"
          variant="minimal"
          size="small"
          icon="plus"
          aria-label={'Quick add card in ' + column.title}
          aria-expanded={isOpen}
          aria-controls={isOpen ? composerId : undefined}
          onClick={(event) => open(event.currentTarget)}
          />
        </div>
      </header>
      {pickingIcon && manage && (
        <IconPickerDialog
          column={column}
          onPick={(icon) => {
            manage.onIcon(icon)
            setPickingIcon(false)
          }}
          onClose={() => setPickingIcon(false)}
        />
      )}
      {children}
      <Button
        className="add-card-trigger"
        hidden={isOpen}
        variant="minimal"
        fill
        alignText="start"
        icon="plus"
        aria-label={'Add card in ' + column.title}
        aria-expanded={isOpen}
        aria-controls={isOpen ? composerId : undefined}
        onClick={(event) => open(event.currentTarget)}
      >
        Add card
      </Button>
      {isOpen && (
        <form
          id={composerId}
          className="card-composer"
          onSubmit={submit}
          onKeyDown={(event) => {
            if (event.key === 'Escape') close()
          }}
        >
          <InputGroup
            autoFocus
            inputRef={input}
            aria-label={'New card title in ' + column.title}
            placeholder="Card title"
            value={title}
            onChange={(event) => setTitle(event.currentTarget.value)}
          />
          <div className="composer-actions">
            <Button type="submit" intent="primary" disabled={!title.trim()} aria-keyshortcuts="Enter">Add card <kbd className="composer-shortcut" aria-hidden="true">Enter</kbd></Button>
            <Button variant="minimal" onClick={close} aria-keyshortcuts="Escape">Cancel <kbd className="composer-shortcut" aria-hidden="true">Esc</kbd></Button>
          </div>
      </form>
      )}
    </>
  )
}
/** One row of the card dialog's property list: an icon and name, then the control. */
export function Property({ icon, label, htmlFor, children }: {
  icon: IconName
  label: string
  htmlFor?: string
  children: ReactNode
}) {
  return (
    <div className="task-property">
      <label className="task-property-label" htmlFor={htmlFor}>
        <Icon icon={icon} size={14} />
        {label}
      </label>
      <div className="task-property-value">{children}</div>
    </div>
  )
}

/** The card dialog, shared by the board and the Modules page. Open while there is a task. */
export function TaskDialog({ task, columns, modules, people, onClose, onChange, onMove }: {
  task?: Task
  columns: BoardColumn[]
  modules: Module[]
  people: Assignable[]
  onClose: () => void
  onChange: (id: string, changes: Partial<Omit<Task, 'id' | 'columnId'>>) => void
  onMove: (id: string, columnId: string) => void
}) {
  const column = columns.find((entry) => entry.id === task?.columnId)
  return (
    <Dialog
      isOpen={task !== undefined}
      onClose={onClose}
      className="task-dialog"
      aria-label="Card details"
      title={column && (
        <span className="task-dialog-crumb">
          <Icon icon={iconFor(column)} className={'lane-icon ' + colorClass(column.color)} size={14} />
          {column.title}
        </span>
      )}
      usePortal={false}
    >
      {task && (
        <TaskDetails
          key={task.id}
          task={task}
          columns={columns}
          modules={modules}
          people={people}
          onChange={(changes) => onChange(task.id, changes)}
          onMove={(columnId) => onMove(task.id, columnId)}
        />
      )}
    </Dialog>
  )
}

function TaskDetails({ task, columns, modules, people, onChange, onMove }: {
  task: Task
  columns: BoardColumn[]
  modules: Module[]
  people: Assignable[]
  onChange: (changes: Partial<Omit<Task, 'id' | 'columnId'>>) => void
  onMove: (column: string) => void
}) {
  const [itemTitle, setItemTitle] = useState('')
  const done = task.checklist.filter((item) => item.done).length

  function addItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!itemTitle.trim()) return
    onChange({ checklist: [...task.checklist, { id: crypto.randomUUID(), title: itemTitle.trim(), done: false }] })
    setItemTitle('')
  }

  return (
    <DialogBody className="task-details">
      <textarea
        className="task-title-input"
        aria-label="Title"
        placeholder="Untitled card"
        rows={1}
        maxLength={200}
        value={task.title}
        // The title is one line: Enter would otherwise insert a newline the server keeps.
        onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault() }}
        onChange={(event) => onChange({ title: event.currentTarget.value.replace(/\n/g, ' ') })}
      />
      <TextArea
        className="task-description-input"
        aria-label="Description"
        placeholder="Add a description…"
        autoResize
        fill
        value={task.description}
        onChange={(event) => onChange({ description: event.currentTarget.value })}
      />

      <section className="task-section" aria-labelledby="task-properties-heading">
        <h3 id="task-properties-heading" className="task-section-heading">Properties</h3>
        <Property icon="layout-skew-grid" label="Status" htmlFor="task-column">
          <Dropdown
            id="task-column"
            minimal
            value={task.columnId}
            options={columns.map((column) => ({
              value: column.id,
              label: column.title,
              icon: <Icon icon={iconFor(column)} className={'lane-icon ' + colorClass(column.color)} />,
            }))}
            onChange={(value) => {
              if (columns.some(({ id }) => id === value)) onMove(value)
            }}
          />
        </Property>
        <Property icon="flag" label="Urgency" htmlFor="task-urgency">
          <Dropdown
            id="task-urgency"
            minimal
            value={task.urgency}
            options={urgencies.map(({ value, label, icon, color }) => ({
              value,
              label,
              icon: <Icon icon={icon} className={'lane-icon ' + colorClass(color)} />,
            }))}
            onChange={(urgency) => onChange({ urgency })}
          />
        </Property>
        <Property icon="person" label="Assignees" htmlFor="task-assignee">
          <AssigneeSelect
            id="task-assignee"
            value={task.assigneeIds}
            people={people}
            onChange={(assigneeIds) => onChange({ assigneeIds })}
          />
        </Property>
        <Property icon="calendar" label="Due date" htmlFor="task-due-date">
          <Suspense fallback={<InputGroup id="task-due-date" disabled />}>
            <DateInput
              className="task-date-input"
              dateFnsFormat="yyyy-MM-dd"
              timezone="UTC"
              placeholder="Add due date"
              value={task.dueDate ? task.dueDate + 'T00:00:00Z' : null}
              inputProps={{ id: 'task-due-date' }}
              popoverProps={{ usePortal: false, placement: 'bottom-start' }}
              showActionsBar
              onChange={(date, userChange) => {
                if (userChange) onChange({ dueDate: date?.slice(0, 10) ?? '' })
              }}
            />
          </Suspense>
        </Property>
        <Property icon="cube" label="Modules" htmlFor="task-module">
          <ModuleSelect
            id="task-module"
            value={task.moduleIds}
            modules={modules}
            onChange={(moduleIds) => onChange({ moduleIds })}
          />
        </Property>
        <Property icon="tag" label="Labels" htmlFor="task-labels">
          <input
            id="task-labels"
            className="task-inline-input"
            placeholder="Add labels, separated by commas"
            value={task.labels}
            onChange={(event) => onChange({ labels: event.currentTarget.value })}
          />
        </Property>
      </section>

      <section className="task-section" aria-labelledby="task-checklist-heading">
        <div className="task-section-header">
          <h3 id="task-checklist-heading" className="task-section-heading">Checklist</h3>
          {task.checklist.length > 0 && (
            <span className="bp6-text-muted task-checklist-count">{done}/{task.checklist.length}</span>
          )}
        </div>
        {task.checklist.length > 0 && (
          <ProgressBar
            className="task-checklist-progress"
            animate={false}
            stripes={false}
            intent={done === task.checklist.length ? 'success' : 'none'}
            value={done / task.checklist.length}
            aria-label={done + ' of ' + task.checklist.length + ' checklist items complete'}
          />
        )}
        <ul className="task-checklist">
          {task.checklist.map((item) => (
            <li key={item.id}>
              <Checkbox
                label={item.title}
                checked={item.done}
                className={item.done ? 'is-done' : undefined}
                onChange={(event) => {
                  const checked = event.currentTarget.checked
                  onChange({ checklist: task.checklist.map((entry) => entry.id === item.id ? { ...entry, done: checked } : entry) })
                }}
              />
              <Button
                className="task-checklist-remove"
                variant="minimal"
                size="small"
                icon="cross"
                aria-label={'Remove ' + item.title}
                onClick={() => onChange({ checklist: task.checklist.filter((entry) => entry.id !== item.id) })}
              />
            </li>
          ))}
        </ul>
        <form className="task-checklist-add" onSubmit={addItem}>
          <Icon icon="plus" size={14} />
          <input
            className="task-inline-input"
            aria-label="New checklist item"
            placeholder="Add an item"
            value={itemTitle}
            onChange={(event) => setItemTitle(event.currentTarget.value)}
          />
          {itemTitle.trim() && <Button type="submit" size="small" intent="primary">Add</Button>}
        </form>
      </section>
    </DialogBody>
  )
}
