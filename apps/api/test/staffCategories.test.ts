import { randomInt } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type {
  AdminBankListResponse,
  AdminImportResponse,
  AdminProfile,
  AdminQuestionInput,
  AdminQuestionListResponse,
  AdminRole,
  AdminStaffMember,
} from '@sheyyousabi/shared-types';
import { SYSTEM_ADMIN_ID } from '../src/admin/permissions';
import { AdminSessions } from '../src/admin/sessions';
import { syncBank } from '../src/content/bankSync';
import { toCsv } from '../src/content/reviewEdits';
import { newId } from '../src/ids';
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
  token: string;
}

async function staff(roles: AdminRole[], categories: string[] | null = null): Promise<Staff> {
  const id = newId('adm');
  await t.pool.query(
    'INSERT INTO admin_users (id, email, name, content_categories) VALUES ($1, $2, $3, $4)',
    [id, `cat${randomInt(1e9)}@sheyyousabi.app`, roles.join('+'), categories],
  );
  for (const role of roles) {
    await t.pool.query('INSERT INTO admin_role_grants (admin_id, role, granted_by) VALUES ($1, $2, $3)', [
      id,
      role,
      SYSTEM_ADMIN_ID,
    ]);
  }
  return { id, token: (await sessions.create(id)).token };
}

const call = (s: Staff, method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) =>
  t.app.inject({ method, url, headers: bearer(s.token), ...(payload ? { payload } : {}) });

function question(category: AdminQuestionInput['category_id']): AdminQuestionInput {
  const n = randomInt(1e9);
  return {
    category_id: category,
    subcategory: null,
    type: 'mcq4',
    text: `Which team won the test cup number ${n}?`,
    options: [`Team ${n}`, 'Enyimba', 'Rangers', 'Kano Pillars'],
    correct_index: 0,
    numeric_answer: null,
    fact: 'A fact that adds something.',
    difficulty: 2,
    family_safe: true,
    region_tag: 'ALL',
    valid_until: null,
    source_url: 'https://example.com/source',
    trending: false,
  };
}

/** A question an editor drafted, checked and published. */
async function liveQuestion(editor: Staff, checker: Staff, category: AdminQuestionInput['category_id']) {
  const created = await call(editor, 'POST', '/admin/questions', question(category));
  expect(created.statusCode, created.body).toBe(201);
  const id = created.json().id as string;
  await call(editor, 'POST', `/admin/questions/${id}/actions`, { action: 'submit' });
  await call(checker, 'POST', `/admin/questions/${id}/actions`, { action: 'approve' });
  await call(editor, 'POST', `/admin/questions/${id}/actions`, { action: 'publish' });
  return id;
}

describe('staff who work on some categories only', () => {
  it('owners set them when adding someone and change them later, in the audit log', async () => {
    const owner = await staff(['owner']);
    const email = `added${randomInt(1e9)}@sheyyousabi.app`;
    const added = await call(owner, 'POST', '/admin/staff', {
      email,
      name: 'Sport Checker',
      categories: ['sport', 'music', 'sport'],
    });
    expect(added.statusCode).toBe(201);
    const member = added.json() as AdminStaffMember;
    expect(member.categories).toEqual(['music', 'sport']);

    const changed = await call(owner, 'PUT', `/admin/staff/${member.id}/categories`, {
      categories: ['food'],
    });
    expect((changed.json() as AdminStaffMember).categories).toEqual(['food']);
    const all = await call(owner, 'PUT', `/admin/staff/${member.id}/categories`, { categories: null });
    expect((all.json() as AdminStaffMember).categories).toBeNull();

    expect(
      (await call(owner, 'PUT', `/admin/staff/${member.id}/categories`, { categories: [] })).statusCode,
    ).toBe(400);
    expect(
      (await call(owner, 'PUT', `/admin/staff/${member.id}/categories`, { categories: ['astrology'] }))
        .statusCode,
    ).toBe(400);
    const notOwner = await staff(['editor']);
    expect(
      (await call(notOwner, 'PUT', `/admin/staff/${member.id}/categories`, { categories: ['food'] }))
        .statusCode,
    ).toBe(403);

    const audit = await t.pool.query(
      "SELECT after FROM admin_audit_log WHERE action = 'set_staff_categories' AND entity_id = $1 ORDER BY id",
      [member.id],
    );
    expect(audit.rows.map((r) => r.after)).toEqual([{ categories: ['food'] }, { categories: null }]);
  });

  it('limits the Questions page, the editor, the workflow, the import and the reports to their categories', async () => {
    const editor = await staff(['editor']);
    const checker = await staff(['fact_checker']);
    const sportOnly = await staff(['editor'], ['sport']);
    const sportId = await liveQuestion(editor, checker, 'sport');
    const musicId = await liveQuestion(editor, checker, 'music');

    const me = (await call(sportOnly, 'GET', '/admin/me')).json() as AdminProfile;
    expect(me.categories).toEqual(['sport']);

    const list = (
      await call(sportOnly, 'GET', '/admin/questions?status=live&limit=100')
    ).json() as AdminQuestionListResponse;
    expect(list.questions.every((q) => q.category_id === 'sport')).toBe(true);
    expect(list.questions.map((q) => q.id)).toContain(sportId);
    const everyone = (
      await call(editor, 'GET', '/admin/questions?status=live&limit=100')
    ).json() as AdminQuestionListResponse;
    expect(list.counts.live).toBeLessThan(everyone.counts.live);

    expect((await call(sportOnly, 'GET', `/admin/questions/${sportId}`)).statusCode).toBe(200);
    expect((await call(sportOnly, 'GET', `/admin/questions/${musicId}`)).statusCode).toBe(404);
    expect(
      (await call(sportOnly, 'POST', `/admin/questions/${musicId}/actions`, { action: 'suspend' }))
        .statusCode,
    ).toBe(404);
    expect((await call(sportOnly, 'PUT', `/admin/questions/${musicId}`, question('music'))).statusCode).toBe(
      403,
    );

    const drafted = await call(sportOnly, 'POST', '/admin/questions', question('music'));
    expect(drafted.statusCode).toBe(403);
    expect(drafted.json().detail).toBe('You work on sport questions only.');
    // Nor move one of their own questions out of their categories.
    expect(
      (await call(sportOnly, 'PUT', `/admin/questions/${sportId}`, { ...question('music') })).statusCode,
    ).toBe(403);

    const n = randomInt(1e9);
    const csv = [
      'id,category,type,difficulty,question,option_a,option_b,option_c,option_d,correct_option,fact,family_safe,valid_until,region_tag,source_url',
      `CAT-${n}-1,music,mcq4,2,Which artist sang test song ${n}?,Wizkid,Davido,Burna Boy,Asake,a,A fact that adds something.,true,,ALL,https://example.com/a`,
      `CAT-${n}-2,sport,mcq4,2,Which club won test final ${n}?,Enyimba,Rangers,Shooting Stars,Heartland,a,A fact that adds something.,true,,ALL,https://example.com/b`,
    ].join('\n');
    const imported = (
      await call(sportOnly, 'POST', '/admin/questions/import', { csv, dry_run: true })
    ).json() as AdminImportResponse;
    expect(imported.errors).toEqual([
      { line: 2, ref: `CAT-${n}-1`, message: 'You work on sport questions only.' },
    ]);
    expect(imported.created.in_review).toBe(1);

    // Reports: only their categories' questions are in the queue, and only those they can close.
    await t.pool.query(
      `INSERT INTO question_reports (question_id, reason) SELECT q, 'typo' FROM unnest($1::text[]) q`,
      [[sportId, musicId]],
    );
    const queue = (await call(sportOnly, 'GET', '/admin/reports')).json() as {
      groups: { question: { id: string; category_id: string } }[];
    };
    expect(queue.groups.every((g) => g.question.category_id === 'sport')).toBe(true);
    expect(queue.groups.map((g) => g.question.id)).toContain(sportId);
    expect(
      (
        await call(sportOnly, 'POST', `/admin/questions/${musicId}/reports/resolve`, {
          resolution: 'rejected',
        })
      ).statusCode,
    ).toBe(404);
  });

  it('shows the Question bank in their categories only, and adds only those to the game', async () => {
    const p = `C${randomInt(1e6)}`;
    const columns = [
      'id',
      'category',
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
      'source_url',
    ];
    const row = (i: number, category: string) => ({
      id: `${p}-000${i}`,
      category,
      type: 'mcq4',
      difficulty: '2',
      question: `Which test answer ${p} is right for number ${i}?`,
      option_a: 'Right one',
      option_b: 'Wrong one',
      option_c: 'Another wrong',
      option_d: 'Last wrong',
      correct_option: 'a',
      fact: 'A fact that adds something.',
      family_safe: 'true',
      valid_until: '',
      region_tag: 'ALL',
      source_url: 'https://example.com/bank',
    });
    await syncBank(t.pool, [{ name: `${p}.csv`, csv: toCsv(columns, [row(1, 'sport'), row(2, 'music')]) }], {
      dryRun: false,
      now: t.clock.now(),
    });
    const everyone = await staff(['editor']);
    const sportOnly = await staff(['editor'], ['sport']);

    const page = (
      await call(sportOnly, 'GET', `/admin/bank?category=slang&show=all&q=${p}`)
    ).json() as AdminBankListResponse;
    expect(page.category).toBe('sport');
    expect(page.categories.map((c) => c.id)).toEqual(['sport']);
    expect(page.items.map((i) => i.ref)).toEqual([`${p}-0001`]);

    expect(
      (await call(sportOnly, 'PUT', `/admin/bank/${p}-0002/review`, { decision: 'approved' })).statusCode,
    ).toBe(404);
    t.clock.advance(1000);
    await call(everyone, 'PUT', `/admin/bank/${p}-0002/review`, { decision: 'approved' });
    await call(sportOnly, 'PUT', `/admin/bank/${p}-0001/review`, { decision: 'approved' });
    t.clock.advance(1000);
    const sent = await call(sportOnly, 'POST', '/admin/bank/send', { dry_run: false });
    expect(sent.statusCode).toBe(200);
    const inGame = await t.pool.query('SELECT external_ref FROM questions WHERE external_ref LIKE $1', [
      `${p}-%`,
    ]);
    expect(inGame.rows.map((r) => r.external_ref)).toEqual([`${p}-0001`]);
  });
});
