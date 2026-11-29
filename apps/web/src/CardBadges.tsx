import { Icon, PopoverNext, PopupKind, Tag } from '@blueprintjs/core'
import type { PopoverNextProps } from '@blueprintjs/core'
import { Fragment, lazy, Suspense, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { MenuSelect } from './MenuSelect'
import type { MenuEntry } from './MenuSelect'
import { colorClass, iconFor } from './boardColumns'
import type { BoardColumn } from './boardColumns'
import { urgencies, urgencyInfo } from './urgency'
import type { Assignable, Task } from './workspace'

const DatePicker = lazy(async () => {
  const { DatePicker } = await import('@blueprintjs/datetime')
  return { default: DatePicker }
})

export interface CardEditing {
  columns: BoardColumn[]
  onChange: (changes: Partial<Omit<Task, 'id' | 'columnId'>>) => void
  onMove: (columnId: string) => void
  /** Opens the card's details. */
  onOpen: () => void
}

const splitLabels = (labels: string) => [...new Set(labels.split(',').map((label) => label.trim()).filter(Boolean))]

/** 'YYYY-MM-DD' ↔ a local Date, so the picker highlights the stored day whatever the time zone. */
const toDate = (day: string) => {
  const [y, m, d] = day.split('-').map(Number)
  return y && m && d ? new Date(y, m - 1, d) : null
}
const toDay = (date: Date) =>
  [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')

/** A card's tags. With `edit`, each one is a button that opens a menu for that property. */
export function CardBadges({ task, column, people, edit }: {
  task: Task
  column: BoardColumn
  people: Assignable[]
  edit?: CardEditing
}) {
  const title = task.title.trim() || 'Untitled card'
  const completed = task.checklist.filter((item) => item.done).length
  const assignees = task.assigneeIds.flatMap((userId) => people.filter(({ id }) => id === userId))
  const labels = splitLabels(task.labels)
  const urgency = urgencyInfo(task.urgency)

  const statusTag = <Tag className={'column-tag ' + colorClass(column.color)} icon={iconFor(column)} minimal>{column.title}</Tag>
  const urgencyTag = (
    <Tag className={'column-tag ' + colorClass(urgency.color)} icon={urgency.icon} minimal title="Urgency">{urgency.label}</Tag>
  )
  const labelTag = (label: string) => {
    // Plane imports modules as "Module: <name>" labels; show an icon instead of the prefix.
    const moduleLabel = /^Module:\s*(.+)$/.exec(label)
    return moduleLabel ? <Tag minimal icon="cube" title={label}>{moduleLabel[1]}</Tag> : <Tag minimal>{label}</Tag>
  }
  const assigneeTags = assignees.length > 0 ? (
    <>
      {assignees.slice(0, 3).map(({ id, username }) => <Tag key={id} minimal icon="person">@{username}</Tag>)}
      {assignees.length > 3 && <Tag minimal>+{assignees.length - 3}</Tag>}
    </>
  ) : (
    <Tag minimal icon="person" className="card-tag-empty">Unassigned</Tag>
  )
  const dueTag = task.dueDate && <Tag minimal>Due {task.dueDate}</Tag>
  const checklistTag = task.checklist.length > 0 && (
    <Tag minimal icon="tick" intent={completed === task.checklist.length ? 'success' : 'none'}>
      <span aria-label={completed + ' of ' + task.checklist.length + ' checklist items complete'}>
        {completed}/{task.checklist.length}
      </span>
    </Tag>
  )

  if (!edit) {
    return (
      <div className="card-meta">
        {statusTag}
        {urgencyTag}
        {labels.map((label) => <Fragment key={label}>{labelTag(label)}</Fragment>)}
        {assigneeTags}
        {dueTag}
        {checklistTag}
      </div>
    )
  }

  const { columns, onChange, onMove, onOpen } = edit

  return (
    <div className="card-meta">
      <BadgeMenu
        label={'Status of ' + title + ': ' + column.title}
        menuLabel="Status"
        entries={columns.map((entry) => ({
          id: entry.id,
          text: entry.title,
          icon: <Icon icon={iconFor(entry)} className={'lane-icon ' + colorClass(entry.color)} />,
          selected: entry.id === task.columnId,
          onSelect: () => { if (entry.id !== task.columnId) onMove(entry.id) },
        }))}
      >
        {statusTag}
      </BadgeMenu>
      <BadgeMenu
        label={'Urgency of ' + title + ': ' + urgency.label}
        menuLabel="Urgency"
        entries={urgencies.map((entry) => ({
          id: entry.value,
          text: entry.label,
          icon: <Icon icon={entry.icon} className={'lane-icon ' + colorClass(entry.color)} />,
          selected: entry.value === task.urgency,
          onSelect: () => onChange({ urgency: entry.value }),
        }))}
      >
        {urgencyTag}
      </BadgeMenu>
      {labels.map((label) => (
        <BadgeMenu
          key={label}
          label={'Label ' + label}
          menuLabel={'Label ' + label}
          after={onOpen}
          entries={[
            { id: 'edit', text: 'Edit labels', icon: 'edit', deferred: true },
            {
              id: 'remove',
              text: 'Remove label',
              icon: 'cross',
              onSelect: () => onChange({ labels: labels.filter((entry) => entry !== label).join(', ') }),
            },
          ]}
        >
          {labelTag(label)}
        </BadgeMenu>
      ))}
      <BadgeMenu
        label={'Assignees of ' + title + ': '
          + (assignees.length ? assignees.map(({ username }) => '@' + username).join(', ') : 'unassigned')}
        menuLabel="Assignees"
        entries={[
          ...people.map((person) => ({
            id: person.id,
            text: person.username,
            icon: 'person' as const,
            selected: task.assigneeIds.includes(person.id),
            keepOpen: true,
            onSelect: () => onChange({
              assigneeIds: task.assigneeIds.includes(person.id)
                ? task.assigneeIds.filter((id) => id !== person.id)
                : [...task.assigneeIds, person.id],
            }),
          })),
          ...(task.assigneeIds.length ? [{
            id: 'clear', text: 'Clear assignees', icon: 'cross' as const, dividerBefore: people.length > 0,
            onSelect: () => onChange({ assigneeIds: [] }),
          }] : []),
        ]}
      >
        {assigneeTags}
      </BadgeMenu>
      {dueTag && (
        <DueDateBadge label={'Due date of ' + title + ': ' + task.dueDate} value={task.dueDate} onChange={(dueDate) => onChange({ dueDate })}>
          {dueTag}
        </DueDateBadge>
      )}
      {checklistTag && (
        <BadgeMenu
          label={'Checklist of ' + title + ': ' + completed + ' of ' + task.checklist.length + ' done'}
          menuLabel="Checklist"
          entries={task.checklist.map((item) => ({
            id: item.id,
            text: item.title.trim() || 'Untitled item',
            selected: item.done,
            keepOpen: true,
            onSelect: () => onChange({
              checklist: task.checklist.map((entry) => entry.id === item.id ? { ...entry, done: !entry.done } : entry),
            }),
          }))}
        >
          {checklistTag}
        </BadgeMenu>
      )}
    </div>
  )
}

type BadgeEntry = Omit<MenuEntry, 'onSelect'> & ({ onSelect: () => void; deferred?: never } | { deferred: true; onSelect?: never })

/**
 * A tag that opens a menu. Entries marked `deferred` run `after` once the menu has closed and
 * handed focus back, so a dialog they open isn't fighting the menu for focus.
 */
function BadgeMenu({ label, menuLabel, entries, after, children }: {
  label: string
  menuLabel: string
  entries: BadgeEntry[]
  after?: () => void
  children: ReactNode
}) {
  const pending = useRef<(() => void) | null>(null)
  const menuEntries: MenuEntry[] = entries.map(({ deferred, onSelect, ...entry }) => ({
    ...entry,
    onSelect: deferred ? () => { pending.current = after ?? null } : onSelect!,
  }))
  return (
    <MenuSelect
      entries={menuEntries}
      label={menuLabel}
      onClosed={() => {
        const action = pending.current
        pending.current = null
        action?.()
      }}
    >
      <BadgeButton label={label}>{children}</BadgeButton>
    </MenuSelect>
  )
}

function BadgeButton({ label, children }: { label: string; children: ReactNode }) {
  return (
    <button type="button" className="card-badge" aria-label={label} aria-haspopup="true" data-no-drag>
      {children}
    </button>
  )
}

function DueDateBadge({ label, value, onChange, children }: {
  label: string
  value: string
  onChange: (dueDate: string) => void
  children: ReactNode
}) {
  return (
    <DatePopover
      value={value}
      onChange={onChange}
      renderTarget={({ isOpen, ...targetProps }) => (
        <button
          {...targetProps}
          type="button"
          className={'card-badge' + (isOpen ? ' is-open' : '')}
          aria-label={label}
          data-no-drag
        >
          {children}
        </button>
      )}
    />
  )
}

/** A calendar popover for a 'YYYY-MM-DD' (or '') day. Closes once a day is picked or cleared. */
export function DatePopover({ value, onChange, renderTarget }: {
  value: string
  onChange: (day: string) => void
  renderTarget: PopoverNextProps['renderTarget']
}) {
  const [open, setOpen] = useState(false)
  return (
    <PopoverNext
      isOpen={open}
      popupKind={PopupKind.DIALOG}
      onInteraction={setOpen}
      placement="bottom-start"
      content={
        <Suspense fallback={<div className="card-date-loading" />}>
          <DatePicker
            value={toDate(value)}
            highlightCurrentDay
            showActionsBar
            clearButtonText="Clear"
            onChange={(date, isUserChange) => {
              if (!isUserChange) return
              onChange(date ? toDay(date) : '')
              setOpen(false)
            }}
          />
        </Suspense>
      }
      renderTarget={renderTarget}
    />
  )
}
