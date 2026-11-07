/**
 * The question robot (the owner's ask of 7 Nov 2026): an owner makes its key on the console; the
 * key opens the robot's bank routes and nothing else; what it adds waits "to check" in the
 * Question bank, checked like any import; a revoked key stops at once.
 */
import { randomInt } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type {
  AdminBankListResponse,
  AdminRobotKeyCreated,
  AdminRobotKeysResponse,
  AdminRole,
  RobotAddResponse,
  RobotCategoriesResponse,
  RobotQuestion,
  RobotTextsResponse,
} from '@sheyyousabi/shared-types';
import { SYSTEM_ADMIN_ID } from '../src/admin/permissions';
import { AdminSessions } from '../src/admin/sessions';
import { newId } from '../src/ids';
import { checkBankLinks } from '../src/jobs/bankLinks';
import { ROBOT_DAILY_LIMIT } from '../src/robot/keys';
import { bearer, createTestApp, signInGuest, testLinkChecker } from './helpers';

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
  await t.close();
});

async function staff(roles: AdminRole[]): Promise<string> {
  const id = newId('adm');
  await t.pool.query('INSERT INTO admin_users (id, email, name) VALUES ($1, $2, $3)', [
    id,
    `robot-${randomInt(1e9)}@sheyyousabi.app`,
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

const send = (token: string, method: 'GET' | 'POST', url: string, payload?: object) =>
  t.app.inject({ method, url, payload, headers: bearer(token) });

const question = (over: Partial<RobotQuestion> = {}): RobotQuestion => ({
  category: 'food',
  type: 'mcq4',
  difficulty: 2,
  question: `Which soup does the robot test ${randomInt(1e9)} cook with melon seeds?`,
  options: ['Egusi', 'Ogbono', 'Afang', 'Banga'],
  answer: 0,
  fact: 'Egusi is the seed of a melon, ground and cooked into a thick soup.',
  family_safe: true,
  valid_until: null,
  region_tag: 'ALL',
  source_url: 'https://en.wikipedia.org/wiki/Egusi',
  source_title: 'Egusi - Wikipedia',
  ...over,
});

async function makeKey(owner: string): Promise<AdminRobotKeyCreated> {
  const made = await send(owner, 'POST', '/admin/robot-keys', {
    name: 'Daily robot',
    reason: 'Start the robot',
  });
  expect(made.statusCode, made.body).toBe(201);
  return made.json() as AdminRobotKeyCreated;
}

describe('the question robot', () => {
  it('is made by an owner, seen once, and opens the robot routes only', async () => {
    const owner = await staff(['owner']);
    const editor = await staff(['editor']);
    expect(
      (await send(editor, 'POST', '/admin/robot-keys', { name: 'Mine', reason: 'Try' })).statusCode,
    ).toBe(403);
    const made = await makeKey(owner);
    expect(made.key).toMatch(/^syr_[A-Za-z0-9_-]{40}$/);
    expect(made.prefix).toBe(made.key.slice(0, 10));

    // The list never shows the key again.
    const listed = (await send(owner, 'GET', '/admin/robot-keys')).json() as AdminRobotKeysResponse;
    expect(JSON.stringify(listed)).not.toContain(made.key);
    expect(listed.keys.find((k) => k.id === made.id)).toMatchObject({
      name: 'Daily robot',
      revoked_at: null,
    });
    const stored = await t.pool.query('SELECT key_hash FROM robot_keys WHERE id = $1', [made.id]);
    expect(stored.rows[0].key_hash).not.toContain(made.key);

    // Its own routes open; nothing else does.
    const cats = await send(made.key, 'GET', '/robot/bank/categories');
    expect(cats.statusCode, cats.body).toBe(200);
    const body = cats.json() as RobotCategoriesResponse;
    expect(body.categories.map((c) => c.id)).toContain('food');
    expect(body.daily_limit).toBe(ROBOT_DAILY_LIMIT);
    for (const url of [
      '/admin/bank?category=food',
      '/admin/me',
      '/admin/robot-keys',
      '/v1/me',
      '/v1/packs',
    ]) {
      const res = await send(made.key, 'GET', url);
      expect(res.statusCode, url).toBe(401);
    }
    expect((await send(made.key, 'POST', '/admin/bank/send', {})).statusCode).toBe(401);

    // And the robot routes open for nothing else: no key, a staff session, a player.
    expect((await t.app.inject({ method: 'GET', url: '/robot/bank/categories' })).statusCode).toBe(401);
    expect((await send(owner, 'GET', '/robot/bank/categories')).statusCode).toBe(401);
    const player = await signInGuest(t.app);
    expect((await send(player.access, 'GET', '/robot/bank/categories')).statusCode).toBe(401);
    expect((await send('syr_madeup', 'GET', '/robot/bank/categories')).statusCode).toBe(401);
  });

  it('adds checked drafts to the bank, to check, and refuses copies and mistakes', async () => {
    const owner = await staff(['owner']);
    const { key, id } = await makeKey(owner);
    await t.pool.query('UPDATE staff_alerts SET delivered_at = now() WHERE delivered_at IS NULL');
    const good = question();
    const res = await send(key, 'POST', '/robot/bank/questions', {
      questions: [
        good,
        question({ question: good.question }),
        question({ answer: 4 }),
        question({ category: 'nothere' }),
        question({ source_url: 'not a link' }),
        question({ type: 'true_false', options: ['True', 'False'], answer: 1 }),
        question({ source_url: 'https://en.wikipedia.org/wiki/dead_page' }),
      ],
    });
    expect(res.statusCode, res.body).toBe(201);
    const out = res.json() as RobotAddResponse;
    expect(out.added).toHaveLength(2);
    expect(out.added[0]!.question).toBe(good.question);
    expect(out.refused.map((r) => r.index)).toEqual([1, 2, 3, 4, 6]);
    expect(out.refused[4]!.reasons[0]).toBe(
      "The source link doesn't work: the page answers 404 (not found). Use a page that opens.",
    );
    expect(out.refused[0]!.reasons).toContain('The same question is already in the game or the bank.');
    expect(out.refused[1]!.reasons[0]).toContain("answer must be the right option's place");
    expect(out.refused[2]!.reasons).toContain('There is no category "nothere".');
    expect(out.refused[3]!.reasons).toContain('The source must be a web link.');
    expect(out.added_today).toBe(2);

    // In the bank, waiting for a check, with the robot named; not in the game.
    const ref = out.added[0]!.ref;
    const row = await t.pool.query(
      "SELECT source_file, robot_key_id, row->>'review_status' AS review, row->>'correct_option' AS right, row->>'review_notes' AS notes FROM bank_questions WHERE ref = $1",
      [ref],
    );
    expect(row.rows[0]).toMatchObject({
      source_file: 'robot',
      robot_key_id: id,
      review: 'to check',
      right: 'a',
    });
    expect(row.rows[0].notes).toContain('Written by the question robot (Daily robot).');
    expect((await t.pool.query('SELECT 1 FROM questions WHERE external_ref = $1', [ref])).rowCount).toBe(0);
    const page = (
      await send(owner, 'GET', '/admin/bank?category=food&show=todo&limit=1000')
    ).json() as AdminBankListResponse;
    expect(page.items.find((i) => i.ref === ref)).toMatchObject({
      by_robot: true,
      text: good.question,
      right: 'Egusi',
    });

    // It knows what's there, so it doesn't write it again.
    const texts = (
      await send(key, 'GET', '/robot/bank/categories/food/questions')
    ).json() as RobotTextsResponse;
    expect(texts.questions).toContain(good.question);
    expect((await send(key, 'GET', '/robot/bank/categories/nothere/questions')).statusCode).toBe(404);

    // Staff hear about it.
    const alert = await t.pool.query(
      "SELECT title, body FROM staff_alerts WHERE kind = 'bank_robot' AND delivered_at IS NULL",
    );
    expect(alert.rows).toEqual([
      {
        title: 'The question robot added 2 questions',
        body: 'Food 2. They wait in the Question bank for a check.',
      },
    ]);
  });

  it("checks the bank's source links in the background, and the page can show only the broken ones", async () => {
    const owner = await staff(['owner']);
    const n = randomInt(1e6);
    const row = (ref: string, url: string) => ({ id: ref, question: `Link test ${ref}?`, source_url: url });
    for (const [ref, url] of [
      [`LNK-${n}-1`, 'https://en.wikipedia.org/wiki/Egusi'],
      [`LNK-${n}-2`, 'https://example.com/dead'],
      [`LNK-${n}-3`, 'https://example.com/blocked'],
    ] as const) {
      await t.pool.query(
        `INSERT INTO bank_questions (ref, category_id, source_file, row, row_hash, first_seen_at, changed_at, seen_at)
         VALUES ($1, 'mixed', 'mixed.csv', $2::jsonb, 'x', now() - interval '1 year', now(), now())`,
        [ref, JSON.stringify(row(ref, url))],
      );
    }
    // Checked oldest first, a batch at a time, until none are left.
    while ((await checkBankLinks({ pool: t.pool, clock: t.clock }, testLinkChecker, 500)) > 0);
    const marked = await t.pool.query(
      'SELECT ref, link_status, link_detail FROM bank_questions WHERE ref LIKE $1 ORDER BY ref',
      [`LNK-${n}-%`],
    );
    expect(marked.rows).toEqual([
      { ref: `LNK-${n}-1`, link_status: 'ok', link_detail: 'it opens' },
      { ref: `LNK-${n}-2`, link_status: 'broken', link_detail: 'the page answers 404 (not found)' },
      { ref: `LNK-${n}-3`, link_status: 'unsure', link_detail: 'the site turned the check away (403)' },
    ]);
    const page = (
      await send(owner, 'GET', '/admin/bank?category=mixed&show=all&links=broken&limit=1000')
    ).json() as AdminBankListResponse;
    expect(page.items.map((i) => i.ref)).toEqual([`LNK-${n}-2`]);
    expect(page.items[0]!.link).toMatchObject({
      status: 'broken',
      detail: 'the page answers 404 (not found)',
    });
    expect(page.categories.find((c) => c.id === 'mixed')!.broken_links).toBeGreaterThanOrEqual(1);
    await t.pool.query('DELETE FROM bank_questions WHERE ref LIKE $1', [`LNK-${n}-%`]);
  });

  it('stops at the daily limit, and at once when revoked', async () => {
    const owner = await staff(['owner']);
    const { key, id } = await makeKey(owner);
    await t.pool.query(
      `INSERT INTO bank_questions (ref, category_id, source_file, row, row_hash, first_seen_at, changed_at, seen_at, robot_key_id)
       SELECT 'RB-LIMIT-' || $1 || '-' || g, 'food', 'robot', '{}'::jsonb, 'x', now(), now(), now(), $2
         FROM generate_series(1, $3) g`,
      [randomInt(1e6), id, ROBOT_DAILY_LIMIT],
    );
    const full = await send(key, 'POST', '/robot/bank/questions', { questions: [question()] });
    expect(full.statusCode).toBe(429);
    expect(full.json().detail).toContain(`added ${ROBOT_DAILY_LIMIT} of its ${ROBOT_DAILY_LIMIT}`);
    await t.pool.query('DELETE FROM bank_questions WHERE robot_key_id = $1', [id]);

    const revoked = await send(owner, 'POST', `/admin/robot-keys/${id}/revoke`, { reason: 'Done with it' });
    expect(revoked.statusCode, revoked.body).toBe(200);
    expect(revoked.json().revoked_at).not.toBeNull();
    expect((await send(key, 'GET', '/robot/bank/categories')).statusCode).toBe(401);
    expect(
      (await send(owner, 'POST', `/admin/robot-keys/${id}/revoke`, { reason: 'Again' })).statusCode,
    ).toBe(409);
    const audit = await t.pool.query(
      "SELECT action, reason FROM admin_audit_log WHERE entity = 'robot_key' AND entity_id = $1 ORDER BY id",
      [id],
    );
    expect(audit.rows).toEqual([
      { action: 'create_robot_key', reason: 'Start the robot' },
      { action: 'revoke_robot_key', reason: 'Done with it' },
    ]);
  });
});
