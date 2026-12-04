import { randomInt } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { sessions, users } from '../db/schema.ts';
import { hashPassword } from './password.ts';

/** No look-alike characters, so the password survives being read out or copied by hand. */
const PASSWORD_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const TEMP_PASSWORD_LENGTH = 10;

function temporaryPassword() {
  let out = '';
  for (let i = 0; i < TEMP_PASSWORD_LENGTH; i++) out += PASSWORD_ALPHABET[randomInt(PASSWORD_ALPHABET.length)];
  return out;
}

/**
 * Creates an account for someone else, with a temporary password they must change on first sign-in.
 * Returns null if the username is taken. Expects an already normalized username.
 */
export async function createTemporaryAccount(username: string): Promise<{ id: string; password: string } | null> {
  const password = temporaryPassword();
  const [user] = await db
    .insert(users)
    .values({ username, passwordHash: await hashPassword(password), mustChangePassword: true })
    .onConflictDoNothing({ target: users.username })
    .returning({ id: users.id });
  return user ? { id: user.id, password } : null;
}

/**
 * Gives an account a new temporary password and signs it out everywhere. Two-factor stays on.
 * Returns the password.
 */
export async function resetToTemporaryPassword(userId: string): Promise<string> {
  const password = temporaryPassword();
  const passwordHash = await hashPassword(password);
  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({ passwordHash, mustChangePassword: true, failedLoginCount: 0, lockedUntil: null })
      .where(eq(users.id, userId));
    await tx.delete(sessions).where(eq(sessions.userId, userId));
  });
  return password;
}
