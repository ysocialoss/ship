import type { IconName } from '@blueprintjs/core'
import type { ColumnColor } from './boardColumns'

/** How urgent a work item is. Same values as Plane's priorities (Plane's "none" imports as low). New items start at low. */
export type Urgency = 'low' | 'medium' | 'high' | 'urgent'

export interface UrgencyInfo {
  value: Urgency
  label: string
  icon: IconName
  /** Reuses the column colors (`column-color-<color>` in App.css). */
  color: ColumnColor
}

/** Most urgent first, the order the picker shows them in. */
export const urgencies: UrgencyInfo[] = [
  { value: 'urgent', label: 'Urgent', icon: 'warning-sign', color: 'red' },
  { value: 'high', label: 'High', icon: 'double-chevron-up', color: 'orange' },
  { value: 'medium', label: 'Medium', icon: 'chevron-up', color: 'gold' },
  { value: 'low', label: 'Low', icon: 'chevron-down', color: 'blue' },
]

export const urgencyInfo = (value: Urgency): UrgencyInfo =>
  urgencies.find((entry) => entry.value === value) ?? urgencies[urgencies.length - 1]!
