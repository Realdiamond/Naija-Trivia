/**
 * Round reminders (GDD §2.1, FR-NOT-1): both players play at the same time (8 Nov 2026), so each
 * has their own deadline for the round they're on (duels.deadline_a / deadline_b) and hears once
 * at 6 hours left and once at 1 hour left, never in quiet hours (FR-NOT-2). A reminder is claimed
 * by inserting its row first, so several workers never queue it twice; the push job sends it, in
 * the player's language (FR-NOT-3). Tie-breaks get none.
 */
import { SABI_BOT_ID } from '@sheyyousabi/shared-types';
import { duelKey, inQuietHours, queuePush } from '../push/queue';
import type { JobDeps } from './deps';

const HOUR = 3_600_000;

/** The 1 h reminder first: a round already under 1 hour skips the 6 h one. */
const STAGES = [
  { stage: '1h', from: 0, to: 1 * HOUR },
  { stage: '6h', from: 1 * HOUR, to: 6 * HOUR },
] as const;

interface Claimed {
  duel_id: string;
  user_id: string;
  turn_deadline: Date;
  opponent: string | null;
  /** Running out cancels the duel rather than losing it (game-rules dueAction): an ignored
   *  challenge, or an opponent who never played either. */
  cancels: boolean;
}

/** Queues the reminders that are due; returns how many. */
export async function queueTurnReminders(deps: JobDeps, limit = 200): Promise<number> {
  const now = deps.clock.now();
  if (inQuietHours(now)) return 0;
  let queued = 0;
  for (const s of STAGES) {
    const claimed = await deps.pool.query<Claimed>(
      `WITH due AS (
         SELECT id, user_id, deadline FROM (
           SELECT id, player_a AS user_id, deadline_a AS deadline FROM duels
            WHERE state = 'playing' AND deadline_a > $1 AND deadline_a <= $2
           UNION ALL
           SELECT id, player_b, deadline_b FROM duels
            WHERE state = 'playing' AND player_b IS NOT NULL AND player_b <> $6
              AND deadline_b > $1 AND deadline_b <= $2
         ) d ORDER BY deadline LIMIT $4
       ), claimed AS (
         INSERT INTO duel_reminders (duel_id, turn_deadline, stage, user_id, sent_at)
         SELECT id, deadline, $3, user_id, $5 FROM due
         ON CONFLICT DO NOTHING
         RETURNING duel_id, user_id, turn_deadline
       )
       SELECT c.duel_id, c.user_id, c.turn_deadline, o.username AS opponent,
              (d.player_b = c.user_id AND NOT p.me) OR NOT p.them AS cancels
         FROM claimed c
         JOIN duels d ON d.id = c.duel_id
         JOIN users o ON o.id = CASE WHEN d.player_a = c.user_id THEN d.player_b ELSE d.player_a END
         CROSS JOIN LATERAL (
           SELECT bool_or(a.user_id = c.user_id) IS TRUE AS me, bool_or(a.user_id = o.id) IS TRUE AS them
             FROM duel_answers a
            WHERE a.duel_id = c.duel_id AND a.round_no <= 3 AND a.received_at IS NOT NULL
         ) p`,
      [new Date(now + s.from), new Date(now + s.to), s.stage, limit, new Date(now), SABI_BOT_ID],
    );
    for (const row of claimed.rows) {
      await queuePush(deps.pool, {
        userId: row.user_id,
        params: {
          type: 'duel_expiring',
          duel_id: row.duel_id,
          opponent: row.opponent,
          // The hours really left: one held back by quiet hours says so.
          hours: Math.max(1, Math.ceil((row.turn_deadline.getTime() - now) / HOUR)),
          cancelled: row.cancels,
        },
        collapseKey: duelKey(row.duel_id),
        expiresAt: row.turn_deadline.getTime(),
        now,
      });
      queued++;
    }
  }
  return queued;
}
