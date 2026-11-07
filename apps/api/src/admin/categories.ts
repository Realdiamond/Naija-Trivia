/**
 * The console's Categories page (the owner's ask of 7 Nov 2026: a new category in every list the
 * game shows, with nothing left out). Anyone with content.view sees every category, on or off,
 * with its live questions; editors and admins (content.publish) add one, rename or recolour it,
 * and switch it on or off, each with a reason in the audit log.
 *
 * A new category starts switched off, with its free practice pack made at once. It can be
 * switched on from CATEGORY_MIN_LIVE live questions; from then on duels offer it, party hosts
 * can pick it, practice lists its pack, the Daily can draw from it and the apps show its name,
 * emoji and colour. At least MIN_ACTIVE_CATEGORIES stay on, because duels offer three at a time.
 */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  AdminCategoryCreate,
  AdminCategoryUpdate,
  ErrorCode,
  type AdminCategoriesResponse,
  type AdminCategory,
} from '@sheyyousabi/shared-types';
import type { AppDeps } from '../app';
import { CATEGORY_MIN_LIVE, corePackId, MIN_ACTIVE_CATEGORIES } from '../content/categories';
import { withTransaction, type Pool, type PoolClient } from '../db';
import { conflict, notFound, parse } from '../errors';
import { writeAudit } from './audit';
import { requireAdmin, type AdminDeps } from './context';

const Params = z.object({ id: z.string().min(2).max(24) });

const SELECT = `
  SELECT c.id, c.name_en, c.name_pcm, c.emoji, c.color_hex, c.sort_order, c.active,
         (SELECT count(*)::int FROM questions q WHERE q.category_id = c.id AND q.status = 'live') AS live_questions
    FROM categories c`;

async function load(db: Pool | PoolClient, id: string): Promise<AdminCategory | null> {
  return (await db.query<AdminCategory>(`${SELECT} WHERE c.id = $1`, [id])).rows[0] ?? null;
}

export function adminCategoryRoutes(app: FastifyInstance, deps: AppDeps, ctx: AdminDeps): void {
  const { pool, clock } = deps;

  app.get('/admin/categories', async (request): Promise<AdminCategoriesResponse> => {
    await requireAdmin(request, ctx, 'content.view');
    const rows = await pool.query<AdminCategory>(`${SELECT} ORDER BY c.sort_order, c.id`);
    return { categories: rows.rows, min_live: CATEGORY_MIN_LIVE };
  });

  app.post('/admin/categories', async (request, reply): Promise<AdminCategory> => {
    const admin = await requireAdmin(request, ctx, 'content.publish');
    const input = parse(AdminCategoryCreate, request.body);
    const now = new Date(clock.now());
    await withTransaction(pool, async (client) => {
      const inserted = await client.query(
        `INSERT INTO categories (id, name_en, name_pcm, emoji, color_hex, sort_order, active)
         VALUES ($1, $2, $3, $4, $5, (SELECT coalesce(max(sort_order), 0) + 1 FROM categories), false)
         ON CONFLICT (id) DO NOTHING`,
        [
          input.id,
          input.name_en,
          input.name_pcm ?? input.name_en,
          input.emoji,
          input.color_hex.toUpperCase(),
        ],
      );
      if (inserted.rowCount === 0) {
        throw conflict(
          ErrorCode.conflict,
          'This category is already there',
          `There is already a category "${input.id}".`,
        );
      }
      // Its free practice pack, which lists once the category is on and has questions.
      await client.query(
        `INSERT INTO packs (id, slug, title, access, category_id, created_at, updated_at)
         VALUES ($1, $2, $3, 'free', $2, $4, $4) ON CONFLICT DO NOTHING`,
        [corePackId(input.id), input.id, input.name_en, now],
      );
      await writeAudit(client, {
        actor: admin.id,
        action: 'create_category',
        entity: 'category',
        entityId: input.id,
        reason: input.reason,
        after: { ...input, reason: undefined },
        ip: request.ip,
      });
    });
    reply.code(201);
    return (await load(pool, input.id))!;
  });

  app.patch('/admin/categories/:id', async (request): Promise<AdminCategory> => {
    const admin = await requireAdmin(request, ctx, 'content.publish');
    const { id } = parse(Params, request.params);
    const input = parse(AdminCategoryUpdate, request.body);
    return withTransaction(pool, async (client) => {
      // One change to the categories at a time, so two switch-offs can't leave too few on.
      await client.query('LOCK TABLE categories IN SHARE ROW EXCLUSIVE MODE');
      const before = await load(client, id);
      if (!before) throw notFound('There is no category with this id.');
      if (input.active === true && !before.active && before.live_questions < CATEGORY_MIN_LIVE) {
        throw conflict(
          ErrorCode.conflict,
          'Not enough questions yet',
          `${before.name_en} has ${before.live_questions} live questions; it needs ${CATEGORY_MIN_LIVE} before it is switched on.`,
        );
      }
      if (input.active === false && before.active) {
        const on = (
          await client.query<{ n: number }>('SELECT count(*)::int AS n FROM categories WHERE active')
        ).rows[0]!.n;
        if (on - 1 < MIN_ACTIVE_CATEGORIES) {
          throw conflict(
            ErrorCode.validation,
            'Too few categories would be left',
            `Duels offer ${MIN_ACTIVE_CATEGORIES} categories at a time, so at least ${MIN_ACTIVE_CATEGORIES} stay on.`,
          );
        }
      }
      await client.query(
        `UPDATE categories SET name_en = coalesce($2, name_en),
                name_pcm = CASE WHEN $3::boolean THEN $4 ELSE name_pcm END,
                emoji = coalesce($5, emoji), color_hex = coalesce($6, color_hex), active = coalesce($7, active)
          WHERE id = $1`,
        [
          id,
          input.name_en ?? null,
          input.name_pcm !== undefined,
          input.name_pcm ?? null,
          input.emoji ?? null,
          input.color_hex?.toUpperCase() ?? null,
          input.active ?? null,
        ],
      );
      // The core pack keeps the category's name.
      if (input.name_en) {
        await client.query('UPDATE packs SET title = $2, updated_at = $3 WHERE id = $1', [
          corePackId(id),
          input.name_en,
          new Date(clock.now()),
        ]);
      }
      const after = (await load(client, id))!;
      await writeAudit(client, {
        actor: admin.id,
        action:
          input.active === undefined || input.active === before.active
            ? 'update_category'
            : input.active
              ? 'switch_on_category'
              : 'switch_off_category',
        entity: 'category',
        entityId: id,
        reason: input.reason,
        before,
        after,
        ip: request.ip,
      });
      return after;
    });
  });
}
