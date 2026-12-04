import { useCallback, useState } from 'react'
import { accountKey, type CreatedAccount } from '../accountFiles'
import { useSaved } from '../savedSecrets'

/** Kept outside the form, so leaving the form loses neither passwords nor typed names. */
export function useTeammates() {
  const [accounts, setAccounts] = useState<CreatedAccount[]>([])
  const [text, setText] = useState('')
  const saved = useSaved()
  /** A newer password for the same person replaces the old one. */
  const add = useCallback((account: CreatedAccount) =>
    setAccounts((all) => [...all.filter((a) => a.username !== account.username), account]), [])
  const clear = useCallback(() => {
    setAccounts([])
    setText('')
  }, [])
  return { accounts, add, clear, text, setText, unsaved: accounts.some((a) => !saved.has(accountKey(a))) }
}

export type Teammates = ReturnType<typeof useTeammates>
