import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { instanceSettings } from '../db/schema.ts';

export type InstanceSettings = typeof instanceSettings.$inferSelect;

export async function getSettings(): Promise<InstanceSettings> {
  const [row] = await db.select().from(instanceSettings).where(eq(instanceSettings.id, 1));
  if (!row) throw new Error('instance_settings has no row. Apply the database migrations.');
  return row;
}

export async function updateSettings(
  patch: Partial<Pick<InstanceSettings, 'workspaceName' | 'registrationOpen' | 'setupStep' | 'setupCompletedAt'>>,
): Promise<InstanceSettings> {
  const [row] = await db.update(instanceSettings).set(patch).where(eq(instanceSettings.id, 1)).returning();
  return row!;
}
