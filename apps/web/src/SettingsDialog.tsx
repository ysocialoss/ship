import { Dialog, DialogBody, H4 } from '@blueprintjs/core'
import type { WorkspaceSettings } from './api'
import { unsavedPasswords, useLeaveGuard } from './leaveGuard'
import { ResetPasswordForm } from './ResetPasswordForm'
import { TeammatesForm } from './setup/TeammatesForm'
import { useTeammates } from './setup/teammates'
import { WorkspaceForm } from './setup/WorkspaceForm'

/** The admin's settings: the workspace, new accounts and lost passwords. */
export function SettingsDialog({ isOpen, onClose, settings, onSettingsChange }: {
  isOpen: boolean
  onClose: () => void
  settings: WorkspaceSettings
  onSettingsChange: (settings: WorkspaceSettings) => void
}) {
  const teammates = useTeammates()
  const leave = useLeaveGuard(teammates.unsaved, unsavedPasswords, { onReload: true })

  function close() {
    teammates.clear()
    onClose()
  }

  return (
    <>
      <Dialog isOpen={isOpen} onClose={() => leave.guard(close)} title="Workspace settings" usePortal={false}>
        <DialogBody>
          <WorkspaceForm settings={settings} submitText="Save" onSaved={onSettingsChange} />
          <H4 className="setup-subheading">Reset a password</H4>
          <ResetPasswordForm onReset={teammates.add} />
          <H4 className="setup-subheading">Add people</H4>
          <TeammatesForm teammates={teammates} />
        </DialogBody>
      </Dialog>
      {leave.alert}
    </>
  )
}
