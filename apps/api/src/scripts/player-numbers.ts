/**
 * pnpm --filter @sheyyousabi/api exec tsx src/scripts/player-numbers.ts
 *
 * Prints the game's headline numbers (players, active players, matches, questions) for a pitch
 * deck or a funding application (the owner's ask of 12 Nov 2026). Totals only: no names, emails,
 * phone numbers or ids ever leave the database. It reads in a read-only transaction, so it can
 * change nothing. Bots, deleted accounts and staff members' own player accounts are left out.
 *
 * The database is DATABASE_URL, or the Heroku app's (HEROKU_API_KEY and HEROKU_APP). The "Player
 * numbers" workflow runs it.
 */
import { createPool, type Pool } from '../db';
import { databaseUrl } from './databaseUrl';

/** Real players: not bots, not deleted, not a staff member's own account. */
const PLAYERS = `u.deleted_at IS NULL AND u.status NOT IN ('bot', 'deleted')
  AND NOT EXISTS (SELECT 1 FROM admin_users a WHERE a.player_id = u.id)`;

export interface PlayerNumbers {
  first_player_at: string | null;
  players: number;
  accounts: number;
  guests: number;
  new_7d: number;
  new_30d: number;
  active_1d: number;
  active_7d: number;
  active_30d: number;
  by_platform: Record<string, number>;
  duels_finished: number;
  party_games: number;
  party_seats: number;
  one_phone_games: number;
  dailies_played: number;
  practice_rounds: number;
  questions_live: number;
  bank_questions: number;
}

const count = async (pool: Pool, sql: string): Promise<number> =>
  Number((await pool.query<{ n: string }>(sql)).rows[0]?.n ?? 0);

export async function playerNumbers(pool: Pool): Promise<PlayerNumbers> {
  const p = (
    await pool.query<Record<string, string | Date | null>>(`
    SELECT min(u.created_at) AS first_player_at,
           count(*) AS players,
           count(*) FILTER (WHERE u.status <> 'guest') AS accounts,
           count(*) FILTER (WHERE u.status = 'guest') AS guests,
           count(*) FILTER (WHERE u.created_at > now() - interval '7 days') AS new_7d,
           count(*) FILTER (WHERE u.created_at > now() - interval '30 days') AS new_30d,
           count(*) FILTER (WHERE u.last_seen_at > now() - interval '1 day') AS active_1d,
           count(*) FILTER (WHERE u.last_seen_at > now() - interval '7 days') AS active_7d,
           count(*) FILTER (WHERE u.last_seen_at > now() - interval '30 days') AS active_30d
      FROM users u WHERE ${PLAYERS}`)
  ).rows[0]!;
  const platforms = await pool.query<{ platform: string; n: string }>(`
    SELECT coalesce(u.signup_platform, 'unknown') AS platform, count(*) AS n
      FROM users u WHERE ${PLAYERS} GROUP BY 1 ORDER BY 2 DESC`);
  const party = (
    await pool.query<{ games: string; seats: string }>(
      `SELECT count(*) AS games, coalesce(sum(player_count), 0) AS seats FROM party_games WHERE ended_at IS NOT NULL`,
    )
  ).rows[0]!;
  return {
    first_player_at: p.first_player_at ? new Date(p.first_player_at).toISOString().slice(0, 10) : null,
    players: Number(p.players),
    accounts: Number(p.accounts),
    guests: Number(p.guests),
    new_7d: Number(p.new_7d),
    new_30d: Number(p.new_30d),
    active_1d: Number(p.active_1d),
    active_7d: Number(p.active_7d),
    active_30d: Number(p.active_30d),
    by_platform: Object.fromEntries(platforms.rows.map((r) => [r.platform, Number(r.n)])),
    duels_finished: await count(pool, `SELECT count(*) AS n FROM duels WHERE state = 'complete'`),
    party_games: Number(party.games),
    party_seats: Number(party.seats),
    one_phone_games: await count(pool, `SELECT count(*) AS n FROM one_phone_games`),
    dailies_played: await count(pool, `SELECT count(*) AS n FROM daily_results`),
    practice_rounds: await count(pool, `SELECT count(*) AS n FROM practice_results`),
    questions_live: await count(pool, `SELECT count(*) AS n FROM questions WHERE status = 'live'`),
    bank_questions: await count(pool, `SELECT count(*) AS n FROM bank_questions`),
  };
}

async function main(): Promise<void> {
  // One connection, read-only from its first query: this script cannot write, whatever it runs.
  const url = new URL(await databaseUrl());
  url.searchParams.set('options', '-c default_transaction_read_only=on');
  const pool = createPool(url.toString(), 1);
  try {
    const numbers = await playerNumbers(pool);
    for (const [k, v] of Object.entries(numbers))
      console.log(`${k}: ${typeof v === 'object' && v !== null ? JSON.stringify(v) : v}`);
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && /player-numbers\.[cm]?[jt]s$/.test(process.argv[1])) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
