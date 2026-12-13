import { randomUUID } from 'node:crypto';
import { and, arrayContains, eq } from 'drizzle-orm';
import { decrypt, encrypt } from '../auth/crypto.ts';
import { db } from '../db/index.ts';
import { type Webhook, webhooks } from '../db/schema.ts';
import { env } from '../env.ts';
import { discordMessage, isDiscord, type WebhookEvent } from './format.ts';

/**
 * Delivery runs in the background and in memory: saving never waits for a webhook, and what is
 * still waiting when the process dies is lost.
 */

export type NewEvent = Omit<WebhookEvent, 'id' | 'createdAt' | 'event'> & {
  event: Exclude<WebhookEvent['event'], 'ping'>;
};

const aad = (id: string) => `webhook:${id}`;
export const encryptUrl = (id: string, url: string) => encrypt(url, aad(id));

/** Null if it can't be decrypted, i.e. the encryption key was changed. */
export function webhookUrl(hook: Pick<Webhook, 'id' | 'urlEnc'>): string | null {
  try {
    return decrypt(hook.urlEnc, aad(hook.id));
  } catch {
    return null;
  }
}

export function projectUrl(projectId: string, view: 'work-items' | 'intake' = 'work-items'): string | undefined {
  const [origin] = env.ALLOWED_ORIGINS;
  return origin && `${origin}/#/project/${projectId}/${view}`;
}

// ---------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------

type Result = { error: string | null; /** Worth another try. */ retry?: boolean; /** Seconds to wait first. */ wait?: number };

/** Sends as many of the events as fit in one request, once. Only the status of the answer is used. */
async function post(url: string, events: WebhookEvent[]): Promise<Result & { count: number }> {
  const discord = isDiscord(url);
  const { body, count } = discord ? discordMessage(events) : { body: events[0]!, count: 1 };
  const target = new URL(url);
  // Makes Discord confirm that the message was posted.
  if (discord) target.searchParams.set('wait', 'true');
  let res: Response;
  try {
    res = await fetch(target, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'user-agent': 'Ship-Webhooks/1.0' },
      body: JSON.stringify(body),
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
    });
  } catch (err) {
    const timedOut = err instanceof Error && err.name === 'TimeoutError';
    return { count, error: timedOut ? 'No answer within 10 seconds' : 'Could not reach the server', retry: true };
  }
  await res.body?.cancel().catch(() => {});
  if (res.ok) {
    const spent = res.headers.get('x-ratelimit-remaining') === '0';
    return { count, error: null, wait: spent ? Number(res.headers.get('x-ratelimit-reset-after')) || 0 : 0 };
  }
  if (res.status === 429) {
    return { count, error: 'Too many messages (429)', retry: true, wait: Number(res.headers.get('retry-after')) || 5 };
  }
  if (res.status >= 300 && res.status < 400) return { count, error: `The URL redirects elsewhere (${res.status})` };
  if (discord && (res.status === 401 || res.status === 404)) {
    return { count, error: `Discord doesn’t know this webhook (${res.status}). It may have been deleted there.` };
  }
  return { count, error: `The server answered ${res.status}`, retry: res.status >= 500 };
}

async function record(id: string, error: string | null) {
  await db.update(webhooks).set({ lastDeliveryAt: new Date(), lastError: error }).where(eq(webhooks.id, id));
}

const unreadable = 'The saved URL can’t be decrypted. Enter it again.';

/** Sends a test message right away, without retries. Returns what went wrong, or null. */
export async function sendTest(hook: Webhook, actor: WebhookEvent['actor']): Promise<string | null> {
  const url = webhookUrl(hook);
  const ping: WebhookEvent = { id: randomUUID(), event: 'ping', createdAt: new Date().toISOString(), actor };
  const error = url ? (await post(url, [ping])).error : unreadable;
  await record(hook.id, error);
  return error;
}

// ---------------------------------------------------------------------------
// One queue per webhook, so events arrive in order and a slow receiver holds up only itself
// ---------------------------------------------------------------------------

const maxQueued = 500;
const retryDelays = [2, 10, 30];
const sleep = (seconds: number) => new Promise((resolve) => setTimeout(resolve, Math.min(seconds, 300) * 1000));

const queues = new Map<string, WebhookEvent[]>();
const workers = new Map<string, Promise<void>>();

function enqueue(id: string, event: WebhookEvent) {
  const queue = queues.get(id);
  if (!queue) {
    const started = [event];
    queues.set(id, started);
    workers.set(id, work(id, started));
  } else if (queue.length < maxQueued) {
    queue.push(event);
  } else {
    console.warn(`Webhook ${id} is too far behind; dropped ${event.event}`);
  }
}

async function work(id: string, queue: WebhookEvent[]) {
  try {
    let failures = 0;
    while (queue.length) {
      // Read each time, so a change or removal by the admin also applies to what is waiting.
      const [hook] = await db.select().from(webhooks).where(eq(webhooks.id, id));
      if (!hook?.enabled) return;
      const url = webhookUrl(hook);
      if (!url) {
        await record(id, unreadable);
        return;
      }
      const { count, error, retry, wait } = await post(url, queue);
      if (error && retry && failures < retryDelays.length) {
        await sleep(wait ?? retryDelays[failures]!);
        failures++;
        continue;
      }
      failures = 0;
      queue.splice(0, count);
      await record(id, error);
      if (wait) await sleep(wait);
    }
  } catch (err) {
    console.error(`Webhook ${id} failed`, err);
  } finally {
    queues.delete(id);
    workers.delete(id);
  }
}

// ---------------------------------------------------------------------------
// Emitting
// ---------------------------------------------------------------------------

let dispatching: Promise<void> = Promise.resolve();

/**
 * Tells the webhooks that want it. Call it once the change is committed. Takes a function when the
 * event needs lookups; a failure there is logged and never reaches the request.
 */
export function emit(source: NewEvent | (() => Promise<NewEvent>)) {
  const stamp = { id: randomUUID(), createdAt: new Date().toISOString() };
  dispatching = dispatching
    .then(async () => {
      const event: WebhookEvent = { ...stamp, ...(typeof source === 'function' ? await source() : source) };
      const hooks = await db
        .select({ id: webhooks.id })
        .from(webhooks)
        .where(and(eq(webhooks.enabled, true), arrayContains(webhooks.events, [event.event as NewEvent['event']])));
      for (const hook of hooks) enqueue(hook.id, event);
    })
    .catch((err: unknown) => console.error('Could not dispatch a webhook event', err));
}

/** The web app saves while people type, so edits are collected for a while and sent as one event. */
const editWindow = 20_000;
const edits = new Map<string, { event: NewEvent; timer: NodeJS.Timeout }>();

/** Like emit, but merges one person's edits of the same thing. */
export function emitEdit(event: NewEvent) {
  const key = [event.event, event.project?.id, event.task?.id, event.actor.id].join(':');
  const waiting = edits.get(key);
  if (waiting) {
    waiting.event = { ...event, changes: [...new Set([...(waiting.event.changes ?? []), ...(event.changes ?? [])])] };
  } else {
    edits.set(key, { event, timer: setTimeout(() => sendEdit(key), editWindow) });
  }
}

function sendEdit(key: string) {
  const edit = edits.get(key);
  if (!edit) return;
  clearTimeout(edit.timer);
  edits.delete(key);
  emit(edit.event);
}

/** Forgets collected edits of something that was just deleted: the deletion is the news. */
export function dropEdits(projectId: string, taskId?: string) {
  for (const [key, { event, timer }] of edits) {
    if (event.project?.id !== projectId || (taskId && event.task?.id !== taskId)) continue;
    clearTimeout(timer);
    edits.delete(key);
  }
}

/** On shutdown: sends what is waiting, for as long as `ms` allows. */
export async function flushWebhooks(ms: number) {
  for (const key of [...edits.keys()]) sendEdit(key);
  const deadline = new Promise((resolve) => setTimeout(resolve, ms).unref());
  await Promise.race([dispatching.then(() => Promise.all(workers.values())), deadline]);
}
