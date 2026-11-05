/**
 * pnpm --filter @sheyyousabi/api exec tsx src/scripts/apply-reviews.ts <reviews.json> <question-bank dir> [--dry-run]
 *
 * Loads the decisions made on the question review page into the game's database. The "Load
 * reviewed questions" workflow runs it. `reviews.json` maps a question id to
 * `{ decision: "approved" | "fix" | "rejected", edits?, notes? }`, where `edits` may hold `q`,
 * `right`, `wrong` (the wrong options in file order, "" for unchanged) and `fact`.
 *
 *  - New drafts from the question bank (SLG-0001 …): approved ones go live and "needs fix" ones
 *    arrive in review, both with the reviewer's edits, through the console's own import (so the
 *    Question Bible checks and duplicate checks apply). Rejected and unreviewed ones stay out.
 *  - Starter questions already in the game (SEED-0001 …): edits are saved as a new version, as the
 *    console saves them; "needs fix" ones are suspended (out of the game until someone fixes and
 *    restores them in the console); rejected ones are retired; approved ones that were suspended
 *    are restored.
 *
 * Running it again changes nothing new: imported questions are skipped, unchanged edits are no-ops
 * and questions already in the wanted state are left alone. With --dry-run nothing is written.
 *
 * The database is DATABASE_URL, or the Heroku app's (HEROKU_API_KEY and HEROKU_APP).
 */
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { parse as parseCsv } from 'csv-parse/sync';
import type { AdminPermission, AdminQuestionInput } from '@sheyyousabi/shared-types';
import { QuestionBank, inputOf, loadQuestionRow } from '../content/bank';
import { importQuestions } from '../content/import';
import { createPool } from '../db';

export interface Review {
  decision?: string;
  edits?: { q?: string; right?: string; wrong?: string[]; fact?: string };
  notes?: string;
}

type Row = Record<string, string>;
const LETTERS = ['a', 'b', 'c', 'd'] as const;
const ACTOR = {
  id: 'system',
  permissions: [
    'content.view',
    'content.write',
    'content.review',
    'content.publish',
    'content.import',
  ] as AdminPermission[],
};

/** A question-bank row with the reviewer's edits and decision written into it. */
export function reviewedRow(row: Row, review: Review): Row {
  const out = { ...row };
  const e = review.edits ?? {};
  if (e.q) out.question = e.q;
  if (e.fact !== undefined) out.fact = e.fact;
  if (row.type === 'closest_number') {
    if (e.right) out.correct_option = e.right;
  } else {
    const right = (row.correct_option || 'a').toLowerCase();
    if (e.right) out[`option_${right}`] = e.right;
    const wrongLetters = LETTERS.filter((l) => l !== right && row[`option_${l}`] !== undefined);
    (e.wrong ?? []).forEach((w, i) => {
      const letter = wrongLetters[i];
      if (w && letter) out[`option_${letter}`] = w;
    });
  }
  // Slang rows cite two pages ("url1 | url2"); the console keeps one link and the rest go in the note.
  const [source = '', ...moreSources] = (row.source_url ?? '')
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean);
  out.source_url = source;
  out.review_status = review.decision === 'approved' ? 'approved' : 'fix needed';
  out.reviewer = 'review page';
  out.review_notes = [
    review.notes || (review.decision === 'fix' ? 'Marked "needs fix" on the review page.' : ''),
    moreSources.length ? `Also confirmed by ${moreSources.join(', ')}` : '',
  ]
    .filter(Boolean)
    .join(' ');
  return out;
}

/** A starter question's console input with the reviewer's edits, or null when nothing changes. */
export function editedInput(input: AdminQuestionInput, review: Review): AdminQuestionInput | null {
  const e = review.edits ?? {};
  const next: AdminQuestionInput = { ...input, options: [...input.options] };
  if (e.q) next.text = e.q;
  if (e.fact !== undefined) next.fact = e.fact || null;
  if (input.type === 'closest_number') {
    if (e.right && Number.isFinite(Number(e.right))) next.numeric_answer = Number(e.right);
  } else if (input.correct_index !== null) {
    if (e.right) next.options[input.correct_index] = e.right;
    const wrongIndexes = next.options.map((_, i) => i).filter((i) => i !== input.correct_index);
    (e.wrong ?? []).forEach((w, i) => {
      const at = wrongIndexes[i];
      if (w && at !== undefined) next.options[at] = w;
    });
  }
  return JSON.stringify(next) === JSON.stringify(input) ? null : next;
}

const csvCell = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
export function toCsv(columns: string[], rows: Row[]): string {
  return [columns, ...rows.map((r) => columns.map((c) => r[c] ?? ''))]
    .map((cells) => cells.map(csvCell).join(','))
    .join('\n');
}

async function databaseUrl(): Promise<string> {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const key = process.env.HEROKU_API_KEY;
  const app = process.env.HEROKU_APP;
  if (!key || !app) throw new Error('Set DATABASE_URL, or HEROKU_API_KEY and HEROKU_APP.');
  const res = await fetch(`https://api.heroku.com/apps/${encodeURIComponent(app)}/config-vars`, {
    headers: { Accept: 'application/vnd.heroku+json; version=3', Authorization: `Bearer ${key}` },
  });
  if (!res.ok) throw new Error(`Heroku answered ${res.status} for ${app}'s settings.`);
  const url = ((await res.json()) as Record<string, string>).DATABASE_URL;
  if (!url) throw new Error(`${app} has no DATABASE_URL.`);
  return url;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const [reviewsPath, bankDir] = args.filter((a) => !a.startsWith('--'));
  if (!reviewsPath || !bankDir)
    throw new Error('Usage: apply-reviews <reviews.json> <question-bank dir> [--dry-run]');
  const reviews = JSON.parse(await readFile(reviewsPath, 'utf8')) as Record<string, Review>;
  const wanted = (id: string) => ['approved', 'fix'].includes(reviews[id]?.decision ?? '');

  // New drafts: the reviewed rows of every category file, imported in one go.
  let columns: string[] = [];
  const rows: Row[] = [];
  for (const file of (await readdir(bankDir)).filter((f) => f.endsWith('.csv')).sort()) {
    const parsed = parseCsv(await readFile(path.join(bankDir, file), 'utf8'), {
      columns: true,
      skip_empty_lines: true,
      bom: true,
    }) as Row[];
    if (parsed[0] && columns.length === 0) columns = Object.keys(parsed[0]);
    for (const row of parsed) if (wanted(row.id ?? '')) rows.push(reviewedRow(row, reviews[row.id!]!));
  }

  // Two connections are plenty and leave the rest to the running app (Essential-0 has 20).
  const pool = createPool(await databaseUrl(), 2);
  try {
    const now = Date.now();
    if (rows.length > 0) {
      const result = await importQuestions(pool, toCsv(columns, rows), {
        dryRun,
        publishApproved: true,
        actor: ACTOR.id,
        ip: null,
        now,
      });
      console.log(
        `New drafts: ${rows.length} reviewed rows → ${result.created.live} live, ${result.created.in_review} in review (needs fix), ${result.skipped} skipped (already in, or a copy).`,
      );
      for (const e of result.errors) console.log(`  Left out ${e.ref}: ${e.message}`);
      for (const w of result.warnings) console.log(`  Note on ${w.ref}: ${w.message}`);
    }

    // Starters already in the game.
    const bank = new QuestionBank({ pool, now: () => Date.now() });
    const done = { edited: 0, suspended: 0, retired: 0, restored: 0, missing: [] as string[] };
    for (const [ref, review] of Object.entries(reviews)) {
      if (!ref.startsWith('SEED-')) continue;
      const found = await pool.query<{ id: string }>('SELECT id FROM questions WHERE external_ref = $1', [
        ref,
      ]);
      const id = found.rows[0]?.id;
      const row = id ? await loadQuestionRow(pool, id) : null;
      if (!id || !row) {
        done.missing.push(ref);
        continue;
      }
      const note = review.notes || 'From the review page.';
      if (review.decision === 'rejected') {
        if (row.status !== 'retired') {
          if (!dryRun) await bank.act(id, 'retire', note, ACTOR, null);
          done.retired++;
        }
        continue;
      }
      if (row.status === 'retired') continue;
      const input = editedInput(inputOf(row), review);
      if (input) {
        if (!dryRun) await bank.update(id, input, ACTOR, null);
        done.edited++;
      }
      if (review.decision === 'fix' && row.status === 'live') {
        if (!dryRun) await bank.act(id, 'suspend', `Needs fix: ${note}`, ACTOR, null);
        done.suspended++;
      } else if (review.decision === 'approved' && row.status === 'suspended') {
        if (!dryRun) await bank.act(id, 'restore', note, ACTOR, null);
        done.restored++;
      }
    }
    console.log(
      `Starters: ${done.edited} edited, ${done.suspended} suspended (needs fix), ${done.restored} restored, ${done.retired} retired.`,
    );
    if (done.missing.length) console.log(`  Not in this database: ${done.missing.join(', ')}`);
    console.log(dryRun ? 'Dry run: nothing was written.' : 'Done.');
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && /apply-reviews\.[cm]?[jt]s$/.test(process.argv[1])) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
