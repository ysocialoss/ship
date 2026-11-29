import { Button, Icon, Menu, MenuDivider, MenuItem } from '@blueprintjs/core'
import { Select } from '@blueprintjs/select'
import { Fragment } from 'react'
import type { Assignable } from './workspace'

interface AssigneeSelectProps {
  id?: string
  value: string[]
  people: Assignable[]
  onChange: (assigneeIds: string[]) => void
}

type Option = { id: string; label: string; kind: 'person' | 'former' | 'clear' }

const avatar = <span className="task-avatar" aria-hidden="true"><Icon icon="person" size={12} /></span>

/** Picks any number of the project's people. The menu stays open while toggling. */
export function AssigneeSelect({ id, value, people, onChange }: AssigneeSelectProps) {
  const name = (userId: string) => people.find((person) => person.id === userId)?.username
  const label = value.length === 0
    ? 'Unassigned'
    : value.map((userId) => (name(userId) ? '@' + name(userId) : 'Former member')).join(', ')
  const options: Option[] = [
    ...people.map((person) => ({ id: person.id, label: person.username, kind: 'person' as const })),
    // Keep showing someone who has since left, rather than silently dropping them.
    ...value.filter((userId) => !name(userId)).map((userId) => ({ id: userId, label: 'Former member', kind: 'former' as const })),
    ...(value.length ? [{ id: 'clear', label: 'Clear assignees', kind: 'clear' as const }] : []),
  ]

  function select(option: Option) {
    if (option.kind === 'clear') onChange([])
    else onChange(value.includes(option.id) ? value.filter((entry) => entry !== option.id) : [...value, option.id])
  }

  return (
    <Select<Option>
      items={options}
      filterable={false}
      className="dropdown"
      popoverProps={{ placement: 'bottom-start' }}
      onItemSelect={select}
      itemRenderer={(option, { handleClick, handleFocus, modifiers }) => (
        <MenuItem
          key={option.id}
          active={modifiers.active}
          icon={option.kind === 'clear' ? 'cross' : option.kind === 'person' ? avatar : undefined}
          text={option.label}
          roleStructure={option.kind === 'clear' ? 'menuitem' : 'listoption'}
          selected={option.kind === 'clear' ? undefined : value.includes(option.id)}
          shouldDismissPopover={option.kind === 'clear'}
          onClick={handleClick}
          onFocus={handleFocus}
        />
      )}
      itemListRenderer={({ items, itemsParentRef, renderItem }) => (
        <Menu ulRef={itemsParentRef} aria-label="Assignees">
          {people.length === 0 && <MenuItem disabled text="No one to assign yet" />}
          {items.map((option, index) => (
            <Fragment key={option.id}>
              {option.kind === 'clear' && <MenuDivider />}
              {renderItem(option, index)}
            </Fragment>
          ))}
        </Menu>
      )}
    >
      <Button
        id={id}
        variant="minimal"
        alignText="start"
        className={value.length ? undefined : 'is-empty'}
        icon={value.length ? avatar : undefined}
        endIcon="caret-down"
        text={label}
      />
    </Select>
  )
}
