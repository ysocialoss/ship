import { useSyncExternalStore } from 'react'

/** Passwords and recovery codes that were downloaded or copied in this tab, so leaving needs no warning. */
let saved: ReadonlySet<string> = new Set()
const listeners = new Set<() => void>()

function subscribe(onChange: () => void) {
  listeners.add(onChange)
  return () => listeners.delete(onChange)
}

export function markSaved(...keys: string[]) {
  saved = new Set([...saved, ...keys])
  for (const listener of listeners) listener()
}

export const useSaved = () => useSyncExternalStore(subscribe, () => saved)
