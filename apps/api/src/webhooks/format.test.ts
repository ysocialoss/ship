import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { checkWebhookUrl, discordMessage, isDiscord, urlHint, type WebhookEvent } from './format.ts';

const discord = 'https://discord.com/api/webhooks/123456/abc-DEF_9';

const event = (over: Partial<WebhookEvent> = {}): WebhookEvent => ({
  id: '1',
  event: 'task.created',
  createdAt: '2026-01-01T00:00:00.000Z',
  actor: { id: 'u', username: 'ann_b' },
  project: { id: 'p', name: 'Site' },
  task: { id: 't', title: 'Fix it' },
  ...over,
});
type Message = { embeds: { title: string; description: string; footer?: { text: string } }[]; allowed_mentions: object };
const message = (events: WebhookEvent[]) => discordMessage(events).body as Message;

describe('webhook URLs', () => {
  test('accepts Discord URLs in all their forms', () => {
    assert.deepEqual(checkWebhookUrl(` ${discord} `), { url: discord });
    assert.deepEqual(checkWebhookUrl(discord + '/'), { url: discord });
    assert.deepEqual(checkWebhookUrl(discord.replace('discord.com', 'discordapp.com')), { url: discord });
    assert.deepEqual(checkWebhookUrl(discord + '?thread_id=5'), { url: discord + '?thread_id=5' });
    assert.ok('url' in checkWebhookUrl('https://canary.discord.com/api/v10/webhooks/1/x'));
  });
  test('rejects what can not work', () => {
    for (const url of ['', 'nope', 'ftp://a.b/c', 'https://u:p@a.b/', 'https://discord.com/channels/1/2', discord + '/slack']) {
      assert.ok('error' in checkWebhookUrl(url), url);
    }
  });
  test('only real Discord hosts count as Discord', () => {
    assert.equal(isDiscord(discord), true);
    assert.equal(isDiscord('https://discord.com.evil.example/api/webhooks/1/x'), false);
    assert.equal(isDiscord('https://notdiscord.com/'), false);
  });
  test('hints leave out the secret', () => {
    assert.equal(urlHint(discord), 'discord.com/api/webhooks/123456/…');
    assert.equal(urlHint('https://hooks.example.com:8080/secret?key=1'), 'hooks.example.com:8080/…');
  });
});

describe('Discord messages', () => {
  test('describe the event and never ping', () => {
    const m = message([event({ event: 'task.moved', from: 'To do', to: 'Done' })]);
    assert.deepEqual(m.allowed_mentions, { parse: [] });
    assert.equal(m.embeds[0]!.title, 'Fix it');
    assert.equal(m.embeds[0]!.description, '**@ann\\_b** moved this work item from **To do** to **Done**');
    assert.equal(m.embeds[0]!.footer?.text, 'Site');
  });
  test('escape markdown and never have an empty title', () => {
    assert.equal(message([event({ task: { id: 't', title: '[x](http://e)' } })]).embeds[0]!.title, '\\[x\\]\\(http://e\\)');
    assert.equal(message([event({ task: { id: 't', title: '  ' } })]).embeds[0]!.title, 'Untitled');
  });
  test('link to ship, but not on localhost', () => {
    const link = (url: string) => (message([event({ url })]).embeds[0] as { url?: string }).url;
    assert.equal(link('https://ship.example.com/#/x'), 'https://ship.example.com/#/x');
    assert.equal(link('http://localhost:5173/#/x'), undefined);
  });
  test('combine events within Discord’s limits', () => {
    assert.equal(discordMessage(Array.from({ length: 25 }, () => event())).count, 10);
    const long = event({
      event: 'task.assigned',
      task: { id: 't', title: '*'.repeat(200) },
      project: { id: 'p', name: 'x'.repeat(200) },
      people: Array.from({ length: 20 }, () => '_'.repeat(32)),
    });
    const { count, body } = discordMessage(Array.from({ length: 10 }, () => long));
    const total = (body as Message).embeds.reduce((n, e) => n + e.title.length + e.description.length + e.footer!.text.length, 0);
    assert.ok(count >= 1 && count < 10);
    assert.ok(total <= 6000, String(total));
    for (const e of (body as Message).embeds) assert.ok(e.title.length <= 256);
  });
});
