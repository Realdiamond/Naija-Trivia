/**
 * Notes where a player connects from (migration 0037): their IP address with its country and,
 * for Nigerian addresses, the state. Called when a session starts or is renewed, so a player
 * who stays signed in is still seen. Best effort: a failure here never stops a sign-in.
 */
import { isIP } from 'node:net';
import type { FastifyBaseLogger } from 'fastify';
import type { Pool } from '../db';
import { isLocalIp, plainIp, type LocateIp } from './ipLocation';

export async function noteConnection(
  pool: Pool,
  locate: LocateIp,
  log: FastifyBaseLogger,
  userId: string,
  rawIp: string | undefined,
  now: number,
): Promise<void> {
  if (!rawIp) return;
  const ip = plainIp(rawIp);
  // A local address (development, tests) says nothing about where a player is.
  if (!isIP(ip) || isLocalIp(ip)) return;
  try {
    const { country, state } = locate(ip);
    await pool.query(
      `INSERT INTO user_connections (user_id, ip, country, state, first_seen_at, last_seen_at)
       VALUES ($1, $2, $3, $4, $5, $5)
       ON CONFLICT (user_id, ip) DO UPDATE
         SET last_seen_at = GREATEST(user_connections.last_seen_at, EXCLUDED.last_seen_at),
             times = user_connections.times + 1,
             country = coalesce(EXCLUDED.country, user_connections.country),
             state = coalesce(EXCLUDED.state, user_connections.state)`,
      [userId, ip, country, state, new Date(now)],
    );
  } catch (error) {
    log.warn({ err: error, userId }, 'Could not note where a player connects from');
  }
}
