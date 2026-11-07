/**
 * Categories come from the database only (the owner's ask of 7 Nov 2026): staff add one on the
 * console, it starts off with its practice pack made, switches on once it has enough live
 * questions, and is then in the lists players see. Ids no category has are refused.
 */
import { randomInt } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type {
  AdminCategoriesResponse,
  AdminCategory,
  AdminRole,
  CategoriesResponse,
  PacksResponse,
} from '@sheyyousabi/shared-types';
import { SYSTEM_ADMIN_ID } from '../src/admin/permissions';
import { AdminSessions } from '../src/admin/sessions';
import { CATEGORY_MIN_LIVE } from '../src/content/categories';
import { newId } from '../src/ids';
import { bearer, createTestApp, signInGuest } from './helpers';

const ID = `camp${randomInt(1e6)}`;

let t: Awaited<ReturnType<typeof createTestApp>>;
let sessions: AdminSessions;
beforeAll(async () => {
  t = await createTestApp();
  sessions = new AdminSessions(t.redis, t.clock.now);
  await t.pool.query(
    `INSERT INTO admin_users (id, email, name, status) VALUES ($1, 'system@sheyyousabi.invalid', 'System', 'removed')
     ON CONFLICT (id) DO NOTHING`,
    [SYSTEM_ADMIN_ID],
  );
});
afterAll(async () => {
  // Leave the shared database as it was: other files count and draw from the categories.
  await t.pool.query('DELETE FROM practice_sets WHERE pack_id = $1', [`pk_core_${ID}`]);
  await t.pool.query('DELETE FROM questions WHERE category_id = $1', [ID]);
  await t.pool.query('DELETE FROM packs WHERE category_id = $1', [ID]);
  await t.pool.query('DELETE FROM categories WHERE id = $1', [ID]);
  await t.close();
});

async function staff(roles: AdminRole[]): Promise<string> {
  const id = newId('adm');
  await t.pool.query('INSERT INTO admin_users (id, email, name) VALUES ($1, $2, $3)', [
    id,
    `categories-${randomInt(1e9)}@sheyyousabi.app`,
    roles.join('+'),
  ]);
  for (const role of roles) {
    await t.pool.query('INSERT INTO admin_role_grants (admin_id, role, granted_by) VALUES ($1, $2, $3)', [
      id,
      role,
      SYSTEM_ADMIN_ID,
    ]);
  }
  return (await sessions.create(id)).token;
}

const send = (token: string, method: 'GET' | 'POST' | 'PATCH' | 'PUT', url: string, payload?: object) =>
  t.app.inject({ method, url, payload, headers: bearer(token) });

async function addLiveQuestions(n: number) {
  for (let i = 0; i < n; i++) {
    const id = `q_${ID}_${i}`;
    await t.pool.query(
      `INSERT INTO questions (id, external_ref, category_id, type, text, options, correct_index, difficulty, status,
                              family_safe, fact)
       VALUES ($1, $1, $2, 'mcq4', $3, $4::jsonb, 0, 2, 'live', true, 'A fact.')`,
      [id, ID, `Campus question ${i}? (${id})`, JSON.stringify(['One', 'Two', 'Three', 'Four'])],
    );
  }
}

describe('categories on the console', () => {
  it('adds a category off with its pack, switches it on once it has questions, and the game lists it', async () => {
    const editor = await staff(['editor']);
    const writer = await staff(['writer']);
    const newOne = { id: ID, name_en: 'Campus Life', emoji: '🎓', color_hex: '#2e86c1', reason: 'New pack' };

    expect((await send(writer, 'POST', '/admin/categories', newOne)).statusCode).toBe(403);
    const created = await send(editor, 'POST', '/admin/categories', newOne);
    expect(created.statusCode, created.body).toBe(201);
    expect(created.json()).toMatchObject({
      id: ID,
      name_en: 'Campus Life',
      name_pcm: 'Campus Life',
      color_hex: '#2E86C1',
      active: false,
      live_questions: 0,
    });
    expect((await send(editor, 'POST', '/admin/categories', newOne)).statusCode).toBe(409);
    expect(
      (await t.pool.query('SELECT title, access FROM packs WHERE id = $1', [`pk_core_${ID}`])).rows,
    ).toEqual([{ title: 'Campus Life', access: 'free' }]);

    // Everyone on the console sees it; players don't, while it is off.
    const listed = (await send(writer, 'GET', '/admin/categories')).json() as AdminCategoriesResponse;
    expect(listed.min_live).toBe(CATEGORY_MIN_LIVE);
    expect(listed.categories.find((c) => c.id === ID)?.active).toBe(false);
    const forPlayers = async () =>
      (
        (await t.app.inject({ method: 'GET', url: '/v1/categories' })).json() as CategoriesResponse
      ).categories.map((c) => c.id);
    expect(await forPlayers()).not.toContain(ID);

    // Too few questions to be switched on.
    await addLiveQuestions(CATEGORY_MIN_LIVE - 1);
    const early = await send(editor, 'PATCH', `/admin/categories/${ID}`, { active: true, reason: 'Ready?' });
    expect(early.statusCode).toBe(409);
    expect(early.json().detail).toContain(`needs ${CATEGORY_MIN_LIVE}`);

    await t.pool.query(
      `INSERT INTO questions (id, external_ref, category_id, type, text, options, correct_index, difficulty, status,
                              family_safe, fact)
       VALUES ($1, $1, $2, 'mcq4', 'The last campus question?', $3::jsonb, 0, 2, 'live', true, 'A fact.')`,
      [`q_${ID}_last`, ID, JSON.stringify(['One', 'Two', 'Three', 'Four'])],
    );
    const on = await send(editor, 'PATCH', `/admin/categories/${ID}`, {
      active: true,
      name_pcm: 'Campus Matter',
      reason: 'Questions are in',
    });
    expect(on.statusCode, on.body).toBe(200);
    expect(on.json() as AdminCategory).toMatchObject({
      active: true,
      name_pcm: 'Campus Matter',
      live_questions: 30,
    });

    // Now in the players' lists: the categories, and its practice pack.
    expect(await forPlayers()).toContain(ID);
    const guest = await signInGuest(t.app);
    const packs = (
      await t.app.inject({ method: 'GET', url: '/v1/packs', headers: bearer(guest.access) })
    ).json() as PacksResponse;
    expect(packs.packs.find((p) => p.category_id === ID)).toMatchObject({
      title: 'Campus Life',
      access: 'free',
    });

    // Off again: gone from the lists, and the audit log has each step with its reason.
    expect(
      (await send(editor, 'PATCH', `/admin/categories/${ID}`, { active: false, reason: 'Pause' })).statusCode,
    ).toBe(200);
    expect(await forPlayers()).not.toContain(ID);
    const audit = await t.pool.query(
      "SELECT action, reason FROM admin_audit_log WHERE entity = 'category' AND entity_id = $1 ORDER BY id",
      [ID],
    );
    expect(audit.rows).toEqual([
      { action: 'create_category', reason: 'New pack' },
      { action: 'switch_on_category', reason: 'Questions are in' },
      { action: 'switch_off_category', reason: 'Pause' },
    ]);
  });

  it('keeps at least three categories on', async () => {
    const editor = await staff(['editor']);
    const on = (
      (await send(editor, 'GET', '/admin/categories')).json() as AdminCategoriesResponse
    ).categories.filter((c) => c.active);
    const switchedOff: string[] = [];
    try {
      for (const c of on.slice(0, on.length - 3)) {
        expect(
          (await send(editor, 'PATCH', `/admin/categories/${c.id}`, { active: false, reason: 'Test' }))
            .statusCode,
        ).toBe(200);
        switchedOff.push(c.id);
      }
      const last = on.at(-1)!;
      const refused = await send(editor, 'PATCH', `/admin/categories/${last.id}`, {
        active: false,
        reason: 'Test',
      });
      expect(refused.statusCode).toBe(409);
      expect(refused.json().detail).toContain('at least 3 stay on');
    } finally {
      await t.pool.query('UPDATE categories SET active = true WHERE id = ANY($1)', [switchedOff]);
    }
  });

  it('refuses ids no category has, for staff and packs', async () => {
    const owner = await staff(['owner']);
    const member = await t.pool.query<{ id: string }>('SELECT id FROM admin_users WHERE id <> $1 LIMIT 1', [
      SYSTEM_ADMIN_ID,
    ]);
    const staffRes = await send(owner, 'PUT', `/admin/staff/${member.rows[0]!.id}/categories`, {
      categories: ['nothere'],
    });
    expect(staffRes.statusCode).toBe(400);
    expect(staffRes.json().detail).toContain('There is no category "nothere"');
    const pack = await send(owner, 'POST', '/admin/packs', {
      slug: `nothere-${randomInt(1e6)}`,
      title: 'Nothing',
      description: null,
      access: 'free',
      price_coins: null,
      category_id: 'nothere',
      starts_at: null,
      ends_at: null,
      active: false,
    });
    expect(pack.statusCode).toBe(400);
  });
});
