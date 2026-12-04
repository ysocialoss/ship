import { Button, Callout, Classes, H3 } from '@blueprintjs/core'
import { useEffect, useRef, useState } from 'react'
import { ApiError, setupApi, type SetupStatus, type SetupStep, type User, type WorkspaceSettings } from '../api'
import { usePlaneImport } from '../planeImport'
import { CreatedAccounts } from '../CreatedAccounts'
import { unsavedCodes as unsavedCodesText, unsavedPasswords, useLeaveGuard } from '../leaveGuard'
import { TwoFactorSettings } from '../TwoFactorSettings'
import { ProjectsStep } from './ProjectsStep'
import { SetupShell } from './SetupShell'
import { TeammatesForm } from './TeammatesForm'
import { useTeammates } from './teammates'
import { WorkspaceForm } from './WorkspaceForm'

const steps: SetupStep[] = ['workspace', 'two-factor', 'projects', 'teammates', 'finish']
const titles: Record<SetupStep, string> = {
  workspace: 'Your workspace',
  'two-factor': 'Secure your account',
  projects: 'Your projects',
  teammates: 'Your teammates',
  finish: 'Ship is ready',
}

const noop = () => {}

/** Steps 2 to 6, for the signed-in admin. The step is saved on the server, so a reload resumes there. */
export function SetupPage({ user, status, onUserChange, onTwoFactorClose, onSettingsChange, onStale, onFinished }: {
  user: User
  status: SetupStatus
  onUserChange: (user: User) => void
  /** Two-factor was turned on or skipped. */
  onTwoFactorClose: () => void
  onSettingsChange: (settings: WorkspaceSettings) => void
  /** Setup was finished elsewhere, or the session ended: check again what to show. */
  onStale: () => void
  onFinished: () => void
}) {
  const [step, setStep] = useState<SetupStep>(status.step ?? 'workspace')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const teammates = useTeammates()
  const [addFirst, setAddFirst] = useState(false)
  const [unsavedCodes, setUnsavedCodes] = useState(false)
  const [ownBack, setOwnBack] = useState(false)
  const leaveCodes = useLeaveGuard(unsavedCodes, unsavedCodesText)
  const leavePasswords = useLeaveGuard(teammates.unsaved, unsavedPasswords, { onReload: true })
  const heading = useRef<HTMLHeadingElement>(null)
  const planeImport = usePlaneImport(noop)
  const index = steps.indexOf(step)

  // Each step starts at the top, with the focus on its heading unless it focuses a field itself.
  useEffect(() => {
    const card = heading.current?.closest('.setup-card')
    if (!card) return
    card.scrollTop = 0
    if (!(document.activeElement instanceof HTMLInputElement && card.contains(document.activeElement))) {
      heading.current?.focus({ preventScroll: true })
    }
  }, [step])

  function fail(err: unknown) {
    if (err instanceof ApiError && (err.status === 409 || err.status === 401)) onStale()
    else setError(err instanceof ApiError ? err.message : 'Could not reach the server')
  }

  function move(by: 1 | -1) {
    const next = steps[index + by]
    if (!next) return
    setError(null)
    setAddFirst(false)
    setStep(next)
    // Only affects where a reload resumes.
    setupApi.saveStep(next).catch(fail)
  }
  const next = () => move(1)

  async function finish() {
    setBusy(true)
    setError(null)
    try {
      await setupApi.complete()
      onFinished()
    } catch (err) {
      setBusy(false)
      fail(err)
    }
  }

  const skip = <Button variant="minimal" text="Skip" onClick={next} />

  return (
    <SetupShell current={index + 1}>
      {index > 0 && !ownBack && (
        <Button className="setup-back" variant="minimal" size="small" icon="arrow-left" text="Previous step" onClick={() => leaveCodes.guard(() => move(-1))} />
      )}
      <H3 ref={heading} tabIndex={-1} className="setup-heading">{titles[step]}</H3>
      {error && <Callout className="setup-error" intent="danger" role="alert">{error}</Callout>}
      {step === 'workspace' && (
        <WorkspaceForm
          settings={status}
          submitText="Continue"
          onSaved={(settings) => {
            onSettingsChange(settings)
            next()
          }}
          actions={skip}
        />
      )}
      {step === 'two-factor' && (
        <TwoFactorStep
          user={user}
          onUserChange={onUserChange}
          onUnsavedCodes={setUnsavedCodes}
          onOwnBack={setOwnBack}
          onNext={() => {
            onTwoFactorClose()
            next()
          }}
        />
      )}
      {step === 'projects' && <ProjectsStep planeImport={planeImport} me={user.username} onNext={next} onOwnBack={setOwnBack} />}
      {step === 'teammates' && (
        <>
          <p className={Classes.TEXT_MUTED}>
            Each person gets a temporary password to change when they first sign in. Share projects with them afterwards.
          </p>
          <TeammatesForm teammates={teammates} />
          {addFirst && teammates.text.trim() && (
            <Callout className="setup-error" intent="warning" role="alert">
              You typed names that are not added yet. Choose Add, or clear the box.
            </Callout>
          )}
          <div className="tfa-actions">
            <Button
              intent={teammates.accounts.length ? 'primary' : 'none'}
              text={teammates.accounts.length || teammates.text.trim() ? 'Continue' : 'Skip'}
              onClick={() => (teammates.text.trim() ? setAddFirst(true) : next())}
            />
          </div>
        </>
      )}
      {step === 'finish' && (
        <>
          <ul className="setup-summary">
            <li>Workspace: <strong>{status.workspaceName}</strong></li>
            <li>Admin: <strong>@{user.username}</strong></li>
            <li>Registration: {status.registrationOpen ? 'open to anyone' : 'closed, you create accounts'}</li>
            <li>Two-factor sign-in: {user.totpEnabled ? 'on' : 'off'}</li>
            {planeImport.job?.status === 'running' && <li>The Plane import keeps running in the background.</li>}
            {!!planeImport.job?.accounts.length && <li>The new accounts’ passwords are in the import summary in the sidebar.</li>}
          </ul>
          {teammates.accounts.length > 0 && (
            <CreatedAccounts accounts={teammates.accounts} note="Download or copy the passwords now: they won’t be shown again." />
          )}
          <div className="tfa-actions">
            <Button intent="primary" text="Open Ship" loading={busy} onClick={() => leavePasswords.guard(() => void finish())} fill />
          </div>
        </>
      )}
      {leaveCodes.alert}
      {leavePasswords.alert}
    </SetupShell>
  )
}

function TwoFactorStep({ user, onUserChange, onNext, onUnsavedCodes, onOwnBack }: {
  user: User
  onUserChange: (user: User) => void
  onNext: () => void
  onUnsavedCodes: (unsaved: boolean) => void
  onOwnBack: (shown: boolean) => void
}) {
  // Decided on arrival: turning it on must not hide the recovery codes that come next.
  const [alreadyOn] = useState(user.totpEnabled)
  if (alreadyOn) {
    return (
      <>
        <p>Two-factor sign-in is on. If you didn’t save your recovery codes, make new ones in your profile after setup.</p>
        <div className="tfa-actions">
          <Button intent="primary" text="Continue" onClick={onNext} />
        </div>
      </>
    )
  }
  return (
    <>
      <p className={Classes.TEXT_MUTED}>
        Add a second step to sign-in with an authenticator app. Enter your password to begin.
      </p>
      <TwoFactorSettings
        user={user}
        onUserChange={onUserChange}
        startSetup
        onClose={onNext}
        onUnsavedCodes={onUnsavedCodes}
        onOwnBack={onOwnBack}
      />
    </>
  )
}
