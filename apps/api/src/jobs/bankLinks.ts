/**
 * Checks the Question bank's source links in the background (the owner's ask of 7 Nov 2026), a
 * few at a time: those never checked first, then any not checked for a week. The page shows the
 * broken ones (content/links.ts says what counts as broken).
 */
import { checkSources, type LinkChecker } from '../content/links';
import type { JobDeps } from './deps';

const RECHECK_MS = 7 * 24 * 3_600_000;

export async function checkBankLinks(
  deps: Pick<JobDeps, 'pool' | 'clock'>,
  check: LinkChecker,
  batch = 30,
): Promise<number> {
  const now = deps.clock.now();
  const due = await deps.pool.query<{ ref: string; source: string }>(
    `SELECT ref, coalesce(row->>'source_url', '') AS source FROM bank_questions
      WHERE removed_at IS NULL AND (link_checked_at IS NULL OR link_checked_at < $1)
      ORDER BY link_checked_at NULLS FIRST, first_seen_at LIMIT $2`,
    [new Date(now - RECHECK_MS), batch],
  );
  // A few at once: kind to the sites, quick enough for a few hundred questions a day.
  for (let i = 0; i < due.rows.length; i += 5) {
    await Promise.all(
      due.rows.slice(i, i + 5).map(async (q) => {
        const result = await checkSources(check, q.source);
        await deps.pool.query(
          'UPDATE bank_questions SET link_status = $2, link_detail = $3, link_checked_at = $4 WHERE ref = $1',
          [q.ref, result.status, result.detail.slice(0, 200), new Date(now)],
        );
      }),
    );
  }
  return due.rows.length;
}
