import { Card, Classes } from '@blueprintjs/core'
import { type ReactNode, useSyncExternalStore } from 'react'
import { darkPreference } from '../media'
import '../App.css'

const stepTitles = ['Account', 'Workspace', 'Two-factor', 'Projects', 'Teammates', 'Finish']

/** The frame around every setup screen. `current` counts from 0; leave it out to hide the step list. */
export function SetupShell({ current, children }: { current?: number; children: ReactNode }) {
  const darkMode = useSyncExternalStore(darkPreference.subscribe, darkPreference.getSnapshot)
  return (
    <div className={darkMode ? `auth-page setup-page app-shell ${Classes.DARK}` : 'auth-page setup-page app-shell'}>
      <Card className="auth-card setup-card">
        <div className="auth-brand">
          <span className="ship-logo ship-logo-lg" aria-hidden="true" />
          <span>Ship</span>
        </div>
        {current !== undefined && (
          <p className="setup-progress" role="status">Step {current + 1} of {stepTitles.length}: {stepTitles[current]}</p>
        )}
        {current !== undefined && (
          <ol className="setup-steps" aria-label="Setup steps">
            {stepTitles.map((title, index) => (
              <li
                key={title}
                className={index < current ? 'setup-step-done' : undefined}
                aria-current={index === current ? 'step' : undefined}
              >
                {title}
              </li>
            ))}
          </ol>
        )}
        {children}
      </Card>
    </div>
  )
}
