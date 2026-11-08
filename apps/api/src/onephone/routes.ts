/**
 * One phone (the owner's ask of 8 Nov 2026): a party game on a single phone passed round the
 * room. The game itself runs on the phone, with no network; the server gives it what it plays
 * and pays for a finished game.
 *
 * - GET  /v1/one-phone/cards: every live word card of the categories that are on (Yarn Am and
 *   Show Am), which the app keeps for offline play.
 * - GET  /v1/one-phone/quiz: questions with their answers for Pass the Phone Quiz, as Practice
 *   does: never one in today's or a planned Daily, marked seen so the player's duels prefer
 *   others, family-safe for family-mode accounts, and a few sets an hour at most.
 * - POST /v1/one-phone/games: a finished game, once. It pays the phone's owner XP (never coins),
 *   a few games a day, and keeps the teams and scores for its Status picture.
 */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ONE_PHONE_XP_MIN_TURNS, watDate } from '@sheyyousabi/game-rules';
import {
  ErrorCode,
  OnePhoneGameRequest,
  type OnePhoneCardsResponse,
  type OnePhoneGameResponse,
  type OnePhoneQuizResponse,
  type PracticeQuestion,
} from '@sheyyousabi/shared-types';
import type { AppDeps } from '../app';
import { requireAuth } from '../auth/context';
import { withTransaction } from '../db';
import { rewardPlayer } from '../economy/rewards';
import { conflict, parse } from '../errors';
import { configOf } from '../liveops/store';
import { upcomingDailyQuestions } from '../practice/packs';
import { checkUsername } from '../profile/usernames';
import { watDayStart } from '../push/queue';

const DAY = 86_400_000;
/** Enough questions for the longest quiz (4 teams × 10), with a few spare. */
export const QUIZ_SET_SIZE = 48;
const MAX_CARDS = 3000;
const CLOCK_SKEW_MS = 5 * 60_000;

const QuizQuery = z.object({
  categories: z
    .string()
    .max(300)
    .transform((s) => [...new Set(s.split(',').filter(Boolean))])
    .pipe(z.array(z.string().min(2).max(24)).min(1).max(20)),
});

const perUser = (max: number, timeWindow: string) => ({
  config: {
    rateLimit: {
      max,
      timeWindow,
      keyGenerator: (request: { auth?: { userId: string } | null; ip: string }) =>
        request.auth?.userId ?? request.ip,
    },
  },
});

/** A team's name as its picture shows it: an offensive one becomes "Team N". */
export function cleanTeamName(name: string, index: number): string {
  const trimmed = name.trim().slice(0, 20);
  return trimmed && checkUsername(trimmed.replace(/\s+/g, '_')).ok ? trimmed : `Team ${index + 1}`;
}

export function onePhoneRoutes(app: FastifyInstance, deps: AppDeps): void {
  const { pool, clock } = deps;

  app.get('/v1/one-phone/cards', perUser(30, '1 minute'), async (request): Promise<OnePhoneCardsResponse> => {
    requireAuth(request);
    const rows = await pool.query<OnePhoneCardsResponse['cards'][number]>(
      `SELECT w.id, w.category_id, w.word, w.banned FROM word_cards w
         JOIN categories c ON c.id = w.category_id AND c.active
        WHERE w.status = 'live'
        ORDER BY w.category_id, w.id LIMIT ${MAX_CARDS}`,
    );
    return { cards: rows.rows };
  });

  app.get('/v1/one-phone/quiz', perUser(12, '1 hour'), async (request): Promise<OnePhoneQuizResponse> => {
    const { userId } = requireAuth(request);
    const { categories } = parse(QuizQuery, request.query);
    const now = clock.now();
    const today = watDate(now);
    const family =
      (await pool.query<{ family_mode: boolean }>('SELECT family_mode FROM users WHERE id = $1', [userId]))
        .rows[0]?.family_mode ?? true;
    const picked = await pool.query<PracticeQuestion & { id: string }>(
      `SELECT q.id, q.id AS qid, q.category_id, q.type, q.text, q.options, q.correct_index, q.fact, q.difficulty
         FROM questions q
        WHERE q.status = 'live' AND q.type IN ('mcq4', 'true_false')
          AND (q.valid_until IS NULL OR q.valid_until >= $1::date)
          AND (q.family_safe OR NOT $2)
          AND NOT (q.id = ANY($3::text[]))
          AND q.category_id = ANY($4::text[])
          AND EXISTS (SELECT 1 FROM categories c WHERE c.id = q.category_id AND c.active)
        ORDER BY EXISTS (SELECT 1 FROM user_question_seen s
                          WHERE s.user_id = $5 AND s.question_id = q.id AND s.seen_at > $6),
                 random()
        LIMIT ${QUIZ_SET_SIZE}`,
      [
        today,
        family,
        await upcomingDailyQuestions(pool, today),
        categories,
        userId,
        new Date(now - 30 * DAY),
      ],
    );
    // With their answers on the phone, these count as seen: duels prefer others.
    await pool.query(
      `INSERT INTO user_question_seen (user_id, question_id, seen_at) SELECT $1, unnest($2::text[]), $3
       ON CONFLICT (user_id, question_id) DO UPDATE SET seen_at = EXCLUDED.seen_at`,
      [userId, picked.rows.map((r) => r.id), new Date(now)],
    );
    return {
      questions: picked.rows.map((q) => ({
        qid: q.qid,
        category_id: q.category_id,
        type: q.type,
        text: q.text,
        options: q.options,
        correct_index: q.correct_index,
        fact: q.fact,
        difficulty: q.difficulty,
      })),
    };
  });

  app.post(
    '/v1/one-phone/games',
    perUser(20, '1 minute'),
    async (request, reply): Promise<OnePhoneGameResponse> => {
      const { userId } = requireAuth(request);
      const body = parse(OnePhoneGameRequest, request.body);
      const now = clock.now();
      const playedAt = Math.min(Date.parse(body.played_at), now + CLOCK_SKEW_MS);
      const config = await configOf(deps);
      const teams = body.teams.map((t, i) => ({ name: cleanTeamName(t.name, i), score: t.score }));

      const result = await withTransaction(pool, async (client) => {
        const inserted = await client.query(
          `INSERT INTO one_phone_games (id, user_id, game, teams, turns, categories, played_at, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (id) DO NOTHING`,
          [
            body.id,
            userId,
            body.game,
            JSON.stringify(teams),
            body.turns,
            body.categories,
            new Date(playedAt),
            new Date(now),
          ],
        );
        const row = (
          await client.query<{ user_id: string; xp: number }>(
            'SELECT user_id, xp FROM one_phone_games WHERE id = $1',
            [body.id],
          )
        ).rows[0]!;
        if (row.user_id !== userId) throw conflict(ErrorCode.conflict, 'This game was already sent');
        const level = async () =>
          (await client.query<{ level: number }>('SELECT level FROM users WHERE id = $1', [userId])).rows[0]
            ?.level ?? 1;
        const paidToday = (
          await client.query<{ n: number }>(
            'SELECT count(*)::int AS n FROM one_phone_games WHERE user_id = $1 AND xp > 0 AND created_at >= $2',
            [userId, new Date(watDayStart(now))],
          )
        ).rows[0]!.n;
        const capped = paidToday >= config['onephone.xp_games_per_day'];
        // Sent before: what it paid then.
        if (inserted.rowCount === 0) return { xp: row.xp, level: await level(), capped, repeat: true };
        const xp = !capped && body.turns >= ONE_PHONE_XP_MIN_TURNS ? config['onephone.xp_per_game'] : 0;
        if (xp === 0) return { xp, level: await level(), capped, repeat: false };
        const paid = await rewardPlayer(client, userId, {
          xp,
          coins: 0,
          config,
          reason: 'level_up',
          key: `one-phone:${body.id}:${userId}`,
          refType: 'one_phone',
          refId: body.id,
          now,
        });
        await client.query('UPDATE one_phone_games SET xp = $2 WHERE id = $1', [body.id, paid ? xp : 0]);
        return { xp: paid ? xp : 0, level: paid?.level ?? (await level()), capped: false, repeat: false };
      });
      reply.code(result.repeat ? 200 : 201);
      return { id: body.id, xp: result.xp, level: result.level, capped: result.capped };
    },
  );
}
