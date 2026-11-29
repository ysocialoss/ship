import { Button, MenuItem } from '@blueprintjs/core'
import type { IconName } from '@blueprintjs/core'
import type { ReactElement } from 'react'
import { Select } from '@blueprintjs/select'

export interface DropdownOption<T extends string> {
  value: T
  label: string
  icon?: IconName | ReactElement
}

interface DropdownProps<T extends string> {
  value: T
  options: DropdownOption<T>[]
  onChange: (value: T) => void
  id?: string
  'aria-label'?: string
  fill?: boolean
  minimal?: boolean
  className?: string
}

/** Blueprint Select (non-native dropdown) with a simple button target. */
export function Dropdown<T extends string>({ value, options, onChange, id, fill, minimal, className, ...rest }: DropdownProps<T>) {
  const current = options.find((option) => option.value === value)

  return (
    <Select<DropdownOption<T>>
      items={options}
      filterable={false}
      className={[fill ? undefined : 'dropdown', className].filter(Boolean).join(' ') || undefined}
      fill={fill}
      popoverProps={{ matchTargetWidth: fill, placement: 'bottom-start' }}
      itemRenderer={(option, { handleClick, handleFocus, modifiers }) => (
        <MenuItem
          key={option.value}
          active={modifiers.active}
          text={option.label}
          icon={option.icon}
          roleStructure="listoption"
          selected={option.value === value}
          onClick={handleClick}
          onFocus={handleFocus}
        />
      )}
      onItemSelect={(option) => onChange(option.value)}
    >
      <Button
        id={id}
        aria-label={rest['aria-label']}
        variant={minimal ? 'minimal' : 'outlined'}
        fill={fill}
        alignText="start"
        icon={current?.icon}
        endIcon="caret-down"
        text={current?.label ?? ''}
      />
    </Select>
  )
}
