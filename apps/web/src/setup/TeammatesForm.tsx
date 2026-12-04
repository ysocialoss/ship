import { Button, Callout, FormGroup, TextArea } from '@blueprintjs/core'
import { type FormEvent, useState } from 'react'
import { ApiError, usersApi } from '../api'
import { CreatedAccounts } from '../CreatedAccounts'
import { validUsername } from '../planeImport'
import type { Teammates } from './teammates'
import { splitUsernames } from './usernames'

/** Creates accounts from one or more usernames and lists their temporary passwords. */
export function TeammatesForm({ teammates }: { teammates: Teammates }) {
  const { accounts, add, text, setText } = teammates
  const [busy, setBusy] = useState(false)
  const [problems, setProblems] = useState<string[]>([])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    const names = splitUsernames(text)
    if (!names.length) return setProblems(['Type at least one username.'])
    setBusy(true)
    const failed: string[] = []
    const messages: string[] = []
    for (const name of names) {
      try {
        if (!validUsername(name)) throw new ApiError(400, `@${name}: use 3 to 32 letters, numbers, dots, dashes or underscores. Start and end with a letter or number.`)
        add((await usersApi.create(name)).account)
      } catch (err) {
        failed.push(name)
        messages.push(err instanceof ApiError ? err.message : `@${name}: could not reach the server`)
      }
    }
    // Names that failed stay in the box to fix.
    setText(failed.join('\n'))
    setProblems([...new Set(messages)])
    setBusy(false)
  }

  return (
    <>
      <form className="auth-form" onSubmit={(event) => void submit(event)}>
        <FormGroup
          label="Usernames"
          labelFor="teammate-usernames"
          helperText="One or many: separate them with spaces, commas or new lines."
        >
          <TextArea
            id="teammate-usernames"
            fill
            rows={3}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            disabled={busy}
            value={text}
            onChange={(event) => {
              setText(event.currentTarget.value)
              setProblems([])
            }}
          />
        </FormGroup>
        {problems.length > 0 && (
          <Callout intent="danger" role="alert">{problems.map((problem) => <div key={problem}>{problem}</div>)}</Callout>
        )}
        <div className="teammates-add">
          <Button type="submit" icon="plus" text="Add" loading={busy} />
        </div>
      </form>
      {accounts.length > 0 && (
        <CreatedAccounts accounts={accounts} note="Download or copy the passwords now: they won’t be shown again." />
      )}
    </>
  )
}
