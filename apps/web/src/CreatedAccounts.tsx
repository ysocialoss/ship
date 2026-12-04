import { Button, Callout, Classes } from '@blueprintjs/core'
import { type MouseEvent, useState } from 'react'
import { accountKey, accountsText, accountText, copyText, downloadText, type CreatedAccount } from './accountFiles'
import { markSaved, useSaved } from './savedSecrets'

/** New accounts with their temporary passwords, to hand on. */
export function CreatedAccounts({ accounts, note }: { accounts: CreatedAccount[]; note: string }) {
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null)
  const saved = useSaved()
  const named = accounts.some((a) => a.planeName)
  const savedCount = accounts.filter((a) => saved.has(accountKey(a))).length
  const site = window.location.origin

  async function copy(event: MouseEvent<HTMLElement>) {
    const near = event.currentTarget.parentElement!
    const ok = await copyText(accountsText(accounts, site), near)
    if (ok) markSaved(...accounts.map(accountKey))
    setCopied(ok ? 'yes' : 'failed')
    if (ok) window.setTimeout(() => setCopied(null), 2000)
  }

  function download(filename: string, text: string, list: CreatedAccount[]) {
    downloadText(filename, text)
    markSaved(...list.map(accountKey))
  }

  return (
    <Callout icon="key" className="plane-accounts" title={`Temporary passwords: ${savedCount} of ${accounts.length} saved`}>
      <p>
        Send each person their username and temporary password. They must choose their own password when
        they first sign in. {note}
      </p>
      <div className="plane-accounts-scroll">
        <table className={Classes.HTML_TABLE + ' ' + Classes.COMPACT + ' plane-accounts-table'}>
          <thead>
            <tr>{named && <th>Plane member</th>}<th>Username</th><th>Temporary password</th><th aria-label="Download" /></tr>
          </thead>
          <tbody>
            {accounts.map((a) => (
              <tr key={a.username}>
                {named && <td>{a.planeName}</td>}
                <td>@{a.username}</td>
                <td><code>{a.password}</code></td>
                <td>
                  <Button
                    size="small"
                    variant="minimal"
                    icon={saved.has(accountKey(a)) ? 'tick' : 'download'}
                    intent={saved.has(accountKey(a)) ? 'success' : 'none'}
                    aria-label={`Download @${a.username}’s sign-in details${saved.has(accountKey(a)) ? ' again (already saved)' : ''}`}
                    title={saved.has(accountKey(a)) ? 'Saved. Download again' : 'Download as .txt'}
                    onClick={() => download(`ship-${a.username}.txt`, accountText(a, site), [a])}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="plane-accounts-actions">
        <Button
          size="small"
          icon="download"
          text="Download all"
          onClick={() => download('ship-accounts.txt', accountsText(accounts, site), accounts)}
        />
        <Button size="small" icon={copied === 'yes' ? 'tick' : 'duplicate'} onClick={(event) => void copy(event)}>
          {copied === 'yes' ? 'Copied' : 'Copy all'}
        </Button>
      </div>
      {copied === 'failed' && <p className="plane-import-error" role="alert">Your browser blocked copying. Download the file instead.</p>}
    </Callout>
  )
}
