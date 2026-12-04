export interface CreatedAccount {
  /** Who this was in Plane; left out for accounts added by hand. */
  planeName?: string
  username: string
  password: string
}

/** Ready to send to the person. */
export function accountText({ planeName, username, password }: CreatedAccount, site: string) {
  return [
    `Your Ship account${planeName ? ` (${planeName} in Plane)` : ''}`,
    '',
    `Address: ${site}`,
    `Username: ${username}`,
    `Temporary password: ${password}`,
    '',
    'Sign in at the address above. You will be asked to choose your own password.',
  ].join('\n') + '\n'
}

export const accountsText = (accounts: CreatedAccount[], site: string) =>
  accounts.map((a) => accountText(a, site)).join('\n----------------------------------------\n\n')

/** Identifies an account's password, to remember whether it was saved. */
export const accountKey = (a: CreatedAccount) => `${a.username}:${a.password}`

/** Saves text as a file on the user's computer. */
export function downloadText(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  // Some browsers read the file only after the click returns.
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/**
 * Copies text and says whether it worked. Browsers offer the clipboard API only over HTTPS, so plain
 * http:// falls back to copying a selection. `near` must be inside any open dialog, which keeps the focus.
 */
export async function copyText(text: string, near: Element): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const active = document.activeElement
    const area = document.createElement('textarea')
    area.value = text
    area.style.cssText = 'position:fixed;top:0;left:0;opacity:0'
    near.append(area)
    area.focus()
    area.select()
    try {
      return document.execCommand('copy')
    } catch {
      return false
    } finally {
      area.remove()
      if (active instanceof HTMLElement) active.focus()
    }
  }
}
