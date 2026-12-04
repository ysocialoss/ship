import { eq } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { credentialLimiter, HttpError, noStore, requireAdmin, requireAuth } from '../auth/middleware.ts';
import { hashPassword } from '../auth/password.ts';
import { publicUser, registerBody } from '../auth/routes.ts';
import { createSession, validateSession } from '../auth/session.ts';
import { db } from '../db/index.ts';
import { instanceSettings, setupSteps, users } from '../db/schema.ts';
import { checkSetupCode, clearSetupCode, createSetupCode } from './code.ts';
import { getSettings, updateSettings } from './settings.ts';

const workspaceName = z.string().trim().min(1, 'Enter a name').max(60, 'Use at most 60 characters');
const codeBody = z.object({ code: z.string().trim().min(1, 'Enter the setup code').max(100) });
const stepBody = z.object({ step: z.enum(setupSteps) });
const settingsBody = z.object({ workspaceName, registrationOpen: z.boolean() }).partial();

async function anyUser(): Promise<boolean> {
  const rows = await db.select({ id: users.id }).from(users).limit(1);
  return rows.length > 0;
}

/** On a brand-new install, prints the code the first setup step asks for. */
export async function announceSetupCode(): Promise<void> {
  const settings = await getSettings();
  if (settings.setupCompletedAt || (await anyUser())) return;
  console.log(`\nShip is not set up yet. Open it in your browser and enter this setup code:\n\n    ${createSetupCode()}\n`);
}

export const setupRouter = Router();
setupRouter.use(noStore);

/** Public: what the web app needs to decide which page to show. The step is only for the admin. */
setupRouter.get('/', async (req, res) => {
  const settings = await getSettings();
  const complete = settings.setupCompletedAt !== null;
  const auth = complete ? null : await validateSession(req, res);
  const isAdmin = auth?.session.mfaVerified === true && auth.user.isAdmin;
  res.json({
    complete,
    adminExists: complete || (await anyUser()),
    workspaceName: settings.workspaceName,
    registrationOpen: settings.registrationOpen,
    ...(isAdmin ? { step: settings.setupStep } : {}),
  });
});

/** Creates the first account, the admin, and signs it in. Needs the code from the server log, works once. */
setupRouter.post('/admin', credentialLimiter, async (req, res) => {
  const { code } = codeBody.parse(req.body);
  const body = registerBody.parse(req.body);
  if (await anyUser()) throw new HttpError(409, 'Ship already has an admin. Log in to continue.');
  if (!checkSetupCode(code)) throw new HttpError(403, 'Wrong setup code. Use the newest one in the server log.');
  const passwordHash = await hashPassword(body.password);

  const user = await db.transaction(async (tx) => {
    // Locking the row makes simultaneous attempts queue up, so only the first finds no users.
    const [settings] = await tx.select().from(instanceSettings).where(eq(instanceSettings.id, 1)).for('update');
    const existing = await tx.select({ id: users.id }).from(users).limit(1);
    if (!settings || settings.setupCompletedAt || existing.length) {
      throw new HttpError(409, 'Ship already has an admin. Log in to continue.');
    }
    const [created] = await tx.insert(users).values({ username: body.username, passwordHash, isAdmin: true }).returning();
    return created!;
  });
  clearSetupCode();
  await createSession(req, res, user.id, { mfaVerified: true });
  res.status(201).json({ user: publicUser(user) });
});

async function requireUnfinished() {
  if ((await getSettings()).setupCompletedAt) throw new HttpError(409, 'Setup is already finished');
}

setupRouter.patch('/step', requireAuth, requireAdmin, async (req, res) => {
  const { step } = stepBody.parse(req.body);
  await requireUnfinished();
  await updateSettings({ setupStep: step });
  res.status(204).end();
});

setupRouter.post('/complete', requireAuth, requireAdmin, async (_req, res) => {
  await requireUnfinished();
  await updateSettings({ setupCompletedAt: new Date() });
  res.status(204).end();
});

/** Settings for the whole install; also used by the workspace step of setup. */
export const settingsRouter = Router();
settingsRouter.use(noStore, requireAuth, requireAdmin);

settingsRouter.patch('/', async (req, res) => {
  const patch = settingsBody.parse(req.body);
  const settings = Object.keys(patch).length ? await updateSettings(patch) : await getSettings();
  res.json({ workspaceName: settings.workspaceName, registrationOpen: settings.registrationOpen });
});
