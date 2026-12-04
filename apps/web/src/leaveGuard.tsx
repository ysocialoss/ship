import { Alert, Classes } from '@blueprintjs/core'
import { useEffect, useState } from 'react'

/**
 * Asks before doing something that would lose unsaved passwords or codes. Render `alert` and wrap the
 * action in `guard`. With `onReload`, the browser also asks before a reload.
 */
export function useLeaveGuard(unsaved: boolean, message: string, { onReload = false } = {}) {
  const [pending, setPending] = useState<(() => void) | null>(null)

  useEffect(() => {
    if (!unsaved || !onReload) return
    const ask = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', ask)
    return () => window.removeEventListener('beforeunload', ask)
  }, [unsaved, onReload])

  function guard(action: () => void) {
    if (unsaved) setPending(() => action)
    else action()
  }

  const alert = (
    <Alert
      isOpen={pending !== null}
      icon="warning-sign"
      intent="danger"
      confirmButtonText="Leave anyway"
      cancelButtonText="Go back and save"
      // It opens outside the app's element, so it needs the theme passed on.
      className={document.querySelector('.app-shell.bp6-dark') ? Classes.DARK : undefined}
      canEscapeKeyCancel
      onCancel={() => setPending(null)}
      onConfirm={() => {
        setPending(null)
        pending?.()
      }}
    >
      <p>{message}</p>
    </Alert>
  )
  return { guard, alert }
}

export const unsavedPasswords = 'Some temporary passwords are not downloaded or copied yet. If you leave, you can’t see them again.'
export const unsavedCodes = 'Your recovery codes are not downloaded or copied yet. If you leave, you can’t see them again.'
