import type { IconName } from '@blueprintjs/core'

export type ColumnColor = 'gray' | 'red' | 'rose' | 'orange' | 'gold' | 'green' | 'teal' | 'blue' | 'indigo' | 'violet'

/** A column ("holder") on the Work Items board. Each project has its own, in order. */
export interface BoardColumn {
  id: string
  title: string
  /** Styled by the `column-color-<color>` class in App.css. */
  color: ColumnColor
  /** Chosen icon, or null for none. */
  icon: string | null
}

export const columnColors: { color: ColumnColor; label: string }[] = [
  { color: 'gray', label: 'Gray' },
  { color: 'red', label: 'Red' },
  { color: 'rose', label: 'Pink' },
  { color: 'orange', label: 'Orange' },
  { color: 'gold', label: 'Yellow' },
  { color: 'green', label: 'Green' },
  { color: 'teal', label: 'Teal' },
  { color: 'blue', label: 'Blue' },
  { color: 'indigo', label: 'Indigo' },
  { color: 'violet', label: 'Purple' },
]

export const colorClass = (color: ColumnColor) => 'column-color-' + color

/** The icon on a column's card tags: its own, or a plain circle. */
export const iconFor = (column: BoardColumn): IconName => (column.icon as IconName | null) ?? 'circle'

/** Icons offered in the column icon picker. */
export const columnIconChoices: IconName[] = [
  'circle', 'dot', 'square', 'tick', 'tick-circle', 'cross', 'ban-circle', 'error', 'warning-sign', 'issue',
  'help', 'info-sign', 'endorsed', 'flag', 'star', 'bookmark', 'pin', 'tag', 'badge', 'crown',
  'time', 'stopwatch', 'calendar', 'pause', 'play', 'refresh', 'pulse', 'target', 'rocket', 'trending-up',
  'eye-open', 'search', 'edit', 'lightbulb', 'learning', 'lab-test', 'build', 'wrench', 'cog', 'code',
  'bug', 'git-branch', 'git-merge', 'database', 'cloud', 'desktop', 'mobile-phone', 'layers', 'cube', 'asterisk',
  'inbox', 'archive', 'folder-close', 'document', 'clipboard', 'envelope', 'send-message', 'chat', 'phone', 'camera',
  'people', 'person', 'new-person', 'hand', 'heart', 'thumbs-up', 'lock', 'shield', 'home', 'map-marker',
  'globe', 'chart', 'dashboard', 'dollar', 'shopping-cart', 'briefcase', 'music', 'snowflake', 'moon', 'pivot',
]
