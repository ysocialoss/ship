import { useState } from 'react'
import type { FormEvent } from 'react'
import { ApiError, importApi } from './api'
import type { PlanePreview } from './api'
import { choicesFrom, draftsFor } from './planeImport'
import type { PersonDraft, PersonState, PlaneImport } from './planeImport'

const errorText = (err: unknown) => (err instanceof ApiError ? err.message : 'Something went wrong. Try again.')

/** The form's state. Kept outside the view so it survives closing and reopening the dialog. */
export function usePlaneImportForm(planeImport: PlaneImport) {
  const [url, setUrl] = useState('')
  const [token, setToken] = useState('')
  const [preview, setPreview] = useState<PlanePreview | null>(null)
  const [chosen, setChosen] = useState<Set<string>>(new Set())
  const [comments, setComments] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [peopleStep, setPeopleStep] = useState(false)
  const [drafts, setDrafts] = useState<Record<string, PersonDraft>>({})
  const [personStates, setPersonStates] = useState<Record<string, PersonState>>({})
  const { job } = planeImport
  const peopleBlocked = Object.values(personStates).some((s) => s === 'invalid' || s === 'checking')

  function reset() {
    setPreview(null)
    setError(null)
    setChosen(new Set())
    setPeopleStep(false)
    setDrafts({})
    setPersonStates({})
    // The token is only needed for this one import; don't keep it around.
    setToken('')
  }

  /** Closing never stops a running import; a finished one is dismissed. */
  function dismiss() {
    if (job?.status === 'running') return
    planeImport.clear()
    if (job) reset()
  }

  async function connect(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const result = await importApi.planePreview(url, token)
      setPreview(result)
      setChosen(new Set(result.projects.filter((p) => !p.alreadyInShip).map((p) => p.id)))
      setDrafts(draftsFor(result.people))
      setPersonStates({})
      setPeopleStep(false)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  async function start() {
    setBusy(true)
    setError(null)
    try {
      const people = preview ? choicesFrom(preview.people, drafts) : []
      await planeImport.start(url, token, [...chosen], comments, people)
      // The server holds the token for the job; the form doesn't need it any more.
      setToken('')
      setPreview(null)
      setPeopleStep(false)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  const toggle = (id: string) =>
    setChosen((set) => {
      const next = new Set(set)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  return {
    url, setUrl, token, setToken, preview, setPreview, chosen, toggle, comments, setComments, busy, error,
    peopleStep, setPeopleStep, drafts, setDrafts, setPersonStates, peopleBlocked, connect, start, dismiss,
  }
}
