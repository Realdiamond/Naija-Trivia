import { randomInt } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type {
  AdminBankItem,
  AdminBankListResponse,
  AdminBankSendResponse,
  AdminRole,
} from '@sheyyousabi/shared-types';
import { loadAdmin } from '../src/admin/context';
import { SYSTEM_ADMIN_ID } from '../src/admin/permissions';
import { AdminSessions } from '../src/admin/sessions';
import { BankReviews } from '../src/content/bankReview';
import { syncBank } from '../src/content/bankSync';
import { toCsv } from '../src/content/reviewEdits';
import { newId } from '../src/ids';
import { approver } from '../src/scripts/approve-bank';
import { bearer, createTestApp } from './helpers';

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
afterAll(() => t.close());

interface Staff {
  id: string;
  name: string;
  token: string;
}

async function staff(roles: AdminRole[], name = roles.join('+')): Promise<Staff> {
  const id = newId('adm');
  const email = `bank${randomInt(1e9)}@sheyyousabi.app`;
  await t.pool.query('INSERT INTO admin_users (id, email, name) VALUES ($1, $2, $3)', [id, email, name]);
  for (const role of roles) {
    await t.pool.query('INSERT INTO admin_role_grants (admin_id, role, granted_by) VALUES ($1, $2, $3)', [
      id,
      role,
      SYSTEM_ADMIN_ID,
    ]);
  }
  return { id, name, token: (await sessions.create(id)).token };
}

const call = (s: Staff, method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) =>
  t.app.inject({ method, url, headers: bearer(s.token), ...(payload ? { payload } : {}) });

const COLUMNS = [
  'id',
  'category',
  'subcategory',
  'type',
  'difficulty',
  'question',
  'option_a',
  'option_b',
  'option_c',
  'option_d',
  'correct_option',
  'fact',
  'family_safe',
  'valid_until',
  'region_tag',
  'status',
  'source_url',
  'source_title',
  'added_on',
  'review_status',
  'reviewer',
  'review_notes',
];

/** A bank of `n` good food questions under its own id prefix, synced in. */
async function bank(n: number) {
  const p = `B${randomInt(1e6)}`;
  const rows = Array.from({ length: n }, (_, i) => ({
    id: `${p}-${String(i + 1).padStart(4, '0')}`,
    category: 'food',
    subcategory: 'soups',
    type: 'mcq4',
    difficulty: '2',
    question: `Which soup did test kitchen ${p} cook on day ${i + 1}?`,
    option_a: 'Egusi',
    option_b: 'Ogbono',
    option_c: 'Banga',
    option_d: 'Afang',
    correct_option: 'a',
    fact: 'Egusi soup is thickened with ground melon seeds.',
    family_safe: 'true',
    valid_until: '',
    region_tag: 'ALL',
    status: 'draft',
    source_url: 'https://example.org/egusi | https://example.org/egusi-2',
    source_title: 'Example | Example two',
    added_on: '2026-11-06',
    review_status: 'to check',
    reviewer: '',
    review_notes: '',
  }));
  await syncBank(t.pool, [{ name: `${p}.csv`, csv: toCsv(COLUMNS, rows) }], {
    dryRun: false,
    now: t.clock.now(),
  });
  const ref = (i: number) => `${p}-${String(i).padStart(4, '0')}`;
  return { p, rows, ref };
}

async function list(s: Staff, query: string): Promise<AdminBankListResponse> {
  const res = await call(s, 'GET', `/admin/bank?category=food&${query}`);
  expect(res.statusCode).toBe(200);
  return res.json();
}

async function review(s: Staff, ref: string, body: object, status = 200): Promise<AdminBankItem> {
  // Each decision lands a moment after the last "Add to the game".
  t.clock.advance(1000);
  const res = await call(s, 'PUT', `/admin/bank/${ref}/review`, body);
  expect(res.statusCode, res.body).toBe(status);
  return res.json();
}

async function send(s: Staff, dryRun = false): Promise<AdminBankSendResponse> {
  t.clock.advance(1000);
  const res = await call(s, 'POST', '/admin/bank/send', { dry_run: dryRun });
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
}

const gameRow = async (ref: string) =>
  (
    await t.pool.query<{ status: string; text: string; options: string[]; source_url: string }>(
      'SELECT status, text, options, source_url FROM questions WHERE external_ref = $1',
      [ref],
    )
  ).rows[0];

describe('the Question bank page', () => {
  it('lists the waiting questions by category with filters, search and counts', async () => {
    const editor = await staff(['editor']);
    const { p, ref } = await bank(3);
    const page = await list(editor, `q=${p}&limit=2`);
    expect(page.matching).toBe(3);
    expect(page.items.map((i) => i.ref)).toEqual([ref(1), ref(2)]);
    expect(page.items[0]).toMatchObject({
      text: expect.stringContaining('day 1?'),
      right: 'Egusi',
      wrong: ['Ogbono', 'Banga', 'Afang'],
      sources: [
        { url: 'https://example.org/egusi', title: 'Example' },
        { url: 'https://example.org/egusi-2', title: 'Example two' },
      ],
      in_game: null,
      review: null,
      waiting: false,
      locked: false,
    });
    expect(page).toMatchObject({ can_write: true, can_review: true, can_send: true });
    // In the game's own order (categories.sort_order), whatever categories there are.
    expect(page.categories.map((c) => c.id)).toEqual([
      'slang',
      'nollywood',
      'music',
      'food',
      'sport',
      'mixed',
    ]);

    await review(editor, ref(2), { decision: 'approved' });
    expect((await list(editor, `q=${p}`)).items.map((i) => i.ref)).toEqual([ref(1), ref(3)]);
    expect((await list(editor, `q=${p}&show=approved`)).items.map((i) => i.ref)).toEqual([ref(2)]);
    expect((await list(editor, `q=${p}&show=all&set=live`)).matching).toBe(0);
    expect((await list(editor, `q=${ref(3).toLowerCase()}&show=all`)).items.map((i) => i.ref)).toEqual([
      ref(3),
    ]);
  });

  it('lets writers mark "needs fix" and edit, but only fact-checkers and editors approve or reject', async () => {
    const writer = await staff(['writer']);
    const checker = await staff(['fact_checker'], 'Ada Checker');
    const { ref } = await bank(2);

    const fix = await review(writer, ref(1), { decision: 'fix', note: 'Check the spelling.' });
    expect(fix.review).toMatchObject({ decision: 'fix', note: 'Check the spelling.', by: writer.name });

    // The form's values: only what changed is kept, and an edit marks it "needs fix".
    const edited = await review(writer, ref(2), {
      edits: {
        q: fix.text.replace('day 1', 'day 2'),
        right: 'Egusi soup',
        wrong: ['Ogbono', 'Banga soup', 'Afang'],
        fact: 'Egusi soup is thickened with ground melon seeds.',
      },
    });
    expect(edited.review).toMatchObject({
      decision: 'fix',
      edits: { right: 'Egusi soup', wrong: ['', 'Banga soup', ''] },
    });

    const refused = await call(writer, 'PUT', `/admin/bank/${ref(1)}/review`, { decision: 'approved' });
    expect(refused.statusCode).toBe(403);
    expect(refused.json().detail).toBe('Only a fact-checker or an editor can approve or reject a question.');

    await review(checker, ref(1), { decision: 'approved' });
    const undo = await call(writer, 'DELETE', `/admin/bank/${ref(1)}/review`);
    expect(undo.statusCode).toBe(403);

    const cleared = await call(checker, 'DELETE', `/admin/bank/${ref(1)}/review`);
    expect(cleared.statusCode).toBe(200);
    expect(cleared.json().review).toBeNull();

    expect((await call(writer, 'POST', '/admin/bank/send', {})).statusCode).toBe(403);
    expect((await call(checker, 'POST', '/admin/bank/send', {})).statusCode).toBe(403);
    expect((await call(checker, 'PUT', '/admin/bank/NOPE-0001/review', { decision: 'fix' })).statusCode).toBe(
      404,
    );
  });

  it('adds only the approved new questions to the game, with their edits, once', async () => {
    const editor = await staff(['editor'], 'Eddie Editor');
    const { p, ref } = await bank(4);
    const first = await list(editor, `q=${p}`);
    await review(editor, ref(1), { decision: 'approved' });
    await review(editor, ref(2), {
      decision: 'approved',
      edits: { right: 'Egusi soup' },
    });
    await review(editor, ref(3), { decision: 'fix' });
    await review(editor, ref(4), { decision: 'rejected' });

    const before = await list(editor, `q=${p}&show=all`);
    expect(before.waiting.add - first.waiting.add).toBe(2);
    expect(before.items.filter((i) => i.waiting).map((i) => i.ref)).toEqual([ref(1), ref(2)]);

    const dry = await send(editor, true);
    expect(dry.added).toBeGreaterThanOrEqual(2);
    expect(await gameRow(ref(1))).toBeUndefined();

    const sent = await send(editor);
    expect(sent.left_out.filter((x) => x.ref.startsWith(p))).toEqual([]);
    expect(await gameRow(ref(1))).toMatchObject({ status: 'live', source_url: 'https://example.org/egusi' });
    expect((await gameRow(ref(2)))?.options[0]).toBe('Egusi soup');
    expect(await gameRow(ref(3))).toBeUndefined();
    expect(await gameRow(ref(4))).toBeUndefined();

    const after = await list(editor, `q=${p}&show=all`);
    expect(after.items.find((i) => i.ref === ref(1))).toMatchObject({
      in_game: { status: 'live' },
      waiting: false,
    });
    // The game's copy is shown from now on, with the edit in it.
    expect(after.items.find((i) => i.ref === ref(2))?.right).toBe('Egusi soup');

    const again = await send(editor);
    expect(again.added).toBe(0);
  });

  it('leaves out a copy of a question already in the game, says why, and tries again after an edit', async () => {
    const editor = await staff(['editor']);
    const { ref, rows } = await bank(2);
    await review(editor, ref(1), { decision: 'approved' });
    await send(editor);
    // The second one has the same words as the first.
    await t.pool.query(
      `UPDATE bank_questions SET row = jsonb_set(row, '{question}', to_jsonb($2::text)) WHERE ref = $1`,
      [ref(2), rows[0]!.question],
    );
    await review(editor, ref(2), { decision: 'approved' });
    const sent = await send(editor);
    expect(sent.left_out).toContainEqual({
      ref: ref(2),
      message: `Left out: the same question as ${ref(1)}.`,
    });
    const item = (await call(editor, 'GET', `/admin/bank?category=food&show=all&q=${ref(2)}`)).json()
      .items[0] as AdminBankItem;
    expect(item).toMatchObject({
      waiting: false,
      review: { send_error: `Left out: the same question as ${ref(1)}.` },
    });

    await review(editor, ref(2), { edits: { q: rows[1]!.question } });
    const retry = await send(editor);
    expect(retry.left_out.find((x) => x.ref === ref(2))).toBeUndefined();
    expect(await gameRow(ref(2))).toMatchObject({ status: 'live' });
  });

  it('gives questions already in the game their decision: edit, suspend, restore, retire, then locks them', async () => {
    const editor = await staff(['editor']);
    const { ref } = await bank(1);
    const r = ref(1);
    await review(editor, r, { decision: 'approved' });
    await send(editor);

    await review(editor, r, { decision: 'fix', edits: { fact: 'Egusi is popular across West Africa.' } });
    expect(await send(editor)).toMatchObject({ edited: 1, suspended: 1 });
    expect(await gameRow(r)).toMatchObject({ status: 'suspended' });

    await review(editor, r, { decision: 'approved' });
    expect(await send(editor)).toMatchObject({ restored: 1, edited: 0 });
    expect(await gameRow(r)).toMatchObject({ status: 'live' });

    await review(editor, r, { decision: 'rejected' });
    expect(await send(editor)).toMatchObject({ retired: 1 });
    expect(await gameRow(r)).toMatchObject({ status: 'retired' });

    const page = await list(editor, `q=${r}&show=all`);
    expect(page.items[0]).toMatchObject({ locked: true, in_game: { status: 'retired' } });
    const locked = await call(editor, 'PUT', `/admin/bank/${r}/review`, { decision: 'approved' });
    expect(locked.statusCode).toBe(409);
  });

  it('does not act again on a decision the last "Add to the game" already took', async () => {
    const editor = await staff(['editor']);
    const { ref } = await bank(1);
    const r = ref(1);
    await review(editor, r, { decision: 'approved' });
    await send(editor);
    await review(editor, r, { decision: 'fix' });
    await send(editor);
    // Someone restores it on the Questions page; the old "needs fix" must not suspend it again.
    await t.pool.query("UPDATE questions SET status = 'live' WHERE external_ref = $1", [r]);
    const again = await send(editor);
    expect(again.suspended).toBe(0);
    expect(await gameRow(r)).toMatchObject({ status: 'live' });
  });

  it('marks a decision whose question changed in the bank afterwards', async () => {
    const editor = await staff(['editor']);
    const { p, ref, rows } = await bank(1);
    await review(editor, ref(1), { decision: 'fix' });
    t.clock.advance(60_000);
    await syncBank(
      t.pool,
      [{ name: `${p}.csv`, csv: toCsv(COLUMNS, [{ ...rows[0]!, fact: 'A different fact about egusi.' }]) }],
      { dryRun: false, now: t.clock.now() },
    );
    const item = (await list(editor, `q=${ref(1)}&show=all`)).items[0];
    expect(item).toMatchObject({ changed_since_review: true, fact: 'A different fact about egusi.' });
  });

  // Last in the file: it approves every waiting question in the bank, not only its own.
  it('approves every waiting question at once, leaving decided ones and broken links', async () => {
    const owner = await staff(['owner'], 'Owner Tunde');
    const editor = await staff(['editor']);
    const { ref } = await bank(4);
    await review(editor, ref(1), { decision: 'rejected' });
    await review(editor, ref(2), { decision: 'fix' });
    await t.pool.query(
      "UPDATE bank_questions SET link_status = 'broken', link_detail = 'HTTP 404' WHERE ref = $1",
      [ref(3)],
    );
    await review(editor, ref(4), { note: 'Check the spelling of Banga.' });
    const reviews = new BankReviews({ pool: t.pool, now: t.clock.now });
    const as = async (id: string) => (await loadAdmin(t.pool, id, t.clock.now()))!;

    // Only someone who can approve on the page can approve them all.
    const writer = await staff(['writer']);
    await expect(reviews.approveWaiting(await as(writer.id), 'test', false)).rejects.toMatchObject({
      status: 403,
      detail: expect.stringMatching(/fact-checker/),
    });

    const dry = await reviews.approveWaiting(await as(owner.id), 'test', true);
    expect(dry.left_out).toContainEqual({ ref: ref(3), message: "Its source link doesn't open (HTTP 404)." });
    expect((await list(editor, `q=${ref(4)}&show=all`)).items[0]?.review?.decision ?? null).toBeNull();

    // With no email given, the first owner approves (the test database may have owners already).
    const id = await approver(t.pool, undefined);
    expect(
      await approver(
        t.pool,
        (await t.pool.query<{ email: string }>('SELECT email FROM admin_users WHERE id = $1', [owner.id]))
          .rows[0]!.email,
      ),
    ).toBe(owner.id);
    expect(id).toMatch(/^adm_/);

    const done = await reviews.approveWaiting(await as(owner.id), 'All at once, as the owner asked.', false);
    expect(done.approved).toBe(dry.approved);
    expect(done.by_category.food).toBeGreaterThanOrEqual(1);
    const decision = async (r: string) => (await list(editor, `q=${r}&show=all`)).items[0]?.review ?? null;
    expect(await decision(ref(1))).toMatchObject({ decision: 'rejected' });
    expect(await decision(ref(2))).toMatchObject({ decision: 'fix' });
    expect((await decision(ref(3)))?.decision ?? null).toBeNull();
    expect(await decision(ref(4))).toMatchObject({
      decision: 'approved',
      note: 'Check the spelling of Banga.',
      by: 'Owner Tunde',
    });
    const audit = await t.pool.query<{ actor: string; reason: string }>(
      "SELECT actor, reason FROM admin_audit_log WHERE action = 'bank_review' AND entity_id = $1 ORDER BY id DESC LIMIT 1",
      [ref(4)],
    );
    expect(audit.rows[0]).toEqual({ actor: owner.id, reason: 'All at once, as the owner asked.' });

    // A second run finds nothing left of these, and "Add to the game" still decides what goes live.
    const again = await reviews.approveWaiting(await as(owner.id), 'test', false);
    expect(again.approved).toBe(0);
    expect(await gameRow(ref(4))).toBeUndefined();
    await send(editor);
    expect(await gameRow(ref(4))).toMatchObject({ status: 'live' });
    expect(await gameRow(ref(3))).toBeUndefined();
  });
});
