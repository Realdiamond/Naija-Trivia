/**
 * Bringing players back (the owner's ask of 10 Nov 2026; OK'd mock-up):
 *
 *  - A welcome email a few minutes after an account is made with an address.
 *  - At 18:00 WAT, players away 2 to 7 days get one "we miss you" push, and an email if they have
 *    an address: once each time they're away.
 *  - At 19:00 WAT, players whose Daily streak (2 days or more) ends at midnight get a push.
 *
 * Emails go only to adults (18+) with reminders on, at most one a week each, and no more a day
 * than the LiveOps value `email.reminders_per_day`, so sign-in codes always have room in
 * Resend's daily allowance. Pushes go through the push queue: quiet hours, the four-a-day cap
 * and the player's "Daily" switch apply as to any other.
 */
import { addDays, watDate } from '@sheyyousabi/game-rules';
import { SABI_BOT_ID } from '@sheyyousabi/shared-types';
import { maskEmail, type EmailSender, type OutgoingEmail } from '../auth/email';
import { dailyByDate } from '../daily/repo';
import type { JobDeps } from '../jobs/deps';
import { configOf } from '../liveops/store';
import { queuePush } from '../push/queue';
import { comebackEmail, welcomeEmail, type ComebackFacts, type ReminderTo } from './emails';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const WAT_OFFSET_MS = HOUR;
export const COMEBACK_HOUR = 18;
export const STREAK_WARNING_HOUR = 19;
/** Away this long gets a "we miss you"; longer than the last is left alone. */
export const AWAY_DAYS = { from: 2, to: 7 } as const;
/** At most one welcome or reminder email a week per player. */
const EMAIL_GAP_MS = 7 * DAY;
/** A welcome waits a few minutes, so the new player has picked a username. */
const WELCOME_DELAY_MS = 10 * 60_000;
/** A welcome that couldn't go by then (no age given yet, say) is dropped. */
const WELCOME_WITHIN_MS = 3 * DAY;

export interface ReminderDeps extends JobDeps {
  /** Unset when Resend isn't (production without a key): only the pushes go. */
  email: EmailSender | undefined;
  links: { webUrl: string; secret: string; replyTo?: string };
}

const watHour = (now: number) => new Date(now + WAT_OFFSET_MS).getUTCHours();
const endOfWatDay = (today: string) => Date.parse(`${addDays(today, 1)}T00:00:00Z`) - WAT_OFFSET_MS;
const slotKey = (now: number) => `email:reminders:${watDate(now)}`;

/** One email from today's allowance, or false when it is used up. */
async function takeEmailSlot(deps: ReminderDeps, now: number): Promise<boolean> {
  const limit = (await configOf(deps))['email.reminders_per_day'];
  const used = await deps.redis.incr(slotKey(now));
  if (used === 1) await deps.redis.expire(slotKey(now), 2 * 24 * 3600);
  if (used <= limit) return true;
  await deps.redis.decr(slotKey(now));
  return false;
}

const giveBackSlot = (deps: ReminderDeps, now: number) => deps.redis.decr(slotKey(now));

async function send(deps: ReminderDeps, email: OutgoingEmail): Promise<boolean> {
  try {
    await deps.email!.send(email);
    return true;
  } catch (err) {
    deps.log.warn({ err, to: maskEmail(email.to) }, 'reminder email not sent');
    return false;
  }
}

/** Welcome emails that are due; returns how many went. */
export async function sendWelcomes(deps: ReminderDeps, limit = 20): Promise<number> {
  const now = deps.clock.now();
  // Welcomes that can't go: switched off, under 18, no longer an account, or too late.
  await deps.pool.query(
    `UPDATE users SET welcome_due_at = NULL
      WHERE welcome_due_at IS NOT NULL
        AND (welcome_due_at < $1 OR email IS NULL OR NOT email_reminders OR reminder_email_at IS NOT NULL
             OR age_band = '13_17' OR status <> 'active' OR deleted_at IS NOT NULL)`,
    [new Date(now - WELCOME_WITHIN_MS)],
  );
  if (!deps.email) return 0;
  const due = await deps.pool.query<ReminderTo & { welcome_due_at: Date }>(
    `SELECT id AS "userId", email, username, language, welcome_due_at FROM users
      WHERE welcome_due_at IS NOT NULL AND welcome_due_at <= $1 AND age_band = '18_plus'
      ORDER BY welcome_due_at LIMIT $2`,
    [new Date(now - WELCOME_DELAY_MS), limit],
  );
  let sent = 0;
  for (const row of due.rows) {
    if (!(await takeEmailSlot(deps, now))) break;
    // Claimed first, so two workers never send the same welcome.
    const claimed = await deps.pool.query(
      `UPDATE users SET welcome_due_at = NULL, reminder_email_at = $2
        WHERE id = $1 AND welcome_due_at IS NOT NULL`,
      [row.userId, new Date(now)],
    );
    if (claimed.rowCount === 0) {
      await giveBackSlot(deps, now);
      continue;
    }
    if (await send(deps, welcomeEmail(row, deps.links))) {
      sent++;
      continue;
    }
    // Resend said no (its own daily limit, say): this one waits for a later run.
    await deps.pool.query('UPDATE users SET welcome_due_at = $2, reminder_email_at = NULL WHERE id = $1', [
      row.userId,
      row.welcome_due_at,
    ]);
    await giveBackSlot(deps, now);
    break;
  }
  return sent;
}

interface Away extends ReminderTo {
  last_seen_at: Date;
  can_email: boolean;
  has_device: boolean;
}

/** What the "we miss you" email says: the best streak and anyone waiting in a duel. */
async function comebackFacts(
  deps: ReminderDeps,
  row: Away,
  dailyId: number | null,
  now: number,
): Promise<ComebackFacts> {
  const [streak, duel] = await Promise.all([
    deps.pool.query<{ best: number }>('SELECT best FROM streaks WHERE user_id = $1', [row.userId]),
    deps.pool.query<{ username: string }>(
      `SELECT o.username FROM duels d
         JOIN users o ON o.id = CASE WHEN d.player_a = $1 THEN d.player_b ELSE d.player_a END
        WHERE d.state = 'playing' AND o.id <> $3 AND o.username IS NOT NULL
          AND ((d.player_a = $1 AND d.deadline_a > $2) OR (d.player_b = $1 AND d.deadline_b > $2))
        ORDER BY LEAST(d.deadline_a, d.deadline_b) LIMIT 1`,
      [row.userId, new Date(now), SABI_BOT_ID],
    ),
  ]);
  return {
    daysAway: Math.max(AWAY_DAYS.from, Math.floor((now - row.last_seen_at.getTime()) / DAY)),
    dailyId,
    bestStreak: streak.rows[0]?.best ?? 0,
    waitingOpponent: duel.rows[0]?.username ?? null,
  };
}

/** From 18:00 WAT, once a day: the "we miss you" pushes and emails. */
export async function sendComebacks(
  deps: ReminderDeps,
  limit = 5000,
): Promise<{ pushes: number; emails: number } | null> {
  const now = deps.clock.now();
  if (watHour(now) < COMEBACK_HOUR) return null;
  const today = watDate(now);
  // One run a day however many workers there are.
  const key = `reminders:comeback:${today}`;
  if ((await deps.redis.set(key, '1', 'EX', 2 * 24 * 3600, 'NX')) !== 'OK') return null;
  try {
    const daily = await dailyByDate(deps.pool, today);
    // Marked first: whatever happens next, nobody hears twice for the same time away.
    const away = await deps.pool.query<Away>(
      `UPDATE users u SET comeback_at = $1
         FROM (SELECT id FROM users
                WHERE deleted_at IS NULL AND status IN ('guest', 'active', 'restricted')
                  AND last_seen_at < $2 AND last_seen_at >= $3
                  AND (comeback_at IS NULL OR comeback_at < last_seen_at)
                ORDER BY last_seen_at DESC LIMIT $4 FOR UPDATE SKIP LOCKED) due
        WHERE u.id = due.id
        RETURNING u.id AS "userId", u.email, u.username, u.language, u.last_seen_at,
                  (u.email IS NOT NULL AND u.email_reminders AND u.age_band = '18_plus'
                   AND u.status = 'active' AND (u.reminder_email_at IS NULL OR u.reminder_email_at < $5))
                    AS can_email,
                  EXISTS (SELECT 1 FROM devices d WHERE d.user_id = u.id AND d.push_token IS NOT NULL)
                    AS has_device`,
      [
        new Date(now),
        new Date(now - AWAY_DAYS.from * DAY),
        new Date(now - AWAY_DAYS.to * DAY),
        limit,
        new Date(now - EMAIL_GAP_MS),
      ],
    );
    // Most recently seen first: the likeliest to come back get the emails if the allowance runs out.
    const rows = away.rows.sort((a, b) => b.last_seen_at.getTime() - a.last_seen_at.getTime());
    let pushes = 0;
    for (const row of rows) {
      if (!row.has_device) continue;
      await queuePush(deps.pool, {
        userId: row.userId,
        params: { type: 'comeback', daily_id: daily?.id ?? null },
        collapseKey: `comeback:${today}`,
        expiresAt: endOfWatDay(today),
        now,
      });
      pushes++;
    }
    let emails = 0;
    if (deps.email) {
      for (const row of rows) {
        if (!row.can_email || !row.email) continue;
        if (!(await takeEmailSlot(deps, now))) break;
        const facts = await comebackFacts(deps, row, daily?.id ?? null, now);
        if (!(await send(deps, comebackEmail(row, deps.links, facts)))) {
          await giveBackSlot(deps, now);
          break;
        }
        await deps.pool.query('UPDATE users SET reminder_email_at = $2 WHERE id = $1', [
          row.userId,
          new Date(now),
        ]);
        emails++;
      }
    }
    return { pushes, emails };
  } catch (err) {
    await deps.redis.del(key); // try again next run
    throw err;
  }
}

/** From 19:00 WAT, once a day: "your streak ends at midnight" to those who haven't played. */
export async function queueStreakWarnings(deps: ReminderDeps): Promise<number> {
  const now = deps.clock.now();
  if (watHour(now) < STREAK_WARNING_HOUR) return 0;
  const today = watDate(now);
  const daily = await dailyByDate(deps.pool, today);
  if (!daily) return 0;
  const key = `push:streak-warning:${today}`;
  if ((await deps.redis.set(key, '1', 'EX', 2 * 24 * 3600, 'NX')) !== 'OK') return 0;
  try {
    // Played yesterday and not today: the streak ends at midnight.
    const result = await deps.pool.query(
      `INSERT INTO push_outbox (user_id, type, params, collapse_key, not_before, expires_at, created_at)
       SELECT u.id, 'streak_warning', jsonb_build_object('daily_id', $1::int, 'streak', s.current),
              'streak:' || $1, $2, $3, $2
         FROM streaks s
         JOIN users u ON u.id = s.user_id
        WHERE s.last_play_date = $4::date AND s.current >= 2
          AND u.status IN ('guest', 'active', 'restricted')
          AND EXISTS (SELECT 1 FROM devices d WHERE d.user_id = u.id AND d.push_token IS NOT NULL)
       ON CONFLICT (user_id, collapse_key) WHERE sent_at IS NULL AND collapse_key IS NOT NULL DO NOTHING`,
      [daily.id, new Date(now), new Date(endOfWatDay(today)), addDays(today, -1)],
    );
    return result.rowCount ?? 0;
  } catch (err) {
    await deps.redis.del(key);
    throw err;
  }
}

/** The worker's job: all three, each doing nothing until its time. */
export async function runReminders(deps: ReminderDeps): Promise<Record<string, unknown> | null> {
  const welcomes = await sendWelcomes(deps);
  const comebacks = await sendComebacks(deps);
  const streaks = await queueStreakWarnings(deps);
  return welcomes || comebacks || streaks ? { welcomes, comebacks, streaks } : null;
}

/** Keeps a verified address for these emails; a new account's welcome is then due. */
export async function rememberEmail(
  db: { query: (sql: string, params: unknown[]) => Promise<unknown> },
  userId: string,
  email: string,
  isNew: boolean,
  now: number,
): Promise<void> {
  const address = email.trim().toLowerCase();
  if (address.length > 254 || !address.includes('@')) return;
  await db.query(
    `UPDATE users SET email = $2,
            welcome_due_at = CASE WHEN $3 AND reminder_email_at IS NULL THEN COALESCE(welcome_due_at, $4)
                                  ELSE welcome_due_at END
      WHERE id = $1 AND (email IS DISTINCT FROM $2 OR $3)`,
    [userId, address, isNew, new Date(now)],
  );
}
