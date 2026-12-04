import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, importApi } from './api'
import type { PlaneImportJob, PlanePersonChoice, PlanePreview } from './api'

export interface PlaneImport {
  job: PlaneImportJob | null
  /** Set while the server can't be reached; polling keeps retrying. */
  pollError: string | null
  start: (url: string, token: string, projectIds: string[], comments: boolean, people: PlanePersonChoice[]) => Promise<void>
  cancel: () => Promise<void>
  /** Forgets a finished job, e.g. when the user closes its summary. */
  clear: () => void
}

const errorText = (err: unknown) => (err instanceof ApiError ? err.message : 'Something went wrong. Try again.')

const DISMISSED_KEY = 'ship.dismissedImport'

function isDismissed(jobId: string) {
  try {
    return localStorage.getItem(DISMISSED_KEY) === jobId
  } catch {
    return false
  }
}

function rememberDismissed(jobId: string) {
  try {
    localStorage.setItem(DISMISSED_KEY, jobId)
  } catch {
    // Storage is blocked: the summary just shows again after a reload.
  }
}

/**
 * Owns the Plane import job for the whole app, so it keeps running (and being polled) while the dialog is
 * closed, and picks a running import back up after a reload. Calls onImported as each project lands.
 */
export function usePlaneImport(onImported: () => void): PlaneImport {
  const [job, setJob] = useState<PlaneImportJob | null>(null)
  const [pollError, setPollError] = useState<string | null>(null)
  const seen = useRef(new Set<string>())
  const onImportedRef = useRef(onImported)
  useEffect(() => {
    onImportedRef.current = onImported
  }, [onImported])

  // An import started before a reload is still running on the server.
  useEffect(() => {
    let active = true
    importApi.planeLatest().then(
      ({ job: latest }) => {
        if (!active || !latest) return
        // A finished one only matters while it still holds new accounts' passwords nobody has dismissed.
        if (latest.status !== 'running' && (!latest.accounts.length || isDismissed(latest.id))) return
        for (const p of latest.projects) if (p.shipProjectId) seen.current.add(p.shipProjectId)
        setJob((current) => current ?? latest)
      },
      () => {},
    )
    return () => {
      active = false
    }
  }, [])

  // Refresh the project list whenever a project finishes, not only at the end.
  useEffect(() => {
    if (!job) return
    const fresh = job.projects.filter((p) => p.shipProjectId && !seen.current.has(p.shipProjectId))
    if (!fresh.length) return
    for (const p of fresh) seen.current.add(p.shipProjectId!)
    onImportedRef.current()
  }, [job])

  const jobId = job?.id
  const running = job?.status === 'running'

  // Poll until the job finishes. Network hiccups back off and retry instead of stopping the updates.
  useEffect(() => {
    if (!jobId || !running) return
    let stopped = false
    let delay = 1000
    let timer = 0
    const poll = async () => {
      try {
        const { job: next } = await importApi.planeStatus(jobId)
        if (stopped) return
        setJob(next)
        setPollError(null)
        delay = 1000
        if (next.status !== 'running') return
      } catch (err) {
        if (stopped) return
        if (err instanceof ApiError && err.status === 404) {
          // Jobs live in server memory, so a restart loses them. Saved projects stay.
          setJob((current) => current && {
            ...current,
            status: 'failed',
            cancelling: false,
            error: 'The import stopped because the server restarted. Projects that finished importing are kept.',
          })
          setPollError(null)
          return
        }
        setPollError(err instanceof ApiError ? err.message : 'Lost connection to the server. Retrying…')
        delay = Math.min(delay * 2, 15_000)
      }
      timer = window.setTimeout(() => void poll(), delay)
    }
    timer = window.setTimeout(() => void poll(), delay)
    return () => {
      stopped = true
      window.clearTimeout(timer)
    }
  }, [jobId, running])

  const start = useCallback(async (
    url: string, token: string, projectIds: string[], comments: boolean, people: PlanePersonChoice[],
  ) => {
    const { job: started } = await importApi.planeStart(url, token, projectIds, comments, people)
    setPollError(null)
    setJob(started)
  }, [])

  const cancel = useCallback(async () => {
    if (!jobId) return
    try {
      const { job: next } = await importApi.planeCancel(jobId)
      setJob(next)
    } catch (err) {
      setPollError(errorText(err))
    }
  }, [jobId])

  const clear = useCallback(() => {
    if (jobId && !running) rememberDismissed(jobId)
    setJob((current) => (current?.status === 'running' ? current : null))
    setPollError(null)
  }, [jobId, running])

  return { job, pollError, start, cancel, clear }
}

/** short: for the narrow sidebar card. */
export function jobTitle(job: PlaneImportJob, short = false) {
  if (job.status === 'running') return job.cancelling ? 'Cancelling…' : short ? 'Importing…' : 'Importing from Plane'
  if (job.status === 'cancelled') return 'Import cancelled'
  return job.status === 'done' ? 'Import finished' : 'Import failed'
}

/** "about 3 min left", rounded so it doesn't flicker every second. */
export function etaText(seconds: number | undefined) {
  if (seconds === undefined) return null
  if (seconds < 45) return 'less than a minute left'
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `about ${minutes} min left`
  const hours = Math.floor(minutes / 60)
  return `about ${hours} h ${minutes % 60} min left`
}

// ---------------------------------------------------------------------------
// People step
// ---------------------------------------------------------------------------

type Person = PlanePreview['people'][number]

/** The importer's choice for one Plane member. */
export interface PersonDraft {
  username: string
  include: boolean
}

export type PersonState = 'skip' | 'invalid' | 'you' | 'existing' | 'new' | 'no-account' | 'checking'

/** Same rules as ship's sign-up (apps/api/src/auth/routes.ts). */
export const normalizeUsername = (v: string) => v.trim().normalize('NFKC').toLowerCase()
export const validUsername = (v: string) => {
  const name = normalizeUsername(v)
  return name.length >= 3 && name.length <= 32 && /^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$/.test(name)
}

export function draftsFor(people: Person[]): Record<string, PersonDraft> {
  return Object.fromEntries(people.map((p) => [p.planeId, { username: p.username, include: true }]))
}

export function choicesFrom(people: Person[], drafts: Record<string, PersonDraft>): PlanePersonChoice[] {
  return people.map((p) => {
    const draft = drafts[p.planeId]!
    return { planeId: p.planeId, username: draft.include ? normalizeUsername(draft.username) : null }
  })
}

