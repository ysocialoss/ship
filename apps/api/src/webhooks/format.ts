import type { WebhookEventName } from '../db/schema.ts';

/** What happened. Sent as is to ordinary webhooks, and as an embed to Discord. */
export interface WebhookEvent {
  id: string;
  event: WebhookEventName | 'ping';
  createdAt: string;
  actor: { id: string; username: string };
  project?: { id: string; name: string };
  task?: { id: string; title: string };
  intakeItem?: { id: string; title: string };
  /** *.updated: which fields changed. */
  changes?: string[];
  /** task.moved: column titles. task.created has only `to`. */
  from?: string;
  to?: string;
  /** Usernames: who was assigned (task.assigned) or invited (member.invited). */
  people?: string[];
  /** Where to see it in ship. */
  url?: string;
}

// ---------------------------------------------------------------------------
// URLs
// ---------------------------------------------------------------------------

const discordHost = /^(?:(?:ptb|canary)\.)?discord(?:app)?\.com$/;
const discordPath = /^\/api(?:\/v\d+)?\/webhooks\/\d+\/[\w-]+$/;

export const isDiscord = (url: string) => discordHost.test(new URL(url).hostname);

/** The URL to store, or why it can't be used. */
export function checkWebhookUrl(input: string): { url: string } | { error: string } {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return { error: 'Enter a full URL, starting with https://' };
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return { error: 'The URL must start with https://' };
  if (url.username || url.password) return { error: 'The URL can’t contain a username or password' };
  url.hash = '';
  if (discordHost.test(url.hostname)) {
    url.pathname = url.pathname.replace(/\/+$/, '');
    if (!discordPath.test(url.pathname)) {
      return { error: 'That is not a Discord webhook URL. Copy it from the channel’s settings under Integrations → Webhooks.' };
    }
    url.protocol = 'https:';
    // The old domain may redirect, and redirects aren't followed.
    if (url.hostname === 'discordapp.com') url.hostname = 'discord.com';
  }
  return { url: url.href };
}

/** Enough of the URL to recognise it, without the part that lets someone post to it. */
export function urlHint(value: string): string {
  const url = new URL(value);
  if (isDiscord(value)) return `${url.host}/api/webhooks/${/\/webhooks\/(\d+)/.exec(url.pathname)?.[1]}/…`;
  return url.pathname === '/' && !url.search ? url.host : `${url.host}/…`;
}

// ---------------------------------------------------------------------------
// Discord
// ---------------------------------------------------------------------------

const blue = 0x2d72d2;
const green = 0x238551;
const orange = 0xc87619;
const red = 0xcd4246;
const gray = 0x738091;

const colors: Record<WebhookEvent['event'], number> = {
  ping: blue,
  'project.created': green,
  'project.updated': gray,
  'project.deleted': red,
  'task.created': green,
  'task.updated': gray,
  'task.moved': blue,
  'task.assigned': orange,
  'task.deleted': red,
  'intake.created': orange,
  'member.invited': blue,
  'member.joined': green,
};

function clip(text: string, max: number): string {
  const chars = [...text];
  return chars.length > max ? chars.slice(0, max - 1).join('') + '…' : text;
}

/** Shows people's text as they typed it instead of as Discord markdown. */
const plain = (text: string, max = 100) => clip(text.replace(/\s+/g, ' '), max).replace(/[\\*_~`|[\]()<>#]/g, '\\$&');
const bold = (text: string) => `**${plain(text)}**`;
const handles = (names: string[] = []) => clip(names.map((n) => '@' + n).join(', '), 400).replace(/[\\*_~`|]/g, '\\$&');

function describe(e: WebhookEvent): string {
  const who = `**@${plain(e.actor.username)}**`;
  const changed = e.changes?.length ? `: ${e.changes.join(', ')}` : '';
  switch (e.event) {
    case 'ping': return `${who} sent a test message. This webhook works.`;
    case 'project.created': return `${who} created this project`;
    case 'project.updated': return `${who} edited this project${changed}`;
    case 'project.deleted': return `${who} deleted this project`;
    case 'task.created': return `${who} created this work item${e.to ? ` in ${bold(e.to)}` : ''}`;
    case 'task.updated': return `${who} edited this work item${changed}`;
    case 'task.moved':
      return `${who} moved this work item${e.from ? ` from ${bold(e.from)}` : ''}${e.to ? ` to ${bold(e.to)}` : ''}`;
    case 'task.assigned': return `${who} assigned this work item to ${handles(e.people)}`;
    case 'task.deleted': return `${who} deleted this work item`;
    case 'intake.created': return `${who} added this to intake`;
    case 'member.invited': return `${who} invited ${handles(e.people)}`;
    case 'member.joined': return `${who} joined this project`;
  }
}

/** Discord refuses a whole message over a link to a bare host such as localhost. */
const linkable = (url: string) => new URL(url).hostname.includes('.');

function embed(e: WebhookEvent) {
  const item = e.task ?? e.intakeItem;
  const title = item ? item.title : e.project?.name;
  return {
    title: plain(title?.trim() || (item ? 'Untitled' : 'Ship'), 120),
    description: describe(e),
    color: colors[e.event],
    timestamp: e.createdAt,
    ...(e.url && linkable(e.url) ? { url: e.url } : {}),
    ...(item && e.project ? { footer: { text: clip(e.project.name, 100) } } : {}),
  };
}

/**
 * One Discord message for as many of the events as fit: Discord allows 10 embeds and 6000
 * characters in total. Combining them keeps bulk edits within its rate limit.
 */
export function discordMessage(events: WebhookEvent[]): { body: object; count: number } {
  const embeds: ReturnType<typeof embed>[] = [];
  let length = 0;
  for (const e of events.slice(0, 10)) {
    const next = embed(e);
    length += next.title.length + next.description.length + (next.footer?.text.length ?? 0);
    if (embeds.length && length > 5500) break;
    embeds.push(next);
  }
  // Nothing anyone types in ship may ping people on Discord.
  return { body: { embeds, allowed_mentions: { parse: [] } }, count: embeds.length };
}
