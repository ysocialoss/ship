import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { db, pool } from './index.ts';

/**
 * Applies the SQL files in apps/api/drizzle. Unlike `drizzle-kit migrate` it needs no dev
 * dependencies, so the production image runs it on every start. MIGRATIONS_DIR is relative to
 * the working directory.
 */
const migrationsFolder = process.env.MIGRATIONS_DIR ?? 'drizzle';

try {
  await migrate(db, { migrationsFolder });
  console.log('Database migrations are up to date.');
} catch (err) {
  console.error('Database migration failed', err);
  process.exitCode = 1;
} finally {
  await pool.end();
}
