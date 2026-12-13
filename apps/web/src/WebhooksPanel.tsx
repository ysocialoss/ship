import { Alert, Button, Callout, Card, Checkbox, Classes, FormGroup, H4, InputGroup, Spinner, Switch, Tag } from '@blueprintjs/core'
import { type FormEvent, useCallback, useEffect, useState } from 'react'
import { ApiError, type Webhook, type WebhookEventName, webhooksApi } from './api'

const eventGroups: { title: string; events: { id: WebhookEventName; label: string }[] }[] = [
  {
    title: 'Work items',
    events: [
      { id: 'task.created', label: 'Created' },
      { id: 'task.moved', label: 'Moved to another column' },
      { id: 'task.assigned', label: 'Assigned' },
      { id: 'task.updated', label: 'Edited' },
      { id: 'task.deleted', label: 'Deleted' },
    ],
  },
  {
    title: 'Projects',
    events: [
      { id: 'project.created', label: 'Created or imported' },
      { id: 'project.updated', label: 'Edited' },
      { id: 'project.deleted', label: 'Deleted' },
    ],
  },
  {
    title: 'Intake and people',
    events: [
      { id: 'intake.created', label: 'Intake item added' },
      { id: 'member.invited', label: 'Someone is invited' },
      { id: 'member.joined', label: 'Someone joins' },
    ],
  },
]
const allEvents = eventGroups.flatMap((group) => group.events.map((event) => event.id))
/** Edits are frequent, so a new webhook leaves them out. */
const defaultEvents = allEvents.filter((id) => id !== 'task.updated' && id !== 'project.updated')

const errorText = (err: unknown) => (err instanceof ApiError ? err.message : 'Could not reach the server')
const titleOf = (hook: Webhook) => hook.name || (hook.discord ? 'Discord' : (hook.urlHint ?? 'Webhook'))

/** The admin's list of addresses that are told what happens in the workspace. */
export function WebhooksPanel() {
  const [hooks, setHooks] = useState<Webhook[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  /** The id being edited, 'new', or null when no form is open. */
  const [editing, setEditing] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null)
  const [removing, setRemoving] = useState<Webhook | null>(null)

  const load = useCallback(
    () =>
      webhooksApi.list().then(
        (r) => {
          setHooks(r.webhooks)
          setLoadError(null)
        },
        (err: unknown) => setLoadError(errorText(err)),
      ),
    [],
  )

  useEffect(() => {
    void load()
  }, [load])

  async function run(hook: Webhook, action: () => Promise<unknown>, done?: string) {
    setBusy(hook.id)
    setNotice(null)
    try {
      await action()
      if (done) setNotice({ ok: true, text: done })
    } catch (err) {
      setNotice({ ok: false, text: errorText(err) })
    }
    await load()
    setBusy(null)
  }

  function saved() {
    setEditing(null)
    setNotice(null)
    void load()
  }

  if (loadError) {
    return (
      <Callout intent="danger" role="alert" className="admin-error">
        {loadError} <Button size="small" variant="minimal" text="Try again" onClick={() => void load()} />
      </Callout>
    )
  }
  if (hooks === null) return <Spinner size={24} className="admin-spinner" />

  return (
    <div className="admin-webhooks">
      <p className={Classes.TEXT_MUTED}>
        Post to a Discord channel or another service when something happens. This covers every project in the
        workspace, so names of private projects and their work items are sent too.
      </p>
      {notice && <Callout compact intent={notice.ok ? 'success' : 'danger'} role={notice.ok ? 'status' : 'alert'}>{notice.text}</Callout>}

      {hooks.map((hook) =>
        editing === hook.id ? (
          <WebhookForm key={hook.id} hook={hook} onSaved={saved} onCancel={() => setEditing(null)} />
        ) : (
          <Card key={hook.id} compact className="webhook-row">
            <Switch
              className="webhook-switch"
              checked={hook.enabled}
              disabled={busy !== null}
              aria-label={`Send to ${titleOf(hook)}`}
              onChange={() => void run(hook, () => webhooksApi.update(hook.id, { enabled: !hook.enabled }))}
            />
            <div className="webhook-main">
              <div className="admin-tags">
                <strong>{titleOf(hook)}</strong>
                {hook.discord && <Tag minimal intent="primary">Discord</Tag>}
                {!hook.enabled && <Tag minimal>Off</Tag>}
              </div>
              <div className={Classes.TEXT_MUTED}>
                {hook.urlHint && `${hook.urlHint} · `}
                {hook.events.length === allEvents.length ? 'All events' : `${hook.events.length} of ${allEvents.length} events`}
                {hook.lastDeliveryAt && !hook.lastError && ` · Last sent ${new Date(hook.lastDeliveryAt).toLocaleString()}`}
              </div>
              {hook.lastError && <div className="webhook-error">Last delivery failed: {hook.lastError}</div>}
            </div>
            <div className="admin-actions">
              <Button
                size="small" variant="minimal" icon="send-message" text="Test"
                loading={busy === hook.id} disabled={busy !== null}
                onClick={() => void run(hook, () => webhooksApi.test(hook.id), `Test message sent to ${titleOf(hook)}.`)}
              />
              <Button
                size="small" variant="minimal" icon="edit" title="Edit" aria-label={`Edit ${titleOf(hook)}`}
                disabled={busy !== null} onClick={() => setEditing(hook.id)}
              />
              <Button
                size="small" variant="minimal" intent="danger" icon="trash" title="Remove" aria-label={`Remove ${titleOf(hook)}`}
                disabled={busy !== null} onClick={() => setRemoving(hook)}
              />
            </div>
          </Card>
        ),
      )}

      {editing === 'new' ? (
        <WebhookForm onSaved={saved} onCancel={() => setEditing(null)} />
      ) : (
        <Button icon="plus" text="Add webhook" onClick={() => setEditing('new')} />
      )}

      <Alert
        isOpen={removing !== null}
        icon="trash"
        intent="danger"
        confirmButtonText="Remove"
        cancelButtonText="Cancel"
        // It opens outside the app's element, so it needs the theme passed on.
        className={document.querySelector('.app-shell.bp6-dark') ? Classes.DARK : undefined}
        canEscapeKeyCancel
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          const hook = removing
          setRemoving(null)
          if (hook) void run(hook, () => webhooksApi.remove(hook.id))
        }}
      >
        <p>Remove <strong>{removing && titleOf(removing)}</strong>? Nothing more is sent there.</p>
      </Alert>
    </div>
  )
}

function WebhookForm({ hook, onSaved, onCancel }: { hook?: Webhook; onSaved: () => void; onCancel: () => void }) {
  const [name, setName] = useState(hook?.name ?? '')
  const [url, setUrl] = useState('')
  const [events, setEvents] = useState<WebhookEventName[]>(hook?.events ?? defaultEvents)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const needsUrl = !hook?.urlHint
  const toggle = (id: WebhookEventName) =>
    setEvents((now) => (now.includes(id) ? now.filter((e) => e !== id) : [...now, id]))

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    const address = url.trim()
    try {
      if (hook) await webhooksApi.update(hook.id, { name, events, ...(address ? { url: address } : {}) })
      else await webhooksApi.create({ name, url: address, events })
      onSaved()
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }

  return (
    <Card compact className="webhook-form">
      <form onSubmit={(event) => void submit(event)}>
        <H4 className="webhook-form-title">{hook ? 'Edit webhook' : 'Add webhook'}</H4>
        <FormGroup
          label="Webhook URL"
          labelFor="webhook-url"
          helperText={
            needsUrl
              ? 'In Discord: Edit channel → Integrations → Webhooks → Copy Webhook URL. Other services get JSON.'
              : 'Leave empty to keep the current URL.'
          }
        >
          <InputGroup
            id="webhook-url"
            type="url"
            autoComplete="off"
            autoFocus
            maxLength={2000}
            placeholder={hook?.urlHint ?? 'https://discord.com/api/webhooks/…'}
            value={url}
            onValueChange={setUrl}
          />
        </FormGroup>
        {error && <Callout intent="danger" role="alert" className="admin-error">{error}</Callout>}
        <FormGroup label="Name" labelInfo="(optional)" labelFor="webhook-name">
          <InputGroup id="webhook-name" autoComplete="off" maxLength={80} placeholder="#ship-updates" value={name} onValueChange={setName} />
        </FormGroup>
        <Checkbox
          checked={events.length === allEvents.length}
          indeterminate={events.length > 0 && events.length < allEvents.length}
          onChange={() => setEvents(events.length === allEvents.length ? [] : allEvents)}
        >
          <strong>All events</strong>
        </Checkbox>
        <div className="webhook-events">
          {eventGroups.map((group) => (
            <fieldset key={group.title}>
              <legend>{group.title}</legend>
              {group.events.map(({ id, label }) => (
                <Checkbox key={id} label={label} checked={events.includes(id)} onChange={() => toggle(id)} />
              ))}
            </fieldset>
          ))}
        </div>
        <div className="tfa-actions">
          <Button
            type="submit" intent="primary" text={hook ? 'Save' : 'Add webhook'} loading={busy}
            disabled={events.length === 0 || (needsUrl && !url.trim())}
          />
          <Button text="Cancel" disabled={busy} onClick={onCancel} />
        </div>
      </form>
    </Card>
  )
}
