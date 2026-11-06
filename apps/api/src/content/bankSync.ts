/**
 * Copies the question bank from the `question-bank` branch into `bank_questions`, for the console's
 * Question bank page: new rows are added, changed ones updated, and rows that left the branch are
 * marked removed (never deleted, so a decision on one is kept). Only the files given are compared,
 * so a missing file never empties the page. It also brings over the old review page's decisions
 * (review-page.json) for questions that have none yet; a decision made or cleared in the console
 * is never overwritten. Running it again with the same files changes nothing.
 */
import { createHash } from 'node:crypto';
import { parse as parseCsv } from 'csv-parse/sync';
import { writeAudit } from '../admin/audit';
import { withTransaction, type Pool } from '../db';
import type { Review } from './reviewEdits';

export interface BankFile {
  /** The file name, e.g. "slang.csv"; rows are compared per file. */
  name: string;
  csv: string;
}

export interface BankSyncProblem {
  file: string;
  line: number;
  ref: string;
  message: string;
}

export interface BankSyncResult {
  dry_run: boolean;
  files: number;
  rows: number;
  added: number;
  changed: number;
  unchanged: number;
  removed: number;
  decisions_brought_over: number;
  problems: BankSyncProblem[];
}

export interface BankSyncOptions {
  /** The old review page's decisions by question id, brought over once. */
  reviews?: Record<string, Review>;
  dryRun: boolean;
  now: number;
}

/** The team's own columns: a change there is not a change to the question. */
const REVIEW_COLUMNS = new Set(['review_status', 'reviewer', 'review_notes']);
const DECISIONS = new Set(['approved', 'fix', 'rejected']);

type Row = Record<string, string>;

export function rowHash(row: Row): string {
  const content = Object.keys(row)
    .filter((k) => !REVIEW_COLUMNS.has(k))
    .sort()
    .map((k) => [k, (row[k] ?? '').trim()]);
  return createHash('sha256').update(JSON.stringify(content)).digest('hex').slice(0, 32);
}

export async function syncBank(
  pool: Pool,
  files: readonly BankFile[],
  options: BankSyncOptions,
): Promise<BankSyncResult> {
  const result: BankSyncResult = {
    dry_run: options.dryRun,
    files: files.length,
    rows: 0,
    added: 0,
    changed: 0,
    unchanged: 0,
    removed: 0,
    decisions_brought_over: 0,
    problems: [],
  };
  const categories = new Set(
    (await pool.query<{ id: string }>('SELECT id FROM categories')).rows.map((r) => r.id),
  );

  // Every usable row in the files, first file wins on a repeated id.
  const incoming = new Map<string, { file: string; category: string; row: Row; hash: string }>();
  for (const file of files) {
    let rows: Row[];
    try {
      rows = parseCsv(file.csv, { columns: true, skip_empty_lines: true, bom: true }) as Row[];
    } catch (err) {
      result.problems.push({
        file: file.name,
        line: 0,
        ref: '?',
        message: `Not a readable CSV file (${err instanceof Error ? err.message : 'parse error'}).`,
      });
      continue;
    }
    for (const [i, raw] of rows.entries()) {
      const row: Row = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, v ?? '']));
      const ref = (row.id ?? '').trim();
      const problem = (message: string) =>
        result.problems.push({ file: file.name, line: i + 2, ref: ref || '?', message });
      result.rows++;
      if (!/^[A-Za-z0-9-]{3,40}$/.test(ref)) {
        problem('The id is missing or uses more than letters, digits and dashes.');
        continue;
      }
      const category = (row.category ?? '').trim();
      if (!categories.has(category)) {
        problem(`"${category}" is not a category.`);
        continue;
      }
      if (incoming.has(ref)) {
        problem(`The id is already used in ${incoming.get(ref)!.file}.`);
        continue;
      }
      incoming.set(ref, { file: file.name, category, row, hash: rowHash(row) });
    }
  }

  const fileNames = files.map((f) => f.name);
  if (incoming.size === 0) {
    // An empty or broken checkout must never mark the whole bank removed.
    result.problems.push({
      file: '',
      line: 0,
      ref: '',
      message: 'No questions were read, so nothing changed.',
    });
    return result;
  }

  const existing = new Map(
    (
      await pool.query<{ ref: string; row_hash: string; source_file: string; removed: boolean }>(
        'SELECT ref, row_hash, source_file, removed_at IS NOT NULL AS removed FROM bank_questions',
      )
    ).rows.map((r) => [r.ref, r]),
  );
  for (const [ref, q] of incoming) {
    const before = existing.get(ref);
    if (!before) result.added++;
    else if (before.row_hash !== q.hash || before.removed) result.changed++;
    else result.unchanged++;
  }
  const leaving = [...existing.values()].filter(
    (r) => !r.removed && fileNames.includes(r.source_file) && !incoming.has(r.ref),
  );
  result.removed = leaving.length;

  const reviews = Object.entries(options.reviews ?? {}).filter(([ref, r]) => {
    if (!incoming.has(ref) && !existing.has(ref)) return false;
    return (
      DECISIONS.has(r.decision ?? '') ||
      Object.keys(r.edits ?? {}).length > 0 ||
      Boolean(r.notes && r.notes.trim())
    );
  });
  const reviewed = new Set(
    (await pool.query<{ ref: string }>('SELECT ref FROM bank_reviews')).rows.map((r) => r.ref),
  );
  const toBring = reviews.filter(([ref]) => !reviewed.has(ref));
  result.decisions_brought_over = toBring.length;

  if (options.dryRun) return result;

  const now = new Date(options.now);
  await withTransaction(pool, async (client) => {
    for (const [ref, q] of incoming) {
      await client.query(
        `INSERT INTO bank_questions (ref, category_id, source_file, row, row_hash, first_seen_at, changed_at, seen_at)
         VALUES ($1, $2, $3, $4::jsonb, $5, $6, $6, $6)
         ON CONFLICT (ref) DO UPDATE SET
           category_id = EXCLUDED.category_id,
           source_file = EXCLUDED.source_file,
           row = EXCLUDED.row,
           changed_at = CASE WHEN bank_questions.row_hash = EXCLUDED.row_hash
                              AND bank_questions.removed_at IS NULL
                             THEN bank_questions.changed_at ELSE EXCLUDED.changed_at END,
           row_hash = EXCLUDED.row_hash,
           seen_at = EXCLUDED.seen_at,
           removed_at = NULL`,
        [ref, q.category, q.file, JSON.stringify(q.row), q.hash, now],
      );
    }
    if (leaving.length > 0) {
      await client.query('UPDATE bank_questions SET removed_at = $2 WHERE ref = ANY($1)', [
        leaving.map((r) => r.ref),
        now,
      ]);
    }
    for (const [ref, r] of toBring) {
      await client.query(
        `INSERT INTO bank_reviews (ref, decision, edits, note, decided_by, decided_by_name, updated_at)
         VALUES ($1, $2, $3::jsonb, $4, NULL, 'Review page', $5)
         ON CONFLICT (ref) DO NOTHING`,
        [
          ref,
          DECISIONS.has(r.decision ?? '') ? r.decision : null,
          JSON.stringify(r.edits ?? {}),
          r.notes?.trim().slice(0, 1000) || null,
          now,
        ],
      );
    }
    await writeAudit(client, {
      actor: 'system',
      action: 'sync_question_bank',
      entity: 'question_bank',
      after: {
        rows: result.rows,
        added: result.added,
        changed: result.changed,
        removed: result.removed,
        decisions_brought_over: result.decisions_brought_over,
        problems: result.problems.length,
      },
    });
  });
  return result;
}
