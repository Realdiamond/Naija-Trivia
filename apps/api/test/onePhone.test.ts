/**
 * One phone (the owner's ask of 8 Nov 2026): the word cards and quiz questions a phone plays
 * offline, a finished game paying its owner XP a few times a day, its Status picture, and the
 * console's Word cards page.
 */
import { randomInt, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type {
  AdminRole,
  AdminWordCard,
  AdminWordCardsResponse,
  OnePhoneCardsResponse,
  OnePhoneGameResponse,
  OnePhoneQuizResponse,
} from '@sheyyousabi/shared-types';
import { SYSTEM_ADMIN_ID } from '../src/admin/permissions';
import { AdminSessions } from '../src/admin/sessions';
import { newId } from '../src/ids';
import { bearer, createTestApp, signInGuest } from './helpers';

const CATEGORY = `phone${randomInt(1e6)}`;
const OFF = `phoneoff${randomInt(1e6)}`;

let t: Awaited<ReturnType<typeof createTestApp>>;
let sessions: AdminSessions;
const made: string[] = [];
let dailyQuestion: string;

async function question(n: number, familySafe = true): Promise<string> {
  const id = `q_${CATEGORY}_${n}`;
  made.push(id);
  await t.pool.query(
    `INSERT INTO questions (id, external_ref, category_id, type, text, options, correct_index, difficulty, status,
                            family_safe, fact)
     VALUES ($1, $1, $2, 'mcq4', $3, $4::jsonb, 1, 2, 'live', $5, 'A fact.')`,
    [id, CATEGORY, `One phone question ${n}?`, JSON.stringify(['A', 'B', 'C', 'D']), familySafe],
  );
  return id;
}

async function staff(roles: AdminRole[]): Promise<string> {
  const id = newId('adm');
  await t.pool.query('INSERT INTO admin_users (id, email, name) VALUES ($1, $2, $3)', [
    id,
    `words-${randomInt(1e9)}@sheyyousabi.app`,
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

const send = (token: string, method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object) =>
  t.app.inject({ method, url, payload, headers: bearer(token) });

beforeAll(async () => {
  t = await createTestApp();
  sessions = new AdminSessions(t.redis, t.clock.now);
  await t.pool.query(
    `INSERT INTO admin_users (id, email, name, status) VALUES ($1, 'system@sheyyousabi.invalid', 'System', 'removed')
     ON CONFLICT (id) DO NOTHING`,
    [SYSTEM_ADMIN_ID],
  );
  await t.pool.query(
    `INSERT INTO categories (id, name_en, active, sort_order) VALUES ($1, 'One phone test', true, 97),
                                                                    ($2, 'Switched off', false, 96)`,
    [CATEGORY, OFF],
  );
  t.clock.t = Date.UTC(2029, 0, 10, 10);
  for (let n = 0; n < 6; n++) await question(n);
  await question(6, false);
  dailyQuestion = await question(7);
  await t.pool.query(
    `INSERT INTO daily_challenges (id, play_date, question_ids) VALUES ($1, '2029-01-11', $2)`,
    [990_000 + randomInt(9_000), [dailyQuestion, 'x2', 'x3', 'x4', 'x5', 'x6', 'x7']],
  );
  await t.pool.query(
    `INSERT INTO word_cards (id, category_id, word, banned, status, created_by) VALUES
       ($1, $3, 'Danfo test', ARRAY['Bus', 'Yellow', 'Lagos'], 'live', 'test'),
       ($2, $3, 'Old card', ARRAY['One', 'Two', 'Three'], 'off', 'test'),
       ($4, $5, 'Hidden', ARRAY['One', 'Two', 'Three'], 'live', 'test')`,
    [`wc_${CATEGORY}_1`, `wc_${CATEGORY}_2`, CATEGORY, `wc_${OFF}_1`, OFF],
  );
});

afterAll(async () => {
  await t.pool.query('DELETE FROM word_cards WHERE category_id = ANY($1)', [[CATEGORY, OFF]]);
  await t.pool.query('DELETE FROM daily_challenges WHERE $1 = ANY(question_ids)', [dailyQuestion]);
  await t.pool.query('DELETE FROM user_question_seen WHERE question_id = ANY($1)', [made]);
  await t.pool.query('DELETE FROM questions WHERE id = ANY($1)', [made]);
  await t.pool.query('DELETE FROM categories WHERE id = ANY($1)', [[CATEGORY, OFF]]);
  await t.close();
});

describe('One phone for players', () => {
  it('gives every live card of the categories that are on, the starter deck included', async () => {
    const guest = await signInGuest(t.app);
    const res = await t.app.inject({
      method: 'GET',
      url: '/v1/one-phone/cards',
      headers: bearer(guest.access),
    });
    expect(res.statusCode, res.body).toBe(200);
    const { cards } = res.json() as OnePhoneCardsResponse;
    const mine = cards.filter((c) => c.category_id === CATEGORY);
    expect(mine).toEqual([
      {
        id: `wc_${CATEGORY}_1`,
        category_id: CATEGORY,
        word: 'Danfo test',
        banned: ['Bus', 'Yellow', 'Lagos'],
      },
    ]);
    expect(cards.some((c) => c.category_id === OFF)).toBe(false);
    // The starter deck, in the categories that are on (Sport waits for its questions).
    expect(cards.filter((c) => c.category_id === 'food').length).toBeGreaterThanOrEqual(20);
    expect(cards.find((c) => c.word === 'Jollof rice')?.banned).toEqual(['Party', 'Tomato', 'Ghana']);
    expect((await t.app.inject({ method: 'GET', url: '/v1/one-phone/cards' })).statusCode).toBe(401);
  });

  it('gives quiz questions with their answers, never a planned Daily one, and marks them seen', async () => {
    const guest = await signInGuest(t.app);
    await t.pool.query('UPDATE users SET family_mode = true WHERE id = $1', [guest.user.id]);
    const res = await t.app.inject({
      method: 'GET',
      url: `/v1/one-phone/quiz?categories=${CATEGORY}`,
      headers: bearer(guest.access),
    });
    expect(res.statusCode, res.body).toBe(200);
    const { questions } = res.json() as OnePhoneQuizResponse;
    // Six family-safe ones: not the adult one, not tomorrow's Daily question.
    expect(questions.map((q) => q.qid).sort()).toEqual(made.slice(0, 6).sort());
    expect(questions[0]).toMatchObject({
      category_id: CATEGORY,
      options: ['A', 'B', 'C', 'D'],
      correct_index: 1,
    });
    const seen = await t.pool.query('SELECT count(*)::int AS n FROM user_question_seen WHERE user_id = $1', [
      guest.user.id,
    ]);
    expect(seen.rows[0].n).toBe(6);
    const bad = await t.app.inject({
      method: 'GET',
      url: '/v1/one-phone/quiz',
      headers: bearer(guest.access),
    });
    expect(bad.statusCode).toBe(400);
  });

  it('pays the phone owner XP for a finished game, once, a few games a day, and draws its picture', async () => {
    const guest = await signInGuest(t.app);
    const game = (
      turns = 6,
      teams = [
        { name: 'Team Green', score: 14 },
        { name: 'Team White', score: 11 },
      ],
    ) => ({
      id: randomUUID(),
      game: 'yarn',
      teams,
      turns,
      categories: ['food'],
      played_at: new Date(t.clock.now()).toISOString(),
    });
    const post = (body: object) =>
      t.app.inject({
        method: 'POST',
        url: '/v1/one-phone/games',
        headers: bearer(guest.access),
        payload: body,
      });

    const first = game(6, [
      { name: 'Team Green', score: 14 },
      { name: 'shit squad', score: 11 },
    ]);
    const res = await post(first);
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json() as OnePhoneGameResponse).toEqual({ id: first.id, xp: 30, level: 1, capped: false });
    // Sent again (a retry): what it paid the first time, nothing more.
    const again = await post(first);
    expect([again.statusCode, again.json().xp]).toEqual([200, 30]);
    const user = await t.pool.query('SELECT xp FROM users WHERE id = $1', [guest.user.id]);
    expect(Number(user.rows[0].xp)).toBe(30);
    // A name that isn't allowed never reaches the picture.
    const stored = await t.pool.query('SELECT teams FROM one_phone_games WHERE id = $1', [first.id]);
    expect(stored.rows[0].teams).toEqual([
      { name: 'Team Green', score: 14 },
      { name: 'Team 2', score: 11 },
    ]);

    // Too short a game pays nothing; three a day pay, the fourth doesn't.
    expect((await post(game(2))).json().xp).toBe(0);
    expect((await post(game())).json().xp).toBe(30);
    expect((await post(game())).json().xp).toBe(30);
    expect((await post(game())).json()).toMatchObject({ xp: 0, capped: true });

    const picture = await t.app.inject({
      method: 'GET',
      url: `/v1/share/one-phone/${first.id}/card.png`,
      headers: bearer(guest.access),
    });
    expect([picture.statusCode, picture.headers['content-type']]).toEqual([200, 'image/png']);
    // Only for the phone that played it.
    const other = await signInGuest(t.app);
    const theirs = await t.app.inject({
      method: 'GET',
      url: `/v1/share/one-phone/${first.id}/card.png`,
      headers: bearer(other.access),
    });
    expect(theirs.statusCode).toBe(404);
    const stolen = await t.app.inject({
      method: 'POST',
      url: '/v1/one-phone/games',
      headers: bearer(other.access),
      payload: first,
    });
    expect(stolen.statusCode).toBe(409);
  });
});

describe('Word cards on the console', () => {
  it('lists cards, lets editors add, change and switch them off, and audits each change', async () => {
    const editor = await staff(['editor']);
    const viewer = await staff(['analyst']);
    const list = await send(editor, 'GET', `/admin/word-cards?category=${CATEGORY}`);
    expect(list.statusCode, list.body).toBe(200);
    const body = list.json() as AdminWordCardsResponse;
    expect(body.cards.map((c) => [c.word, c.status])).toEqual([
      ['Danfo test', 'live'],
      ['Old card', 'off'],
    ]);
    expect(body.live[CATEGORY]).toBe(1);

    const add = (payload: object) => send(editor, 'POST', '/admin/word-cards', payload);
    const made = await add({ category_id: CATEGORY, word: 'Okada test', banned: ['Bike', 'Ride', 'Motor'] });
    expect(made.statusCode, made.body).toBe(201);
    const card = made.json() as AdminWordCard;
    expect(card).toMatchObject({ word: 'Okada test', status: 'live' });
    // The same word again, a banned word that repeats the word, or the same banned word twice.
    expect(
      (await add({ category_id: CATEGORY, word: 'okada TEST', banned: ['A', 'B', 'C'] })).statusCode,
    ).toBe(409);
    expect(
      (await add({ category_id: CATEGORY, word: 'Keke ride', banned: ['Ride', 'B', 'C'] })).statusCode,
    ).toBe(409);
    expect((await add({ category_id: CATEGORY, word: 'Keke', banned: ['A', 'a', 'C'] })).statusCode).toBe(
      409,
    );
    expect((await add({ category_id: 'nope', word: 'Keke', banned: ['A', 'B', 'C'] })).statusCode).toBe(404);
    // Looking is fine; changing needs content.publish.
    expect(
      (
        await send(viewer, 'POST', '/admin/word-cards', {
          category_id: CATEGORY,
          word: 'X',
          banned: ['A', 'B', 'C'],
        })
      ).statusCode,
    ).toBe(403);

    const off = await send(editor, 'PATCH', `/admin/word-cards/${card.id}`, {
      status: 'off',
      banned: ['Bike', 'Ride', 'Helmet'],
    });
    expect(off.statusCode, off.body).toBe(200);
    expect(off.json()).toMatchObject({ status: 'off', banned: ['Bike', 'Ride', 'Helmet'] });
    const guest = await signInGuest(t.app);
    const cards = (
      await t.app.inject({ method: 'GET', url: '/v1/one-phone/cards', headers: bearer(guest.access) })
    ).json() as OnePhoneCardsResponse;
    expect(cards.cards.some((c) => c.id === card.id)).toBe(false);

    const audit = await t.pool.query(
      "SELECT action FROM admin_audit_log WHERE entity = 'word_card' AND entity_id = $1 ORDER BY id",
      [card.id],
    );
    expect(audit.rows.map((r) => r.action)).toEqual(['create_word_card', 'update_word_card']);
  });
});
