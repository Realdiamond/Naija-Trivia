/**
 * The console's Word cards page (One phone, the owner's ask of 8 Nov 2026): the cards Yarn Am
 * and Show Am play, a word and the three words the explainer may not say. Anyone with
 * content.view sees them by category; editors and admins (content.publish) add, edit and switch
 * them off, each change in the audit log. Phones pick up the change the next time they load the
 * cards.
 */
import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  AdminWordCardCreate,
  AdminWordCardUpdate,
  ErrorCode,
  type AdminWordCard,
  type AdminWordCardsResponse,
} from '@sheyyousabi/shared-types';
import type { AppDeps } from '../app';
import { withTransaction, type Pool, type PoolClient } from '../db';
import { conflict, notFound, parse } from '../errors';
import { writeAudit } from './audit';
import { requireAdmin, type AdminDeps } from './context';

const Params = z.object({ id: z.string().min(3).max(40) });
const Query = z.object({ category: z.string().min(2).max(24).optional() });

const SELECT = `SELECT id, category_id, word, banned, status, updated_at FROM word_cards`;

interface Row {
  id: string;
  category_id: string;
  word: string;
  banned: string[];
  status: 'live' | 'off';
  updated_at: Date;
}

const view = (r: Row): AdminWordCard => ({ ...r, updated_at: r.updated_at.toISOString() });

async function load(db: Pool | PoolClient, id: string): Promise<Row | null> {
  return (await db.query<Row>(`${SELECT} WHERE id = $1`, [id])).rows[0] ?? null;
}

/** The same word twice in a category, or a banned word that is the word itself. */
function checkCard(word: string, banned: string[]): void {
  const words = new Set(word.toLowerCase().split(/\s+/));
  const clash = banned.find((b) =>
    b
      .toLowerCase()
      .split(/\s+/)
      .some((w) => words.has(w)),
  );
  if (clash) {
    throw conflict(
      ErrorCode.validation,
      'A banned word repeats the word',
      `"${clash}" is part of "${word}" already: the explainer can't say it anyway. Pick another.`,
    );
  }
  if (new Set(banned.map((b) => b.toLowerCase())).size !== banned.length) {
    throw conflict(
      ErrorCode.validation,
      'The banned words must differ',
      'Pick three different banned words.',
    );
  }
}

function duplicate(error: unknown): boolean {
  return (error as { code?: string }).code === '23505';
}

export function adminWordCardRoutes(app: FastifyInstance, deps: AppDeps, ctx: AdminDeps): void {
  const { pool, clock } = deps;

  app.get('/admin/word-cards', async (request): Promise<AdminWordCardsResponse> => {
    await requireAdmin(request, ctx, 'content.view');
    const { category } = parse(Query, request.query);
    const [cards, live] = await Promise.all([
      pool.query<Row>(
        `${SELECT} WHERE ($1::text IS NULL OR category_id = $1) ORDER BY category_id, lower(word) LIMIT 3000`,
        [category ?? null],
      ),
      pool.query<{ category_id: string; n: number }>(
        "SELECT category_id, count(*)::int AS n FROM word_cards WHERE status = 'live' GROUP BY category_id",
      ),
    ]);
    return {
      cards: cards.rows.map(view),
      live: Object.fromEntries(live.rows.map((r) => [r.category_id, r.n])),
    };
  });

  app.post('/admin/word-cards', async (request, reply): Promise<AdminWordCard> => {
    const admin = await requireAdmin(request, ctx, 'content.publish');
    const input = parse(AdminWordCardCreate, request.body);
    checkCard(input.word, input.banned);
    const id = `wc_${randomBytes(8).toString('hex')}`;
    const now = new Date(clock.now());
    const card = await withTransaction(pool, async (client) => {
      const category = await client.query('SELECT 1 FROM categories WHERE id = $1', [input.category_id]);
      if (category.rowCount === 0) throw notFound('There is no category with this id.');
      try {
        await client.query(
          `INSERT INTO word_cards (id, category_id, word, banned, created_by, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $6)`,
          [id, input.category_id, input.word, input.banned, admin.id, now],
        );
      } catch (error) {
        if (duplicate(error)) {
          throw conflict(
            ErrorCode.conflict,
            'This word is already there',
            `"${input.word}" is in this category already.`,
          );
        }
        throw error;
      }
      await writeAudit(client, {
        actor: admin.id,
        action: 'create_word_card',
        entity: 'word_card',
        entityId: id,
        after: input,
        ip: request.ip,
      });
      return (await load(client, id))!;
    });
    reply.code(201);
    return view(card);
  });

  app.patch('/admin/word-cards/:id', async (request): Promise<AdminWordCard> => {
    const admin = await requireAdmin(request, ctx, 'content.publish');
    const { id } = parse(Params, request.params);
    const input = parse(AdminWordCardUpdate, request.body);
    return withTransaction(pool, async (client) => {
      const before = await load(client, id);
      if (!before) throw notFound('There is no word card with this id.');
      const word = input.word ?? before.word;
      const banned = input.banned ?? before.banned;
      checkCard(word, banned);
      try {
        await client.query(
          'UPDATE word_cards SET word = $2, banned = $3, status = $4, updated_at = $5 WHERE id = $1',
          [id, word, banned, input.status ?? before.status, new Date(clock.now())],
        );
      } catch (error) {
        if (duplicate(error)) {
          throw conflict(
            ErrorCode.conflict,
            'This word is already there',
            `"${word}" is in this category already.`,
          );
        }
        throw error;
      }
      const after = (await load(client, id))!;
      await writeAudit(client, {
        actor: admin.id,
        action: 'update_word_card',
        entity: 'word_card',
        entityId: id,
        before: view(before),
        after: view(after),
        ip: request.ip,
      });
      return view(after);
    });
  });
}
