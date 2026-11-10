/**
 * Welcome and reminder emails, and the pushes that bring players back (the owner's ask of
 * 10 Nov 2026): who gets what and when, the weekly and daily limits, and the stop link.
 * Other test files share the database, so these look only at their own players.
 */
import { randomInt } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AuthResponse } from '@sheyyousabi/shared-types';
import { DevEmail } from '../src/auth/email';
import { renderPush } from '../src/push/messages';
import { comebackEmail, maskAddress, stopCode } from '../src/reminders/emails';
import { queueStreakWarnings, sendComebacks, sendWelcomes, type ReminderDeps } from '../src/reminders/job';
import { newId } from '../src/ids';
import { bearer, createTestApp, testUsername } from './helpers';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/**
 * 10 Nov 2027 in WAT (UTC+1): a month no other test uses, and before the segments test's window,
 * which counts every player who joined in its last 2 days.
 */
const at = (watHour: number, minute = 0) => Date.UTC(2027, 10, 10, watHour - 1, minute);

let t: Awaited<ReturnType<typeof createTestApp>>;
let dailyId: number;
beforeAll(async () => {
  t = await createTestApp({ OTP_SENDS_PER_IP_PER_HOUR: '10000' });
  dailyId = 3_000_000 + randomInt(900_000);
  await t.pool.query(
    `INSERT INTO daily_challenges (id, play_date, question_ids) VALUES ($1, '2027-11-10', $2)`,
    [dailyId, ['x1', 'x2', 'x3', 'x4', 'x5', 'x6', 'x7']],
  );
  // A fresh allowance and fresh once-a-day runs, whatever an earlier run of these tests left.
  await t.redis.del(
    'email:reminders:2027-11-10',
    'reminders:comeback:2027-11-10',
    'push:streak-warning:2027-11-10',
  );
});
afterAll(() => t.close());

function deps(sender: DevEmail = new DevEmail()): ReminderDeps & { sender: DevEmail } {
  return {
    pool: t.pool,
    redis: t.redis,
    clock: t.clock,
    events: undefined as never,
    log: t.app.log,
    email: sender,
    links: { webUrl: 'https://sheyyousabi.app', secret: t.config.otpSecret, replyTo: 'help@sheyyousabi.app' },
    sender,
  };
}

async function googleSignIn(email: string, verified = true, sub = `g${randomInt(1e12)}`) {
  const res = await t.app.inject({
    method: 'POST',
    url: '/v1/auth/google',
    payload: {
      id_token: await t.signGoogle({ sub, email, email_verified: verified }),
      platform: 'android',
    },
  });
  expect(res.statusCode, res.body).toBe(201);
  const body = res.json() as AuthResponse;
  return { id: body.user.id, access: body.access };
}

async function adult(player: { access: string }, username?: string) {
  const age = await t.app.inject({
    method: 'POST',
    url: '/v1/me/age',
    headers: bearer(player.access),
    payload: { age_band: '18_plus' },
  });
  expect(age.statusCode, age.body).toBe(200);
  if (username) {
    const named = await t.app.inject({
      method: 'PATCH',
      url: '/v1/me',
      headers: bearer(player.access),
      payload: { username },
    });
    expect(named.statusCode, named.body).toBe(200);
  }
}

/** A player as the reminders see them: last seen `daysAgo`, maybe with a phone and an address. */
async function awayPlayer(
  daysAgo: number,
  opts: { email?: string; device?: boolean; age?: '18_plus' | '13_17' },
) {
  const id = newId('u', t.clock.now());
  await t.pool.query(
    `INSERT INTO users (id, username, status, age_band, language, email, last_seen_at, created_at)
     VALUES ($1, $2, $3, $4, 'en', $5, $6, $6)`,
    [
      id,
      testUsername('away'),
      opts.age === '13_17' ? 'restricted' : opts.email ? 'active' : 'guest',
      opts.age ?? null,
      opts.email ?? null,
      new Date(t.clock.now() - daysAgo * DAY),
    ],
  );
  if (opts.device) {
    await t.pool.query(
      `INSERT INTO devices (id, user_id, platform, push_token, token_updated_at) VALUES ($1, $2, 'android', $3, now())`,
      [newId('d', t.clock.now()), id, `fcm-${id}`],
    );
  }
  return id;
}

const pushesFor = async (userId: string) =>
  (
    await t.pool.query<{ type: string; params: Record<string, unknown> }>(
      'SELECT type, params FROM push_outbox WHERE user_id = $1 ORDER BY id',
      [userId],
    )
  ).rows;

describe('the welcome email', () => {
  it('goes once to a new adult who signed in with a verified Google address, after a few minutes', async () => {
    t.clock.t = at(9);
    const address = `Ada.${randomInt(1e9)}@Example.com`;
    const player = await googleSignIn(address);
    const stored = await t.pool.query('SELECT email, welcome_due_at FROM users WHERE id = $1', [player.id]);
    expect(stored.rows[0]).toEqual({ email: address.toLowerCase(), welcome_due_at: new Date(at(9)) });

    const me = await t.app.inject({ method: 'GET', url: '/v1/me', headers: bearer(player.access) });
    expect(me.json()).toMatchObject({ email: maskAddress(address.toLowerCase()), email_reminders: true });
    expect(me.json().email).toMatch(/^ada•••@example\.com$/);

    const run = deps();
    // Not yet: no age given, and it waits a few minutes for a username.
    await sendWelcomes(run);
    expect(run.sender.outbox.filter((m) => m.to === address.toLowerCase())).toHaveLength(0);

    const username = testUsername('wel');
    await adult(player, username);
    t.clock.advance(11 * 60_000);
    await sendWelcomes(run);
    const mine = run.sender.outbox.filter((m) => m.to === address.toLowerCase());
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({
      subject: `Welcome to Shey You Sabi?, ${username}! 🇳🇬`,
      replyTo: 'help@sheyyousabi.app',
      headers: {
        'List-Unsubscribe': `<https://sheyyousabi.app/v1/emails/unsubscribe?u=${player.id}&t=${stopCode(t.config.otpSecret, player.id)}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
    });
    expect(mine[0]!.html).toContain(
      `https://sheyyousabi.app/emails/stop?u=${player.id}&t=${stopCode(t.config.otpSecret, player.id)}`,
    );
    expect(mine[0]!.text).toContain(`Send them your username: ${username}.`);

    // Never twice.
    t.clock.advance(HOUR);
    await sendWelcomes(run);
    expect(run.sender.outbox.filter((m) => m.to === address.toLowerCase())).toHaveLength(1);
  });

  it('keeps no unverified address, and sends none under 18, switched off or over the allowance', async () => {
    t.clock.t = at(10);
    const unverified = await googleSignIn(`un${randomInt(1e9)}@example.com`, false);
    expect(
      (await t.pool.query('SELECT email FROM users WHERE id = $1', [unverified.id])).rows[0].email,
    ).toBeNull();

    const teen = await googleSignIn(`teen${randomInt(1e9)}@example.com`);
    const teenAge = await t.app.inject({
      method: 'POST',
      url: '/v1/me/age',
      headers: bearer(teen.access),
      payload: { age_band: '13_17' },
    });
    expect(teenAge.statusCode).toBe(200);

    const off = await googleSignIn(`off${randomInt(1e9)}@example.com`);
    await adult(off);
    const switched = await t.app.inject({
      method: 'PATCH',
      url: '/v1/me',
      headers: bearer(off.access),
      payload: { email_reminders: false },
    });
    expect(switched.json()).toMatchObject({ email_reminders: false });

    const full = await googleSignIn(`full${randomInt(1e9)}@example.com`);
    await adult(full);

    t.clock.advance(11 * 60_000);
    const run = deps();
    await t.redis.set('email:reminders:2027-11-10', '60');
    await sendWelcomes(run);
    for (const p of [teen, off, full]) {
      const row = (await t.pool.query('SELECT email FROM users WHERE id = $1', [p.id])).rows[0];
      expect(run.sender.outbox.filter((m) => m.to === row.email)).toHaveLength(0);
    }
    // Today's allowance is used up: the adult's welcome waits; the others' are dropped.
    const due = await t.pool.query(
      'SELECT id, welcome_due_at IS NOT NULL AS due FROM users WHERE id = ANY($1) ORDER BY id',
      [[teen.id, off.id, full.id]],
    );
    expect(Object.fromEntries(due.rows.map((r) => [r.id, r.due]))).toEqual({
      [teen.id]: false,
      [off.id]: false,
      [full.id]: true,
    });
    await t.redis.set('email:reminders:2027-11-10', '0');
  });
});

describe('players who have been away', () => {
  it('get one "we miss you" at 18:00 WAT: a push if they have a phone, an email if they can', async () => {
    t.clock.t = at(17, 59);
    const withBoth = await awayPlayer(3, {
      email: `both${randomInt(1e9)}@example.com`,
      age: '18_plus',
      device: true,
    });
    await t.pool.query('INSERT INTO streaks (user_id, current, best, last_play_date) VALUES ($1, 0, 5, $2)', [
      withBoth,
      '2027-11-06',
    ]);
    const guest = await awayPlayer(2.5, { device: true });
    const teen = await awayPlayer(4, {
      email: `teen${randomInt(1e9)}@example.com`,
      age: '13_17',
      device: true,
    });
    const longGone = await awayPlayer(10, {
      email: `gone${randomInt(1e9)}@example.com`,
      age: '18_plus',
      device: true,
    });
    const yesterday = await awayPlayer(1, {
      email: `recent${randomInt(1e9)}@example.com`,
      age: '18_plus',
      device: true,
    });

    const run = deps();
    expect(await sendComebacks(run)).toBeNull();
    t.clock.t = at(18, 2);
    expect(await sendComebacks(run)).not.toBeNull();
    // Once a day, however many workers.
    expect(await sendComebacks(run)).toBeNull();

    expect(await pushesFor(withBoth)).toEqual([{ type: 'comeback', params: { daily_id: dailyId } }]);
    expect(await pushesFor(guest)).toEqual([{ type: 'comeback', params: { daily_id: dailyId } }]);
    expect(await pushesFor(teen)).toEqual([{ type: 'comeback', params: { daily_id: dailyId } }]);
    expect(await pushesFor(longGone)).toEqual([]);
    expect(await pushesFor(yesterday)).toEqual([]);

    const emailOf = async (id: string) =>
      (await t.pool.query('SELECT email FROM users WHERE id = $1', [id])).rows[0].email;
    const sentTo = run.sender.outbox.map((m) => m.to);
    expect(sentTo).toContain(await emailOf(withBoth));
    expect(sentTo).not.toContain(await emailOf(teen));
    expect(sentTo).not.toContain(await emailOf(longGone));
    const forBoth = run.sender.outbox.find((m) => m.to === sentTo.find((to) => to.startsWith('both')))!;
    expect(forBoth.subject).toMatch(/, your Daily is waiting 👀$/);
    expect(forBoth.text).toContain("We haven't seen you in 3 days");
    expect(forBoth.text).toContain(`Today's Daily #${dailyId} is up`);
    expect(forBoth.text).toContain('Your best streak is 5 days');

    // Still away and already told: no second one, even on another run.
    await t.redis.del('reminders:comeback:2027-11-10');
    expect(await sendComebacks(run)).not.toBeNull();
    expect(await pushesFor(withBoth)).toHaveLength(1);
    expect(run.sender.outbox.filter((m) => m.to === forBoth.to)).toHaveLength(1);
  });
});

describe('the streak warning', () => {
  it('goes at 19:00 WAT to players whose 2+ day streak ends at midnight', async () => {
    t.clock.t = at(18, 30);
    const atRisk = await awayPlayer(0.5, { device: true });
    const short = await awayPlayer(0.5, { device: true });
    const playedToday = await awayPlayer(0.1, { device: true });
    await t.pool.query(
      `INSERT INTO streaks (user_id, current, best, last_play_date) VALUES
         ($1, 4, 4, '2027-11-09'), ($2, 1, 3, '2027-11-09'), ($3, 6, 6, '2027-11-10')`,
      [atRisk, short, playedToday],
    );
    const run = deps();
    expect(await queueStreakWarnings(run)).toBe(0);
    t.clock.t = at(19, 1);
    expect(await queueStreakWarnings(run)).toBeGreaterThanOrEqual(1);
    expect(await queueStreakWarnings(run)).toBe(0);
    expect(await pushesFor(atRisk)).toEqual([
      { type: 'streak_warning', params: { daily_id: dailyId, streak: 4 } },
    ]);
    expect(await pushesFor(short)).toEqual([]);
    expect(await pushesFor(playedToday)).toEqual([]);
  });

  it('reads in English and Pidgin', () => {
    expect(renderPush({ type: 'streak_warning', daily_id: 7, streak: 5 }, 'en')).toMatchObject({
      title: 'Your 5-day streak ends at midnight 🔥',
      body: "Play today's Daily to keep it.",
      url: '/daily/play',
      channel: 'daily',
    });
    expect(renderPush({ type: 'streak_warning', daily_id: 7, streak: 5 }, 'pcm').title).toBe(
      'Your 5-day streak go cut for midnight o 🔥',
    );
    expect(renderPush({ type: 'comeback', daily_id: 7 }, 'pcm')).toMatchObject({
      title: 'Where you dey? 👀',
      url: '/daily/play',
    });
    expect(renderPush({ type: 'comeback', daily_id: null }, 'en')).toMatchObject({
      title: 'Your Daily misses you 👀',
      url: '/home',
    });
  });
});

describe('the stop link', () => {
  it('stops and restarts reminder emails without signing in; a wrong code does nothing', async () => {
    t.clock.t = at(12);
    const address = `stop${randomInt(1e9)}@example.com`;
    const player = await googleSignIn(address);
    const code = stopCode(t.config.otpSecret, player.id);

    const wrong = await t.app.inject({
      method: 'POST',
      url: '/v1/emails/stop',
      payload: { u: player.id, t: code.replace(/^./, (c) => (c === 'A' ? 'B' : 'A')) },
    });
    expect(wrong.statusCode).toBe(404);

    const stop = await t.app.inject({
      method: 'POST',
      url: '/v1/emails/stop',
      payload: { u: player.id, t: code },
    });
    expect(stop.json()).toEqual({ reminders: false, email: maskAddress(address) });
    const start = await t.app.inject({
      method: 'POST',
      url: '/v1/emails/start',
      payload: { u: player.id, t: code },
    });
    expect(start.json()).toEqual({ reminders: true, email: maskAddress(address) });

    // A mail app's own Unsubscribe button (RFC 8058).
    const oneClick = await t.app.inject({
      method: 'POST',
      url: `/v1/emails/unsubscribe?u=${player.id}&t=${code}`,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: 'List-Unsubscribe=One-Click',
    });
    expect(oneClick.statusCode, oneClick.body).toBe(200);
    const row = await t.pool.query('SELECT email_reminders FROM users WHERE id = $1', [player.id]);
    expect(row.rows[0].email_reminders).toBe(false);
  });
});

describe('Google players who signed up before addresses were kept', () => {
  it("get theirs saved from their own Google account's token, and only from that", async () => {
    t.clock.t = at(13);
    const sub = `g${randomInt(1e12)}`;
    const address = `old${randomInt(1e9)}@example.com`;
    const player = await googleSignIn(address, true, sub);
    // As if they signed up before 10 Nov 2026: no address kept.
    await t.pool.query('UPDATE users SET email = NULL, welcome_due_at = NULL WHERE id = $1', [player.id]);
    const me = await t.app.inject({ method: 'GET', url: '/v1/me', headers: bearer(player.access) });
    expect(me.json()).toMatchObject({ email: null, has_google: true });

    const save = (id_token: string) =>
      t.app.inject({
        method: 'POST',
        url: '/v1/me/email/google',
        headers: bearer(player.access),
        payload: { id_token },
      });
    // Someone else's Google account on the same phone: nothing is saved.
    const other = await save(
      await t.signGoogle({ sub: `g${randomInt(1e12)}`, email: 'x@example.com', email_verified: true }),
    );
    expect(other.json()).toEqual({ email: null });
    const unverified = await save(await t.signGoogle({ sub, email: address, email_verified: false }));
    expect(unverified.json()).toEqual({ email: null });
    expect(
      (await t.pool.query('SELECT email FROM users WHERE id = $1', [player.id])).rows[0].email,
    ).toBeNull();

    const mine = await save(await t.signGoogle({ sub, email: address, email_verified: true }));
    expect(mine.json()).toEqual({ email: maskAddress(address) });
    const row = await t.pool.query('SELECT email, welcome_due_at FROM users WHERE id = $1', [player.id]);
    // Saved for reminders; an old account gets no welcome.
    expect(row.rows[0]).toEqual({ email: address, welcome_due_at: null });
  });
});

describe('"Add my email" with a code', () => {
  const sendCode = async (address: string) => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/v1/auth/email/send',
      payload: { email: address, platform: 'android' },
    });
    expect(res.statusCode, res.body).toBe(200);
    return { request_id: res.json().request_id as string, code: t.email.codeFor(address) };
  };
  const addEmail = (access: string, body: object) =>
    t.app.inject({ method: 'POST', url: '/v1/me/email/code', headers: bearer(access), payload: body });

  it('saves the address for reminders and as a sign-in, but never one on another account', async () => {
    t.clock.t = at(14);
    const player = await googleSignIn(`ph${randomInt(1e9)}@example.com`);
    await t.pool.query('UPDATE users SET email = NULL WHERE id = $1', [player.id]);
    const address = `add${randomInt(1e9)}@example.com`;
    const saved = await addEmail(player.access, await sendCode(address));
    expect(saved.json()).toEqual({ email: maskAddress(address) });
    const rows = await t.pool.query(
      `SELECT u.email, i.provider FROM users u JOIN auth_identities i ON i.user_id = u.id AND i.provider = 'email'
        WHERE u.id = $1`,
      [player.id],
    );
    expect(rows.rows).toEqual([{ email: address, provider: 'email' }]);

    // Someone else signs in with that address: nobody is moved between accounts.
    const other = await googleSignIn(`other${randomInt(1e9)}@example.com`);
    t.clock.advance(5 * 60_000); // past the wait before a second code to one address
    const taken = await addEmail(other.access, await sendCode(address));
    expect(taken.statusCode).toBe(409);
    expect((await t.pool.query('SELECT email FROM users WHERE id = $1', [other.id])).rows[0].email).not.toBe(
      address,
    );

    // A wrong code saves nothing.
    const sent = await sendCode(`wrong${randomInt(1e9)}@example.com`);
    const wrong = await addEmail(other.access, {
      ...sent,
      code: sent.code === '000000' ? '111111' : '000000',
    });
    expect(wrong.statusCode).toBeGreaterThanOrEqual(400);
  });

  it('is for accounts only', async () => {
    const guest = await t.app.inject({
      method: 'POST',
      url: '/v1/auth/guest',
      payload: { device_id: `dev${randomInt(1e12)}abcdefghijklmnop`, platform: 'android' },
    });
    const access = (guest.json() as AuthResponse).access;
    const res = await addEmail(access, await sendCode(`guest${randomInt(1e9)}@example.com`));
    expect(res.statusCode).toBe(403);
  });
});

describe('the "we miss you" email', () => {
  it('names a duel waiting on the player, in Pidgin too', () => {
    const mail = comebackEmail(
      { userId: 'u_1', email: 'tunde@example.com', username: 'Tunde_Lagos', language: 'pcm' },
      { webUrl: 'https://sheyyousabi.app', secret: 'x'.repeat(32) },
      { daysAway: 2, dailyId: 148, bestStreak: 1, waitingOpponent: 'Ada_Eko' },
    );
    expect(mail.subject).toBe('Tunde_Lagos, where you dey? Your Daily dey wait 👀');
    expect(mail.text).toContain('Ada_Eko dey wait you for your duel.');
    expect(mail.text).not.toContain('best streak');
    expect(mail.html).not.toContain('<script');
  });
});
