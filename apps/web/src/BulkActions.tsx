import { Button, Dialog, DialogBody, DialogFooter, Icon } from '@blueprintjs/core'
import { useState } from 'react'
import { DatePopover } from './CardBadges'
import { MenuSelect } from './MenuSelect'
import type { MenuEntry } from './MenuSelect'
import { colorClass, iconFor } from './boardColumns'
import type { BoardColumn } from './boardColumns'
import { urgencies } from './urgency'
import type { Assignable, Task } from './workspace'

type TaskChanges = Partial<Omit<Task, 'id' | 'columnId'>>

/** Actions for every selected card at once, shown below the board while cards are selected. */
export function BulkActions({ selected, columns, people, onUpdate, onMove, onDelete, onClear }: {
  selected: Task[]
  columns: BoardColumn[]
  people: Assignable[]
  /** Applies the changes returned for each selected card. */
  onUpdate: (changes: (task: Task) => TaskChanges) => void
  onMove: (columnId: string) => void
  onDelete: () => void
  onClear: () => void
}) {
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const count = selected.length
  const cards = count === 1 ? '1 card' : count + ' cards'
  /** Whether every selected card matches, for ticks in the menus. */
  const all = (test: (task: Task) => boolean) => selected.every(test)

  const statusEntries: MenuEntry[] = columns.map((column) => ({
    id: column.id,
    text: column.title,
    icon: <Icon icon={iconFor(column)} className={'lane-icon ' + colorClass(column.color)} />,
    selected: all((task) => task.columnId === column.id),
    onSelect: () => onMove(column.id),
  }))

  const urgencyEntries: MenuEntry[] = urgencies.map((entry) => ({
    id: entry.value,
    text: entry.label,
    icon: <Icon icon={entry.icon} className={'lane-icon ' + colorClass(entry.color)} />,
    selected: all((task) => task.urgency === entry.value),
    onSelect: () => onUpdate(() => ({ urgency: entry.value })),
  }))

  // Toggling someone assigns them to every selected card, or, if they already are on all of them, removes them.
  const assigneeEntries: MenuEntry[] = [
    ...people.map((person) => {
      const onAll = all((task) => task.assigneeIds.includes(person.id))
      return {
        id: person.id,
        text: person.username,
        icon: 'person' as const,
        selected: onAll,
        keepOpen: true,
        onSelect: () => onUpdate((task) => ({
          assigneeIds: onAll
            ? task.assigneeIds.filter((id) => id !== person.id)
            : task.assigneeIds.includes(person.id) ? task.assigneeIds : [...task.assigneeIds, person.id],
        })),
      }
    }),
    {
      id: 'clear', text: 'Clear assignees', icon: 'cross', dividerBefore: people.length > 0,
      onSelect: () => onUpdate(() => ({ assigneeIds: [] })),
    },
  ]

  const sharedDueDate = all((task) => task.dueDate === selected[0]?.dueDate) ? (selected[0]?.dueDate ?? '') : ''

  return (
    <div className="bulk-actions" role="toolbar" aria-label="Selected cards">
      <span className="bulk-actions-count" role="status">{count} selected</span>
      <MenuSelect entries={statusEntries} label="Move selected cards to" placement="top-start">
        <Button variant="minimal" size="small" icon="layout-skew-grid" endIcon="caret-up" text="Status" />
      </MenuSelect>
      <MenuSelect entries={urgencyEntries} label="Urgency of selected cards" placement="top-start">
        <Button variant="minimal" size="small" icon="flag" endIcon="caret-up" text="Urgency" />
      </MenuSelect>
      <MenuSelect entries={assigneeEntries} label="Assign selected cards" placement="top-start">
        <Button variant="minimal" size="small" icon="person" endIcon="caret-up" text="Assignees" />
      </MenuSelect>
      <DatePopover
        value={sharedDueDate}
        onChange={(dueDate) => onUpdate(() => ({ dueDate }))}
        renderTarget={({ isOpen, ...targetProps }) => (
          <Button {...targetProps} active={isOpen} variant="minimal" size="small" icon="calendar" text="Due date" />
        )}
      />
      <Button variant="minimal" size="small" intent="danger" icon="trash" text="Delete" onClick={() => setConfirmingDelete(true)} />
      <span className="bulk-actions-divider" aria-hidden="true" />
      <Button variant="minimal" size="small" icon="cross" aria-label="Clear selection" title="Clear selection (Esc)" onClick={onClear} />

      <Dialog
        isOpen={confirmingDelete}
        usePortal={false}
        icon="trash"
        title={'Delete ' + cards + '?'}
        onClose={() => setConfirmingDelete(false)}
      >
        <DialogBody>
          <p>The {count === 1 ? 'selected card' : count + ' selected cards'} will be deleted. This can't be undone.</p>
        </DialogBody>
        <DialogFooter actions={<>
          <Button onClick={() => setConfirmingDelete(false)}>Cancel</Button>
          <Button
            intent="danger"
            onClick={() => {
              setConfirmingDelete(false)
              onDelete()
            }}
          >
            Delete {cards}
          </Button>
        </>} />
      </Dialog>
    </div>
  )
}
