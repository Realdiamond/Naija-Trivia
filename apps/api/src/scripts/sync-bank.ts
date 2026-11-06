/**
 * pnpm --filter @sheyyousabi/api exec tsx src/scripts/sync-bank.ts <question-bank dir> [more CSV files…]
 *   [--reviews <review-page.json>] [--dry-run]
 *
 * Copies the question bank into the database for the console's Question bank page
 * (content/bankSync.ts): every CSV in the directory, plus any CSV files named after it (the
 * starter questions, docs/content/seed-questions.csv). With --reviews it also brings over the old
 * review page's decisions for questions that have none yet. The "Sync question bank" workflow runs
 * it; nothing goes into the game's questions table.
 *
 * The database is DATABASE_URL, or the Heroku app's (HEROKU_API_KEY and HEROKU_APP).
 */
import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { syncBank, type BankFile } from '../content/bankSync';
import type { Review } from '../content/reviewEdits';
import { createPool } from '../db';
import { databaseUrl } from './databaseUrl';

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const reviewsAt = args.indexOf('--reviews');
  const reviewsPath = reviewsAt >= 0 ? args[reviewsAt + 1] : undefined;
  const paths = args.filter((a, i) => !a.startsWith('--') && (reviewsAt < 0 || i !== reviewsAt + 1));
  if (paths.length === 0)
    throw new Error('Usage: sync-bank <question-bank dir> [more CSV files…] [--reviews <file>] [--dry-run]');

  const files: BankFile[] = [];
  for (const p of paths) {
    const names = (await stat(p)).isDirectory()
      ? (await readdir(p))
          .filter((f) => f.endsWith('.csv'))
          .sort()
          .map((f) => path.join(p, f))
      : [p];
    for (const name of names) files.push({ name: path.basename(name), csv: await readFile(name, 'utf8') });
  }
  const reviews = reviewsPath
    ? (JSON.parse(await readFile(reviewsPath, 'utf8')) as Record<string, Review>)
    : undefined;

  // One connection is plenty and leaves the rest to the running app.
  const pool = createPool(await databaseUrl(), 1);
  try {
    const r = await syncBank(pool, files, { reviews, dryRun, now: Date.now() });
    console.log(
      `${r.files} files, ${r.rows} rows: ${r.added} new, ${r.changed} changed, ${r.unchanged} unchanged, ${r.removed} no longer in the bank.`,
    );
    if (reviews) console.log(`Decisions brought over from the review page: ${r.decisions_brought_over}.`);
    for (const p of r.problems) console.log(`  Left out ${p.file}:${p.line} ${p.ref}: ${p.message}`);
    console.log(dryRun ? 'Dry run: nothing was written.' : 'Done.');
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && /sync-bank\.[cm]?[jt]s$/.test(process.argv[1])) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
