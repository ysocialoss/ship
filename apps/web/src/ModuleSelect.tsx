import { Button, Menu, MenuDivider, MenuItem } from '@blueprintjs/core'
import { Select } from '@blueprintjs/select'
import { Fragment } from 'react'
import type { Module } from './workspace'

interface ModuleSelectProps {
  id?: string
  value: string[]
  modules: Module[]
  onChange: (moduleIds: string[]) => void
}

type Option = { id: string; label: string; kind: 'module' | 'clear' }

/** Picks any number of the project's modules. The menu stays open while toggling. */
export function ModuleSelect({ id, value, modules, onChange }: ModuleSelectProps) {
  const chosen = modules.filter((module) => value.includes(module.id))
  const options: Option[] = [
    ...modules.map((module) => ({ id: module.id, label: module.name, kind: 'module' as const })),
    ...(value.length ? [{ id: 'clear', label: 'Clear modules', kind: 'clear' as const }] : []),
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
          icon={option.kind === 'clear' ? 'cross' : 'cube'}
          text={option.label}
          roleStructure={option.kind === 'clear' ? 'menuitem' : 'listoption'}
          selected={option.kind === 'clear' ? undefined : value.includes(option.id)}
          shouldDismissPopover={option.kind === 'clear'}
          onClick={handleClick}
          onFocus={handleFocus}
        />
      )}
      itemListRenderer={({ items, itemsParentRef, renderItem }) => (
        <Menu ulRef={itemsParentRef} aria-label="Modules">
          {modules.length === 0 && <MenuItem disabled text="No modules yet" />}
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
        className={chosen.length ? undefined : 'is-empty'}
        icon={chosen.length ? 'cube' : undefined}
        endIcon="caret-down"
        text={chosen.length ? chosen.map(({ name }) => name).join(', ') : 'No modules'}
      />
    </Select>
  )
}
