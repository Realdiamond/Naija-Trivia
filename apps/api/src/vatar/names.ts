/**
 * A username for a Lagos Life player, from the name Lagos Life gives (the owner's ask of 8 Nov
 * 2026): they never see our sign-up, so the game picks one that fits our rules (3–20 letters,
 * numbers or _, at least one letter, nothing offensive or official-looking) and is free, adding
 * numbers when it is taken. Staff can still rename it like any other.
 */
import { randomInt } from 'node:crypto';
import type { PoolClient } from '../db';
import { checkUsername } from '../profile/usernames';

const FALLBACK = 'LagosPlayer';

/** The name, reduced to what a username may hold. */
export function usernameBase(name: string | null | undefined): string {
  const cleaned = (name ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^A-Za-z0-9_]/g, '')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 15);
  if (cleaned.length < 3 || /^\d+$/.test(cleaned) || !checkUsername(cleaned).ok) return FALLBACK;
  return cleaned;
}

export async function freeUsername(client: PoolClient, name: string | null | undefined): Promise<string> {
  const base = usernameBase(name);
  for (let attempt = 0; attempt < 12; attempt++) {
    const candidate = attempt === 0 ? base : `${base.slice(0, 15)}${randomInt(10, 99_999)}`.slice(0, 20);
    const taken = await client.query('SELECT 1 FROM users WHERE username = $1', [candidate]);
    if (taken.rowCount === 0) return candidate;
  }
  return `${FALLBACK}${randomInt(100_000, 999_999)}`;
}
