import type { BoardColumn } from './boardColumns'
import type { Task } from './workspace'

/**
 * How far along a work item is, from 0 to 1. The last column always means done. Before that, each
 * column is an equal step, and ticked checklist items move it through its column's step. So a
 * work item never reaches 1 before it is in the last column.
 */
export function taskProgress(task: Task, columns: BoardColumn[]): number {
  const index = columns.findIndex((column) => column.id === task.columnId)
  if (index < 0) return 0
  if (index === columns.length - 1) return 1
  const ticked = task.checklist.length
    ? task.checklist.filter((item) => item.done).length / task.checklist.length
    : 0
  return (index + ticked) / columns.length
}

/** The average of the work items as a whole percentage; 100 only when all are done, 0 when there are none. */
export function progressPercent(tasks: Task[], columns: BoardColumn[]): number {
  if (!tasks.length) return 0
  const total = tasks.reduce((sum, task) => sum + taskProgress(task, columns), 0)
  // The tiny nudge keeps float error from turning an exact 60 into 59.
  return Math.floor((total / tasks.length) * 100 + 1e-9)
}
