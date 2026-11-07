/**
 * Robot keys (the owner's ask of 7 Nov 2026): what the question robot signs in with. An owner
 * makes one on the console and sees it once; only its sha256 is kept. A key opens the
 * /robot/bank/* routes and nothing else: the player and staff routes check their own tokens, which
 * a robot key never is. Revoking one stops it at once.
 */
import { createHash, randomBytes } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import { ErrorCode } from '@sheyyousabi/shared-types';
import { watDate } from '@sheyyousabi/game-rules';
import type { Pool, PoolClient } from '../db';
import { ApiError } from '../errors';

export const ROBOT_KEY_PREFIX = 'syr_';
/** Questions one key may add in a Lagos day: a day's research for every category, with room. */
export const ROBOT_DAILY_LIMIT = 400;

export const hashRobotKey = (key: string) => createHash('sha256').update(key).digest('hex');

export function newRobotKey(): { key: string; hash: string; prefix: string } {
  const key = `${ROBOT_KEY_PREFIX}${randomBytes(30).toString('base64url')}`;
  return { key, hash: hashRobotKey(key), prefix: key.slice(0, 10) };
}

/** The start of today in Lagos (UTC+1 all year). */
export const lagosDayStart = (now: number) => new Date(Date.parse(`${watDate(now)}T00:00:00+01:00`));

export interface RobotKey {
  id: string;
  name: string;
}

const refused = () =>
  new ApiError(
    401,
    ErrorCode.unauthorized,
    'Not a robot key',
    'Send a robot key the console made, not revoked.',
  );

/** The key the request was sent with, or 401. */
export async function requireRobot(request: FastifyRequest, pool: Pool, now: number): Promise<RobotKey> {
  const token = /^Bearer\s+(\S+)$/i.exec(request.headers.authorization ?? '')?.[1];
  if (!token?.startsWith(ROBOT_KEY_PREFIX) || token.length > 80) throw refused();
  const found = await pool.query<RobotKey>(
    `UPDATE robot_keys SET last_used_at = $2 WHERE key_hash = $1 AND revoked_at IS NULL RETURNING id, name`,
    [hashRobotKey(token), new Date(now)],
  );
  const key = found.rows[0];
  if (!key) throw refused();
  return key;
}

export async function addedToday(db: Pool | PoolClient, keyId: string, now: number): Promise<number> {
  const counted = await db.query<{ n: number }>(
    'SELECT count(*)::int AS n FROM bank_questions WHERE robot_key_id = $1 AND first_seen_at >= $2',
    [keyId, lagosDayStart(now)],
  );
  return counted.rows[0]!.n;
}
