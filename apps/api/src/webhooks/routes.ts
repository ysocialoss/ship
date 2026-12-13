import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { type Request, Router } from 'express';
import { z } from 'zod';
import { HttpError, noStore, requireAdmin, requireAuth } from '../auth/middleware.ts';
import { db } from '../db/index.ts';
import { type Webhook, webhookEvents, webhooks } from '../db/schema.ts';
import { encryptUrl, sendTest, webhookUrl } from './deliver.ts';
import { checkWebhookUrl, isDiscord, urlHint } from './format.ts';

const fields = z.object({
  name: z.string().trim().max(80),
  url: z.string().max(2000),
  events: z
    .array(z.enum(webhookEvents))
    .min(1)
    .transform((v) => [...new Set(v)]),
  enabled: z.boolean(),
});
const createBody = fields.partial({ name: true, enabled: true });
const patchBody = fields.partial();

const maxWebhooks = 50;

function validUrl(input: string): string {
  const checked = checkWebhookUrl(input);
  if ('error' in checked) throw new HttpError(400, checked.error);
  return checked.url;
}

/** The URL itself is never sent back, only a hint of it. */
function serialize({ urlEnc, updatedAt: _updatedAt, ...hook }: Webhook) {
  const url = webhookUrl({ id: hook.id, urlEnc });
  return { ...hook, urlHint: url ? urlHint(url) : null, discord: url !== null && isDiscord(url) };
}

async function find(req: Request): Promise<Webhook> {
  const id = z.uuid().safeParse(req.params.id);
  const [hook] = id.success ? await db.select().from(webhooks).where(eq(webhooks.id, id.data)) : [];
  if (!hook) throw new HttpError(404, 'That webhook no longer exists');
  return hook;
}

export const webhooksRouter = Router();
webhooksRouter.use(noStore, requireAuth, requireAdmin);

webhooksRouter.get('/', async (_req, res) => {
  const rows = await db.select().from(webhooks).orderBy(asc(webhooks.createdAt));
  res.json({ webhooks: rows.map(serialize) });
});

webhooksRouter.post('/', async (req, res) => {
  const { url, ...body } = createBody.parse(req.body);
  const id = randomUUID();
  const urlEnc = encryptUrl(id, validUrl(url));
  if ((await db.$count(webhooks)) >= maxWebhooks) throw new HttpError(409, `There can be at most ${maxWebhooks} webhooks`);
  const [hook] = await db.insert(webhooks).values({ ...body, id, urlEnc }).returning();
  res.status(201).json({ webhook: serialize(hook!) });
});

webhooksRouter.patch('/:id', async (req, res) => {
  const { url, ...body } = patchBody.parse(req.body);
  const { id } = await find(req);
  // The last result says nothing about a new address.
  const address = url === undefined ? {} : { urlEnc: encryptUrl(id, validUrl(url)), lastDeliveryAt: null, lastError: null };
  const [hook] = await db
    .update(webhooks)
    .set({ ...body, ...address, updatedAt: new Date() })
    .where(eq(webhooks.id, id))
    .returning();
  if (!hook) throw new HttpError(404, 'That webhook no longer exists');
  res.json({ webhook: serialize(hook) });
});

webhooksRouter.delete('/:id', async (req, res) => {
  const { id } = await find(req);
  await db.delete(webhooks).where(eq(webhooks.id, id));
  res.status(204).end();
});

/** Sends a test message, also to a webhook that is turned off. */
webhooksRouter.post('/:id/test', async (req, res) => {
  const { id, username } = req.auth!.user;
  const error = await sendTest(await find(req), { id, username });
  if (error) throw new HttpError(502, `The test message was not delivered. ${error}`);
  res.status(204).end();
});
