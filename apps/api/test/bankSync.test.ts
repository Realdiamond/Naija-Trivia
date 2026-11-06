import { randomInt } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rowHash, syncBank } from '../src/content/bankSync';
import { toCsv } from '../src/content/reviewEdits';
import { createTestApp } from './helpers';

let t: Awaited<ReturnType<typeof createTestApp>>;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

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

/** Rows with their own id prefix, so tests sharing the database never meet. */
function bankRows(prefix: string, n: number, category = 'food') {
  return Array.from({ length: n }, (_, i) => ({
    id: `${prefix}-${String(i + 1).padStart(4, '0')}`,
    category,
    subcategory: 'soups',
    type: 'mcq4',
    difficulty: '2',
    question: `Which soup is test soup ${prefix} number ${i + 1}?`,
    option_a: 'Egusi',
    option_b: 'Ogbono',
    option_c: 'Banga',
    option_d: 'Afang',
    correct_option: 'a',
    fact: 'Egusi is made from melon seeds.',
    family_safe: 'true',
    valid_until: '',
    region_tag: 'ALL',
    status: 'draft',
    source_url: 'https://example.org/egusi',
    source_title: 'Example',
    added_on: '2026-11-06',
    review_status: 'to check',
    reviewer: '',
    review_notes: '',
  }));
}

const prefix = () => `T${randomInt(1e6)}`;

describe('syncBank', () => {
  it('adds new rows, updates changed ones, marks missing ones removed and changes nothing on a rerun', async () => {
    const p = prefix();
    const file = `${p}.csv`;
    const rows = bankRows(p, 3);
    const first = await syncBank(t.pool, [{ name: file, csv: toCsv(COLUMNS, rows) }], {
      dryRun: false,
      now: t.clock.now(),
    });
    expect(first).toMatchObject({ rows: 3, added: 3, changed: 0, removed: 0, problems: [] });

    const again = await syncBank(t.pool, [{ name: file, csv: toCsv(COLUMNS, rows) }], {
      dryRun: false,
      now: t.clock.now() + 1000,
    });
    expect(again).toMatchObject({ added: 0, changed: 0, unchanged: 3, removed: 0 });

    // The team's own columns are not a change to the question; the wording is.
    const next = [
      { ...rows[0]!, review_status: 'approved' },
      { ...rows[1]!, fact: 'A better fact.' },
    ];
    const later = t.clock.now() + 60_000;
    const third = await syncBank(t.pool, [{ name: file, csv: toCsv(COLUMNS, next) }], {
      dryRun: false,
      now: later,
    });
    expect(third).toMatchObject({ added: 0, changed: 1, unchanged: 1, removed: 1 });

    const stored = (
      await t.pool.query<{ ref: string; changed: boolean; removed: boolean; fact: string }>(
        `SELECT ref, changed_at = $2 AS changed, removed_at IS NOT NULL AS removed, row->>'fact' AS fact
           FROM bank_questions WHERE ref LIKE $1 ORDER BY ref`,
        [`${p}-%`, new Date(later)],
      )
    ).rows;
    expect(stored).toEqual([
      { ref: `${p}-0001`, changed: false, removed: false, fact: 'Egusi is made from melon seeds.' },
      { ref: `${p}-0002`, changed: true, removed: false, fact: 'A better fact.' },
      { ref: `${p}-0003`, changed: false, removed: true, fact: 'Egusi is made from melon seeds.' },
    ]);

    // Back on the branch: no longer removed.
    const back = await syncBank(t.pool, [{ name: file, csv: toCsv(COLUMNS, [...next, rows[2]!]) }], {
      dryRun: false,
      now: later + 1000,
    });
    expect(back).toMatchObject({ changed: 1, removed: 0 });
  });

  it('only compares the files it was given, and an empty read changes nothing', async () => {
    const p = prefix();
    await syncBank(t.pool, [{ name: `${p}-a.csv`, csv: toCsv(COLUMNS, bankRows(p, 2)) }], {
      dryRun: false,
      now: t.clock.now(),
    });
    const other = await syncBank(
      t.pool,
      [{ name: `${p}-b.csv`, csv: toCsv(COLUMNS, bankRows(`${p}B`, 1)) }],
      {
        dryRun: false,
        now: t.clock.now(),
      },
    );
    expect(other).toMatchObject({ added: 1, removed: 0 });

    const empty = await syncBank(t.pool, [{ name: `${p}-a.csv`, csv: toCsv(COLUMNS, []) }], {
      dryRun: false,
      now: t.clock.now(),
    });
    expect(empty.removed).toBe(0);
    expect(empty.problems.at(-1)?.message).toBe('No questions were read, so nothing changed.');
    const left = await t.pool.query('SELECT 1 FROM bank_questions WHERE ref LIKE $1 AND removed_at IS NULL', [
      `${p}-%`,
    ]);
    expect(left.rowCount).toBe(2);
  });

  it('leaves out rows with a bad id, an unknown category or a repeated id, and writes nothing on a dry run', async () => {
    const p = prefix();
    const [a, b] = bankRows(p, 2);
    const csv = toCsv(COLUMNS, [a!, { ...b!, id: 'bad id!' }, { ...b!, category: 'astrology' }, { ...a! }]);
    const r = await syncBank(t.pool, [{ name: `${p}.csv`, csv }], { dryRun: true, now: t.clock.now() });
    expect(r.added).toBe(1);
    expect(r.problems.map((x) => [x.line, x.message])).toEqual([
      [3, 'The id is missing or uses more than letters, digits and dashes.'],
      [4, '"astrology" is not a category.'],
      [5, `The id is already used in ${p}.csv.`],
    ]);
    expect((await t.pool.query('SELECT 1 FROM bank_questions WHERE ref LIKE $1', [`${p}-%`])).rowCount).toBe(
      0,
    );
  });

  it("brings over the review page's decisions once and never overwrites the console's", async () => {
    const p = prefix();
    const rows = bankRows(p, 3);
    const reviews = {
      [`${p}-0001`]: { decision: 'approved' },
      [`${p}-0002`]: { decision: 'fix', edits: { right: 'Egusi soup' }, notes: 'Say soup.' },
      [`${p}-0003`]: { decision: '' },
      'NOT-IN-BANK': { decision: 'approved' },
    };
    const files = [{ name: `${p}.csv`, csv: toCsv(COLUMNS, rows) }];
    const first = await syncBank(t.pool, files, { reviews, dryRun: false, now: t.clock.now() });
    expect(first.decisions_brought_over).toBe(2);

    // Someone clears the first decision in the console; the next sync must not bring it back.
    await t.pool.query(
      "UPDATE bank_reviews SET decision = NULL, decided_by_name = 'Ada', updated_at = now() WHERE ref = $1",
      [`${p}-0001`],
    );
    const second = await syncBank(t.pool, files, { reviews, dryRun: false, now: t.clock.now() });
    expect(second.decisions_brought_over).toBe(0);

    const stored = (
      await t.pool.query(
        'SELECT ref, decision, edits, note, decided_by_name FROM bank_reviews WHERE ref LIKE $1 ORDER BY ref',
        [`${p}-%`],
      )
    ).rows;
    expect(stored).toEqual([
      { ref: `${p}-0001`, decision: null, edits: {}, note: null, decided_by_name: 'Ada' },
      {
        ref: `${p}-0002`,
        decision: 'fix',
        edits: { right: 'Egusi soup' },
        note: 'Say soup.',
        decided_by_name: 'Review page',
      },
    ]);
  });

  it('hashes a row by its content, not its review columns or column order', () => {
    const [row] = bankRows('H', 1);
    const reordered = Object.fromEntries(Object.entries(row!).reverse());
    expect(rowHash(reordered)).toBe(rowHash(row!));
    expect(rowHash({ ...row!, reviewer: 'Ada' })).toBe(rowHash(row!));
    expect(rowHash({ ...row!, question: 'Another?' })).not.toBe(rowHash(row!));
  });
});
