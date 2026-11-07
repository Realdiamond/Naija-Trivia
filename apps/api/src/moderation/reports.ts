/**
 * Players reporting players (doc 10 §1: report and block). Anyone signed in, guests included,
 * reports a player from their profile, a duel's result or the friends list: a reason, an
 * optional note. One open report per reporter and player; reporting again updates it. The
 * reported player is never told, and never learns who. Staff get a "player report" alert for
 * each one, and a "problem" alert when three different people have open reports on one player. Moderators close the reports on the
 * console's Player reports page (admin/moderation.ts).
 */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  ErrorCode,
  PlayerReportRequest,
  SABI_BOT_ID,
  type PlayerReportReason,
} from '@sheyyousabi/shared-types';
import { raiseStaffAlert } from '../admin/alerts';
import type { AppDeps } from '../app';
import { requireAuth } from '../auth/context';
import { withTransaction } from '../db';
import { ApiError, notFound, parse } from '../errors';

const PlayerParams = z.object({ userId: z.string().min(3).max(40) });
const REASON_WORDS: Record<PlayerReportReason, string> = {
  username: 'Rude or offensive name',
  cheating: 'Cheating',
  harassment: 'Bullying or harassment',
  other: 'Something else',
};
/** Open reports from this many different people raise a staff alert. */
export const REPORTERS_FOR_ALERT = 3;

export function playerReportRoutes(app: FastifyInstance, deps: AppDeps): void {
  const { pool, clock } = deps;

  // The limit stops one account from flooding the queue.
  app.post(
    '/v1/players/:userId/reports',
    {
      config: {
        rateLimit: {
          max: 20,
          timeWindow: '1 hour',
          keyGenerator: (request) => request.auth?.userId ?? request.ip,
        },
      },
    },
    async (request, reply) => {
      const me = requireAuth(request).userId;
      const { userId: them } = parse(PlayerParams, request.params);
      const body = parse(PlayerReportRequest, request.body);
      if (them === me) {
        throw new ApiError(
          400,
          ErrorCode.validation,
          'The request is not valid',
          "You can't report yourself.",
        );
      }
      // The Sabi Bot has no one behind it: thanked, and nothing kept.
      if (them === SABI_BOT_ID) return reply.code(202).send({ received: true });
      const now = new Date(clock.now());
      await withTransaction(pool, async (client) => {
        const exists = await client.query("SELECT 1 FROM users WHERE id = $1 AND status <> 'deleted'", [
          them,
        ]);
        if (!exists.rowCount) throw notFound('Player not found.');
        await client.query(
          `INSERT INTO player_reports (reported_id, reporter_id, reason, note, place, ref, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (reporter_id, reported_id) WHERE status = 'open'
             DO UPDATE SET reason = EXCLUDED.reason, note = EXCLUDED.note, place = EXCLUDED.place,
                           ref = EXCLUDED.ref, created_at = EXCLUDED.created_at`,
          [them, me, body.reason, body.note || null, body.place, body.ref ?? null, now],
        );
        const open = await client.query<{ reporters: number; first: string; username: string | null }>(
          `SELECT count(DISTINCT r.reporter_id)::int AS reporters, min(r.id)::text AS first, u.username
             FROM player_reports r JOIN users u ON u.id = r.reported_id
            WHERE r.reported_id = $1 AND r.status = 'open'
            GROUP BY u.username`,
          [them],
        );
        const { reporters, first, username } = open.rows[0]!;
        const reporter = (
          await client.query<{ username: string | null }>('SELECT username FROM users WHERE id = $1', [me])
        ).rows[0]?.username;
        await raiseStaffAlert(client, {
          kind: 'player_report',
          title: `🚩 ${reporter ?? 'A guest'} reported ${username ?? 'a guest'}`,
          body: `${REASON_WORDS[body.reason]}${body.note ? `: “${body.note}”` : ''}`,
          url: `/staff/player/${them}`,
          dedupeKey: `player_report:${me}:${them}:${now.getTime()}`,
          now: now.getTime(),
        });
        if (reporters >= REPORTERS_FOR_ALERT) {
          await raiseStaffAlert(client, {
            kind: 'problem',
            title: `${username ?? 'A guest'} was reported by ${reporters} players`,
            body: 'Look at the reports and the player before deciding.',
            url: '/player-reports',
            // Once per player until their reports are closed (the key holds the first open one).
            dedupeKey: `player_reports:${them}:${first}`,
            now: clock.now(),
          });
        }
      });
      return reply.code(202).send({ received: true });
    },
  );
}
