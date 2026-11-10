/**
 * Account deletion and the player's copy of their data (build plan step 2.8a, NDPA 2023, doc 08
 * §4, Google Play's account deletion rule). Erasure happens at once: the profile is cleared, the
 * sign-in methods, devices, sessions, friendships, staff notes and analytics events (merged guests'
 * included) are deleted, and duels, party games and Dailies stay with "Deleted player". Consent
 * records, the ledger, purchases, moderation and the audit log stay for their legal reasons.
 */
import { pseudonymousId } from '@sheyyousabi/analytics/server';
import type { Pool } from '../db';
import { withTransaction } from '../db';
import { newId } from '../ids';

const DAY = 86_400_000;
export const DSAR_DAYS = 30;

export interface Erasure {
  dsarId: string;
  /** False when the account was already deleted. */
  erased: boolean;
}

/** Erases a player now; `by` is 'player' or the staff member's id. Closes any open erasure request. */
export async function eraseAccount(
  pool: Pool,
  analyticsKey: string,
  userId: string,
  now: number,
  by: { handledBy: string; source: 'app' | 'console'; note?: string },
): Promise<Erasure> {
  const at = new Date(now);
  return withTransaction(pool, async (client) => {
    const user = (
      await client.query<{ status: string }>('SELECT status FROM users WHERE id = $1 FOR UPDATE', [userId])
    ).rows[0];
    if (!user) throw new Error(`no user ${userId}`);
    const open = await client.query<{ id: string }>(
      `UPDATE dsar_requests SET status = 'completed', completed_at = $2, handled_by = $3
        WHERE user_id = $1 AND kind = 'erasure' AND status IN ('received', 'in_progress') RETURNING id`,
      [userId, at, by.handledBy],
    );
    let dsarId = open.rows[0]?.id;
    if (!dsarId) {
      dsarId = newId('ds', now);
      await client.query(
        `INSERT INTO dsar_requests (id, user_id, kind, status, due_at, completed_at, created_at, source, handled_by, note)
         VALUES ($1, $2, 'erasure', 'completed', $3, $4, $4, $5, $6, $7)`,
        [dsarId, userId, new Date(now + DSAR_DAYS * DAY), at, by.source, by.handledBy, by.note ?? null],
      );
    }
    if (user.status === 'deleted') return { dsarId, erased: false };

    const guests = await client.query<{ guest_id: string }>(
      'SELECT guest_id FROM user_merges WHERE into_user_id = $1',
      [userId],
    );
    const ids = [userId, ...guests.rows.map((g) => g.guest_id)];
    await client.query(
      `UPDATE users SET status = 'deleted', username = NULL, display_name = NULL, avatar_id = NULL, home_state = NULL,
              discoverable = false, banned_until = NULL, email = NULL, email_reminders = false,
              welcome_due_at = NULL, deleted_at = $2, updated_at = $2
        WHERE id = $1`,
      [userId, at],
    );
    await client.query('DELETE FROM auth_identities WHERE user_id = ANY($1)', [ids]);
    await client.query('DELETE FROM devices WHERE user_id = ANY($1)', [ids]);
    await client.query('DELETE FROM user_connections WHERE user_id = ANY($1)', [ids]);
    await client.query('DELETE FROM refresh_tokens WHERE user_id = ANY($1)', [ids]);
    await client.query('DELETE FROM user_notes WHERE user_id = $1', [userId]);
    // What they wrote to support, and the address they gave for the answer.
    await client.query('DELETE FROM support_tickets WHERE user_id = ANY($1)', [ids]);
    await client.query('DELETE FROM friendships WHERE user_a = $1 OR user_b = $1', [userId]);
    // Reports about them go; reports they made stay for the players reported, without them.
    await client.query('DELETE FROM player_reports WHERE reported_id = ANY($1)', [ids]);
    await client.query('UPDATE player_reports SET reporter_id = NULL WHERE reporter_id = ANY($1)', [ids]);
    await client.query('DELETE FROM payment_backouts WHERE user_id = ANY($1)', [ids]);
    await client.query('DELETE FROM analytics_events WHERE user_pid = ANY($1)', [
      ids.map((id) => pseudonymousId(id, analyticsKey)),
    ]);
    return { dsarId, erased: true };
  });
}

/**
 * Everything we hold about a player that they can take away (the NDPA's right of access), as one
 * JSON document. Staff notes and the reasons behind moderation are internal and stay out.
 */
export async function exportAccount(
  pool: Pool,
  userId: string,
  now: number,
): Promise<Record<string, unknown>> {
  const q = async <T>(sql: string, params: unknown[] = [userId]) =>
    (await pool.query(sql, params)).rows as T[];
  const [profile] = await q<Record<string, unknown>>(
    `SELECT id, username, status, age_band, home_state, language, family_mode, discoverable, data_saver,
            email, email_reminders, level, xp, signup_platform, created_at
       FROM users WHERE id = $1`,
  );
  const [
    signIns,
    consents,
    duels,
    dailies,
    party,
    practice,
    onePhone,
    packs,
    ledger,
    purchases,
    devices,
    notices,
    support,
  ] = await Promise.all([
    q(`SELECT provider, subject, created_at FROM auth_identities WHERE user_id = $1 ORDER BY created_at`),
    q(
      // How a parent or guardian agreed (step 2.8d), without their masked number or address.
      `SELECT purpose, granted, policy_version, source, details->>'method' AS method, created_at
         FROM consent_records WHERE user_id = $1 ORDER BY id`,
    ),
    q(
      `SELECT d.id, d.source, d.state, d.created_at, d.completed_at,
              CASE WHEN d.player_a = $1 THEN d.score_a ELSE d.score_b END AS your_score,
              CASE WHEN d.player_a = $1 THEN d.score_b ELSE d.score_a END AS their_score,
              CASE WHEN d.winner_id IS NULL THEN NULL WHEN d.winner_id = $1 THEN 'won' ELSE 'lost' END AS result
         FROM duels d WHERE d.player_a = $1 OR d.player_b = $1 ORDER BY d.created_at`,
    ),
    q(
      `SELECT c.play_date, r.score, r.correct_count, r.grid, r.streak, r.completed_at
         FROM daily_results r JOIN daily_challenges c ON c.id = r.daily_id WHERE r.user_id = $1 ORDER BY c.play_date`,
    ),
    q(
      `SELECT g.room_code, g.ended_at, r.rank, r.score, r.correct_count
         FROM party_results r JOIN party_games g ON g.id = r.game_id WHERE r.user_id = $1 ORDER BY g.started_at`,
    ),
    q(
      `SELECT r.played_at, p.title AS pack, r.answered, r.correct, r.xp
         FROM practice_results r JOIN packs p ON p.id = r.pack_id WHERE r.user_id = $1 ORDER BY r.played_at`,
    ),
    q(`SELECT game, teams, turns, xp, played_at FROM one_phone_games WHERE user_id = $1 ORDER BY played_at`),
    q(
      `SELECT p.title AS pack, u.coins, u.unlocked_at
         FROM pack_unlocks u JOIN packs p ON p.id = u.pack_id WHERE u.user_id = $1 ORDER BY u.unlocked_at`,
    ),
    q(
      `SELECT t.created_at, e.amount, a.currency, t.reason
         FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id
         JOIN ledger_transactions t ON t.id = e.transaction_id
        WHERE a.owner_user_id = $1 ORDER BY e.id`,
    ),
    q(
      `SELECT store, product_id, coins, status, created_at FROM purchases WHERE user_id = $1 ORDER BY created_at`,
    ),
    q(`SELECT platform, model, browser, app_version, last_seen_at FROM devices WHERE user_id = $1`),
    q(
      `SELECT action, message, ends_at, created_at FROM moderation_actions
        WHERE target_user_id = $1 AND action IN ('warn', 'rename', 'ban', 'unban') ORDER BY id`,
    ),
    q(
      `SELECT topic, message, email, status, answer, created_at, answered_at FROM support_tickets
          WHERE user_id = $1 ORDER BY created_at`,
    ),
  ]);
  return {
    exported_at: new Date(now).toISOString(),
    profile,
    sign_in_methods: signIns,
    consents,
    duels,
    dailies,
    party_games: party,
    practice_games: practice,
    one_phone_games: onePhone,
    packs_unlocked: packs,
    coins_and_gems: ledger,
    purchases,
    devices,
    notices_from_the_team: notices,
    messages_to_support: support,
  };
}
