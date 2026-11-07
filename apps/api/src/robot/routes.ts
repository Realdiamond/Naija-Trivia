/**
 * The question robot's routes (the owner's ask of 7 Nov 2026), and the only ones a robot key
 * opens: the categories with how many questions each has and needs, every question already in a
 * category (so it doesn't repeat one), and adding researched drafts to the Question bank.
 *
 * What it adds is checked against the Question Bible like any import, lands "to check" with the
 * robot named as its writer, and waits for staff on the Question bank page; it can't approve,
 * publish, change or delete anything. Each batch raises a staff alert. One key may add
 * ROBOT_DAILY_LIMIT questions a Lagos day.
 */
import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  checkQuestion,
  normaliseQuestionText,
  QUESTION_LIMITS,
  watDate,
  type QuestionDraft,
} from '@sheyyousabi/game-rules';
import {
  ErrorCode,
  RobotAddRequest,
  type RobotAddResponse,
  type RobotCategoriesResponse,
  type RobotQuestion,
  type RobotTextsResponse,
} from '@sheyyousabi/shared-types';
import type { AppDeps } from '../app';
import { raiseStaffAlert } from '../admin/alerts';
import { writeAudit } from '../admin/audit';
import { CATEGORY_MIN_LIVE } from '../content/categories';
import { rowHash } from '../content/bankSync';
import { checkSources } from '../content/links';
import { withTransaction } from '../db';
import { ApiError, notFound, parse } from '../errors';
import { addedToday, requireRobot, ROBOT_DAILY_LIMIT } from './keys';

const LETTERS = ['a', 'b', 'c', 'd'] as const;
const CategoryParams = z.object({ id: z.string().regex(/^[a-z][a-z0-9_]{1,23}$/) });
const limit = { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } };

function draftOf(q: RobotQuestion): QuestionDraft {
  return {
    type: q.type,
    text: q.question.trim(),
    options: q.options.map((o) => o.trim()),
    correctIndex: q.type === 'closest_number' ? null : q.answer,
    numericAnswer: q.type === 'closest_number' ? q.answer : null,
    fact: q.fact.trim(),
    difficulty: q.difficulty,
    regionTag: q.region_tag,
    validUntil: q.valid_until,
    // The first link is the one the console keeps; the check wants a web link.
    sourceUrl: q.source_url.split('|')[0]!.trim(),
  };
}

/** The question as a row of the bank's CSV, like the branch's files. */
function rowOf(q: RobotQuestion, ref: string, keyName: string, today: string): Record<string, string> {
  const right = q.type === 'closest_number' ? String(q.answer) : (LETTERS[q.answer] ?? '');
  const notes = [`Written by the question robot (${keyName}).`, q.note?.trim()].filter(Boolean).join(' ');
  return {
    id: ref,
    category: q.category,
    subcategory: q.subcategory?.trim() ?? '',
    type: q.type,
    difficulty: String(q.difficulty),
    question: q.question.trim(),
    option_a: q.options[0]?.trim() ?? '',
    option_b: q.options[1]?.trim() ?? '',
    option_c: q.options[2]?.trim() ?? '',
    option_d: q.options[3]?.trim() ?? '',
    correct_option: right,
    fact: q.fact.trim(),
    family_safe: String(q.family_safe),
    valid_until: q.valid_until ?? '',
    region_tag: q.region_tag,
    status: 'draft',
    source_url: q.source_url.trim(),
    source_title: q.source_title?.trim() ?? '',
    added_on: today,
    review_status: 'to check',
    reviewer: '',
    review_notes: notes,
  };
}

export function robotRoutes(app: FastifyInstance, deps: AppDeps): void {
  const { pool, clock } = deps;

  app.get('/robot/bank/categories', limit, async (request): Promise<RobotCategoriesResponse> => {
    const key = await requireRobot(request, pool, clock.now());
    const rows = await pool.query<{
      id: string;
      name: string;
      active: boolean;
      live: number;
      waiting: number;
    }>(
      `SELECT c.id, c.name_en AS name, c.active,
              (SELECT count(*)::int FROM questions q WHERE q.category_id = c.id AND q.status = 'live') AS live,
              (SELECT count(*)::int FROM bank_questions b LEFT JOIN bank_reviews r ON r.ref = b.ref
                WHERE b.category_id = c.id AND b.removed_at IS NULL AND r.decision IS NULL) AS waiting
         FROM categories c ORDER BY c.sort_order, c.id`,
    );
    return {
      categories: rows.rows.map((c) => ({
        id: c.id,
        name: c.name,
        active: c.active,
        live_questions: c.live,
        waiting_in_bank: c.waiting,
        needed_to_switch_on: Math.max(0, CATEGORY_MIN_LIVE - c.live),
      })),
      added_today: await addedToday(pool, key.id, clock.now()),
      daily_limit: ROBOT_DAILY_LIMIT,
      limits: { question: QUESTION_LIMITS.text, option: QUESTION_LIMITS.option, fact: QUESTION_LIMITS.fact },
    };
  });

  app.get('/robot/bank/categories/:id/questions', limit, async (request): Promise<RobotTextsResponse> => {
    await requireRobot(request, pool, clock.now());
    const { id } = parse(CategoryParams, request.params);
    const exists = await pool.query('SELECT 1 FROM categories WHERE id = $1', [id]);
    if (exists.rowCount === 0) throw notFound(`There is no category "${id}".`);
    const texts = await pool.query<{ text: string }>(
      `SELECT text FROM questions WHERE category_id = $1 AND status <> 'retired'
       UNION
       SELECT row->>'question' FROM bank_questions WHERE category_id = $1 AND removed_at IS NULL`,
      [id],
    );
    return { category: id, questions: texts.rows.map((r) => r.text).filter(Boolean) };
  });

  app.post(
    '/robot/bank/questions',
    { ...limit, bodyLimit: 256 * 1024 },
    async (request, reply): Promise<RobotAddResponse> => {
      const now = clock.now();
      const key = await requireRobot(request, pool, now);
      const body = parse(RobotAddRequest, request.body);
      const already = await addedToday(pool, key.id, now);
      if (already + body.questions.length > ROBOT_DAILY_LIMIT) {
        throw new ApiError(
          429,
          ErrorCode.rateLimited,
          'Enough for today',
          `This key has added ${already} of its ${ROBOT_DAILY_LIMIT} questions today (Lagos time).`,
        );
      }

      const categories = new Map(
        (
          await pool.query<{ id: string; name: string }>('SELECT id, name_en AS name FROM categories')
        ).rows.map((c) => [c.id, c.name]),
      );
      // Every question already in the game or the bank, so nothing is added twice.
      const known = new Set(
        (
          await pool.query<{ text: string }>(
            `SELECT text FROM questions WHERE status <> 'retired'
             UNION ALL SELECT row->>'question' FROM bank_questions WHERE removed_at IS NULL`,
          )
        ).rows.map((r) => normaliseQuestionText(r.text ?? '')),
      );

      const result: RobotAddResponse = {
        added: [],
        refused: [],
        added_today: already,
        daily_limit: ROBOT_DAILY_LIMIT,
      };
      const today = watDate(now);
      const rows: Array<{ ref: string; category: string; row: Record<string, string> }> = [];
      // Every source link must open (the owner's ask), checked all at once: 50 questions one
      // after another could outlast the router's 30 seconds.
      const links = await Promise.all(
        body.questions.map((q) => checkSources(deps.linkChecker, q.source_url)),
      );
      for (const [index, q] of body.questions.entries()) {
        const reasons: string[] = [];
        if (!categories.has(q.category)) reasons.push(`There is no category "${q.category}".`);
        const wanted = q.type === 'mcq4' ? 4 : q.type === 'true_false' ? 2 : 0;
        if (
          q.type !== 'closest_number' &&
          (!Number.isInteger(q.answer) || q.answer < 0 || q.answer >= wanted)
        ) {
          reasons.push(`answer must be the right option's place, 0 to ${wanted - 1}.`);
        }
        reasons.push(...checkQuestion(draftOf(q), { forReview: true }).errors);
        const link = links[index]!;
        if (link.status !== 'ok') {
          reasons.push(
            link.status === 'broken'
              ? `The source link doesn't work: ${link.detail}. Use a page that opens.`
              : `The source link couldn't be opened by our check: ${link.detail}. Use a page that opens for everyone.`,
          );
        }
        const text = normaliseQuestionText(q.question);
        if (known.has(text)) reasons.push('The same question is already in the game or the bank.');
        if (reasons.length === 0) {
          const similar = await pool.query<{ id: string }>(
            `SELECT id FROM questions WHERE status <> 'retired' AND text % $1 AND similarity(text, $1) > 0.8 LIMIT 1`,
            [q.question.trim()],
          );
          if (similar.rows[0]) reasons.push(`It reads like ${similar.rows[0].id}, already in the game.`);
        }
        if (reasons.length > 0) {
          result.refused.push({ index, question: q.question, reasons: [...new Set(reasons)] });
          continue;
        }
        known.add(text);
        const ref = `RB-${q.category.toUpperCase().replace(/_/g, '').slice(0, 6)}-${randomBytes(4).toString('hex').toUpperCase()}`;
        rows.push({ ref, category: q.category, row: rowOf(q, ref, key.name, today) });
      }

      if (rows.length > 0) {
        await withTransaction(pool, async (client) => {
          for (const r of rows) {
            await client.query(
              `INSERT INTO bank_questions (ref, category_id, source_file, row, row_hash, first_seen_at, changed_at, seen_at,
                                           robot_key_id, link_status, link_detail, link_checked_at)
               VALUES ($1, $2, 'robot', $3::jsonb, $4, $5, $5, $5, $6, 'ok', 'it opens', $5)`,
              [r.ref, r.category, JSON.stringify(r.row), rowHash(r.row), new Date(now), key.id],
            );
          }
          const byCategory = new Map<string, number>();
          for (const r of rows) byCategory.set(r.category, (byCategory.get(r.category) ?? 0) + 1);
          const counts = [...byCategory].map(([c, n]) => `${categories.get(c) ?? c} ${n}`).join(', ');
          await writeAudit(client, {
            actor: 'robot',
            action: 'robot_add_questions',
            entity: 'robot_key',
            entityId: key.id,
            after: { added: rows.length, refused: result.refused.length, refs: rows.map((r) => r.ref) },
            ip: request.ip,
          });
          await raiseStaffAlert(client, {
            kind: 'bank_robot',
            title: `The question robot added ${rows.length} ${rows.length === 1 ? 'question' : 'questions'}`,
            body: `${counts}. They wait in the Question bank for a check.`,
            now,
          });
        });
      }
      result.added = rows.map((r) => ({ ref: r.ref, question: r.row.question! }));
      result.added_today = already + rows.length;
      void reply.code(rows.length > 0 ? 201 : 200);
      return result;
    },
  );
}
