import { Dialog } from '@blueprintjs/core'
import { accountKey } from './accountFiles'
import { unsavedPasswords, useLeaveGuard } from './leaveGuard'
import { useSaved } from './savedSecrets'
import type { PlaneImport } from './planeImport'
import { PlaneImportFlow } from './PlaneImportFlow'
import { usePlaneImportForm } from './planeImportForm'

interface PlaneImportDialogProps {
  isOpen: boolean
  onClose: () => void
  /** The app-wide import, which keeps running while this dialog is closed. */
  planeImport: PlaneImport
  me: string
}

export function PlaneImportDialog({ isOpen, onClose, planeImport, me }: PlaneImportDialogProps) {
  const form = usePlaneImportForm(planeImport)

  const { job } = planeImport
  const saved = useSaved()
  const leave = useLeaveGuard(
    !!job && job.status !== 'running' && job.accounts.some((a) => !saved.has(accountKey(a))), unsavedPasswords,
  )

  function close() {
    form.dismiss()
    onClose()
  }

  return (
    <>
      <Dialog
        isOpen={isOpen}
        onClose={() => leave.guard(close)}
        title="Import from Plane"
        icon="import"
        usePortal={false}
        className="plane-import-dialog"
      >
        <PlaneImportFlow form={form} planeImport={planeImport} me={me} onClose={onClose} />
      </Dialog>
      {leave.alert}
    </>
  )
}
