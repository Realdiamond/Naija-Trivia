/**
 * pnpm --filter @sheyyousabi/api exec tsx src/scripts/approve-bank.ts [--as <staff email>] [--dry-run]
 *
 * Approves every question waiting for a decision on the console's Question bank page, in one go
 * (the owner's ask of 10 Nov 2026; content/bankReview.ts approveWaiting). It acts as the staff
 * member given, or else the first owner, whose name the decisions carry; a question whose source
 * link is broken stays waiting. Nothing reaches the game: an editor still presses "Add to the
 * game". The "Approve the Question bank" workflow runs it.
 *
 * The database is DATABASE_URL, or the Heroku app's (HEROKU_API_KEY and HEROKU_APP).
 */
import { loadAdmin } from '../admin/context';
import { BankReviews } from '../content/bankReview';
import { createPool, type Pool } from '../db';
import { databaseUrl } from './databaseUrl';

const REASON = "Approved all at once at the owner's request, without a check question by question.";

/** The staff member to act as: the one named, or the first owner. */
export async function approver(pool: Pool, email: string | undefined): Promise<string> {
  const found = await pool.query<{ id: string }>(
    email
      ? `SELECT id FROM admin_users WHERE email = $1 AND status = 'active'`
      : `SELECT u.id FROM admin_users u JOIN admin_role_grants g ON g.admin_id = u.id
          WHERE g.role = 'owner' AND u.status = 'active' ORDER BY u.created_at, u.id LIMIT 1`,
    email ? [email] : [],
  );
  const id = found.rows[0]?.id;
  if (!id)
    throw new Error(email ? `No active staff member has the email ${email}.` : 'There is no active owner.');
  return id;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2).filter((a) => a !== '--');
  const dryRun = args.includes('--dry-run');
  const asAt = args.indexOf('--as');
  const email = asAt >= 0 ? args[asAt + 1] || undefined : undefined;
  // One connection is plenty and leaves the rest to the running app.
  const pool = createPool(await databaseUrl(), 1);
  try {
    const now = Date.now();
    const admin = await loadAdmin(pool, await approver(pool, email), now);
    if (!admin) throw new Error('That staff member cannot sign in.');
    const r = await new BankReviews({ pool, now: () => now }).approveWaiting(admin, REASON, dryRun);
    console.log(`${dryRun ? 'Would approve' : 'Approved'} ${r.approved} questions as ${admin.name}.`);
    for (const [category, n] of Object.entries(r.by_category).sort()) console.log(`  ${category}: ${n}`);
    if (r.left_out.length > 0) {
      console.log(`Left waiting for a person (${r.left_out.length}):`);
      for (const p of r.left_out) console.log(`  ${p.ref}: ${p.message}`);
    }
    console.log(
      dryRun
        ? 'Dry run: nothing was written.'
        : 'Done. Press "Add to the game" on the Question bank page to put them live.',
    );
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && /approve-bank\.[cm]?[jt]s$/.test(process.argv[1])) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
