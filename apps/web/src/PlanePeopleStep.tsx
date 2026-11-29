import { Callout, Classes, InputGroup, Switch, Tag } from '@blueprintjs/core'
import { useEffect, useState } from 'react'
import { usersApi } from './api'
import type { PlanePreview } from './api'
import { normalizeUsername, validUsername } from './planeImport'
import type { PersonDraft, PersonState } from './planeImport'

type Person = PlanePreview['people'][number]

/**
 * One row per Plane member: the ship username they become. An existing username links that account
 * (they get an invitation); a free one creates an account with a temporary password.
 */
export function PlanePeopleStep({ people, drafts, me, onChange, onStates }: {
  people: Person[]
  drafts: Record<string, PersonDraft>
  me: string
  onChange: (planeId: string, draft: PersonDraft) => void
  /** Reports each row's state, so the dialog can count new accounts and block invalid names. */
  onStates: (states: Record<string, PersonState>) => void
}) {
  const [states, setStates] = useState<Record<string, PersonState>>({})

  useEffect(() => {
    onStates(states)
  }, [states, onStates])

  const report = (planeId: string, state: PersonState) =>
    setStates((all) => (all[planeId] === state ? all : { ...all, [planeId]: state }))

  const created = Object.values(states).filter((s) => s === 'new').length

  return (
    <>
      <p>
        Choose who each Plane member is in ship. Assignments follow the account you pick.
      </p>
      <div className="plane-people-list">
        {people.map((person) => (
          <PersonRow
            key={person.planeId}
            person={person}
            draft={drafts[person.planeId]!}
            me={me}
            onChange={(draft) => onChange(person.planeId, draft)}
            onState={(state) => report(person.planeId, state)}
          />
        ))}
      </div>
      {created > 0 && (
        <Callout icon="key" className="plane-people-note">
          {created === 1 ? '1 new account' : `${created} new accounts`} will be created with a temporary password.
          You’ll see the passwords when the import finishes. Each person must choose their own password when
          they first sign in.
        </Callout>
      )}
    </>
  )
}

function PersonRow({ person, draft, me, onChange, onState }: {
  person: Person
  draft: PersonDraft
  me: string
  onChange: (draft: PersonDraft) => void
  onState: (state: PersonState) => void
}) {
  const name = normalizeUsername(draft.username)
  const valid = validUsername(draft.username)
  // The preview already knows about the suggested name; anything typed is looked up.
  const known = name === person.username ? (person.exists ? 'existing' : 'new') : null
  const [lookup, setLookup] = useState<{ name: string; exists: boolean } | null>(null)

  useEffect(() => {
    if (!draft.include || !valid || known || name === me) return
    let active = true
    const timer = window.setTimeout(() => {
      usersApi.search(name).then(
        ({ users }) => active && setLookup({ name, exists: users.some((u) => u.username === name) }),
        () => active && setLookup({ name, exists: false }),
      )
    }, 300)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [draft.include, valid, known, name, me])

  const state: PersonState = !draft.include ? 'skip'
    : !valid ? 'invalid'
    : name === me ? 'you'
    : known ?? (lookup?.name === name ? (lookup.exists ? 'existing' : 'new') : 'checking')

  useEffect(() => {
    onState(state)
  }, [state, onState])

  return (
    <div className="plane-person">
      <Switch
        className="plane-person-switch"
        checked={draft.include}
        onChange={() => onChange({ ...draft, include: !draft.include })}
        aria-label={`Import ${person.name}`}
      />
      <div className="plane-person-name">
        <strong>{person.name}</strong>
        {person.email && <span className={Classes.TEXT_MUTED}>{person.email}</span>}
      </div>
      <InputGroup
        className="plane-person-username"
        size="small"
        leftElement={<span className="plane-person-at">@</span>}
        value={draft.username}
        disabled={!draft.include}
        intent={state === 'invalid' ? 'danger' : 'none'}
        aria-label={`Ship username for ${person.name}`}
        onValueChange={(username) => onChange({ ...draft, username })}
      />
      <StateTag state={state} />
    </div>
  )
}

function StateTag({ state }: { state: PersonState }) {
  switch (state) {
    case 'skip':
      return <Tag minimal className="plane-person-tag">Left out</Tag>
    case 'invalid':
      return <Tag minimal intent="danger" className="plane-person-tag">Invalid name</Tag>
    case 'you':
      return <Tag minimal intent="primary" className="plane-person-tag">You</Tag>
    case 'existing':
      return <Tag minimal intent="primary" className="plane-person-tag">Existing</Tag>
    case 'new':
      return <Tag minimal intent="success" className="plane-person-tag">New account</Tag>
    default:
      return <Tag minimal className="plane-person-tag">Checking…</Tag>
  }
}
