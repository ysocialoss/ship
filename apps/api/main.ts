import cookieParser from 'cookie-parser';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { z } from 'zod';
import { checkOrigin, HttpError } from './src/auth/middleware.ts';
import { authRouter } from './src/auth/routes.ts';
import { importRouter } from './src/import/routes.ts';
import { projectsRouter, usersRouter } from './src/projects/routes.ts';
import { deleteExpiredSessions } from './src/auth/session.ts';
import { pool } from './src/db/index.ts';
import { env } from './src/env.ts';
import { clientIpFromHeader } from './src/net/clientIp.ts';
import { announceSetupCode, settingsRouter, setupRouter } from './src/setup/routes.ts';
import { flushWebhooks } from './src/webhooks/deliver.ts';
import { webhooksRouter } from './src/webhooks/routes.ts';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', env.TRUST_PROXY);
if (env.CLIENT_IP_HEADER) app.use(clientIpFromHeader(env.CLIENT_IP_HEADER));

app.use(helmet());
app.use(express.json({ limit: '16kb' }));
app.use(cookieParser());
app.use(checkOrigin);

// Liveness: no dependencies, so a database outage never restarts the process.
app.get('/api/live', (_req, res) => {
  res.json({ ok: true });
});

// Readiness: also checks the database.
app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('select 1');
    res.json({ ok: true });
  } catch (err) {
    console.error('Health check: database unreachable', err);
    res.status(503).json({ ok: false });
  }
});
app.use('/api/setup', setupRouter);
app.use('/api/settings', settingsRouter);
app.use('/api/auth', authRouter);
app.use('/api/projects', projectsRouter);
app.use('/api/users', usersRouter);
app.use('/api/import', importRouter);
app.use('/api/webhooks', webhooksRouter);

app.use((_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof z.ZodError) {
    res.status(400).json({ error: 'Invalid request', issues: z.flattenError(err).fieldErrors });
    return;
  }
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  // body-parser errors (malformed JSON, payload too large) carry a 4xx status.
  const status = (err as { status?: number }).status;
  if (typeof status === 'number' && status >= 400 && status < 500) {
    res.status(status).json({ error: 'Invalid request' });
    return;
  }
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

const cleanup = setInterval(() => {
  deleteExpiredSessions().catch((err: unknown) => console.error('Session cleanup failed', err));
}, 60 * 60 * 1000);
cleanup.unref();

const server = app.listen(env.PORT, () => {
  console.log(`API listening on http://localhost:${env.PORT}`);
  announceSetupCode().catch((err: unknown) => console.error('Could not prepare setup. Are migrations applied?', err));
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close(() => void flushWebhooks(5000).finally(() => pool.end()));
  });
}
