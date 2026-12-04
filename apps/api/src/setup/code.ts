import { createHash, randomInt, timingSafeEqual } from 'node:crypto';

/** 32 characters without look-alikes: 20 of them give 100 bits. */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * The one-time code that proves whoever opens /setup can read the server log.
 * Kept in memory only, so it assumes one API process; a restart makes a new one.
 */
let current: string | null = null;

export function createSetupCode(): string {
  const groups = Array.from({ length: 4 }, () =>
    Array.from({ length: 5 }, () => ALPHABET[randomInt(ALPHABET.length)]).join(''),
  );
  return (current = groups.join('-'));
}

export function clearSetupCode(): void {
  current = null;
}

/** Ignores case, spaces and dashes. Hashing first gives equal lengths for the constant-time comparison. */
const digest = (code: string) => createHash('sha256').update(code.replace(/[\s-]/g, '').toUpperCase()).digest();

export function checkSetupCode(code: string): boolean {
  return current !== null && timingSafeEqual(digest(code), digest(current));
}
