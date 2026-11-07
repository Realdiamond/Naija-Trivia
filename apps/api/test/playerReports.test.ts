/**
 * Players reporting players, and the list of players you blocked (doc 10 §1): reports are kept
 * once per reporter and player, staff are alerted at three reporters, moderators close them a
 * player at a time, and a deleted account takes the reports about it.
 */
import { randomInt } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  SABI_BOT_ID,
  type AdminPlayerReportsResponse,
  type AdminRole,
  type AdminSafetyResponse,
  type FriendsResponse,
} from '@sheyyousabi/shared-types';
import { SYSTEM_ADMIN_ID } from '../src/admin/permissions';
import { AdminSessions } from '../src/admin/sessions';
import { eraseAccount } from '../src/compliance/erase';
import { newId } from '../src/ids';
import { bearer, createTestApp, signInGuest, testUsername } from './helpers';

let t: Awaited<ReturnType<typeof createTestApp>>;
let sessions: AdminSessions;
beforeAll(async () => {
  t = await createTestApp();
  sessions = new AdminSessions(t.redis, t.clock.now);
  await t.pool.query(
    `INSERT INTO admin_users (id, email, name, status) VALUES ($1, 'system@sheyyousabi.invalid', 'System', 'removed')
     ON CONFLICT (id) DO NOTHING`,
    [SYSTEM_ADMIN_ID],
  );
});
afterAll(() => t.close());

async function staff(roles: AdminRole[], name = roles.join('+')): Promise<string> {
  const id = newId('adm');
  await t.pool.query('INSERT INTO admin_users (id, email, name) VALUES ($1, $2, $3)', [
    id,
    `reports-${randomInt(1e9)}@sheyyousabi.app`,
    name,
  ]);
  for (const role of roles) {
    await t.pool.query('INSERT INTO admin_role_grants (admin_id, role, granted_by) VALUES ($1, $2, $3)', [
      id,
      role,
      SYSTEM_ADMIN_ID,
    ]);
  }
  return (await sessions.create(id)).token;
}

/** A guest made into an account with a username, straight in the database. */
async function account() {
  const guest = await signInGuest(t.app);
  const username = testUsername('r');
  await t.pool.query(
    "UPDATE users SET status = 'active', username = $2, age_band = '18_plus' WHERE id = $1",
    [guest.user.id, username],
  );
  return { ...guest, username };
}

/** A real account by Google sign-in, for what needs an account's token (blocks). */
async function signedUp() {
  const res = await t.app.inject({
    method: 'POST',
    url: '/v1/auth/google',
    payload: { id_token: await t.signGoogle({ sub: `g-${randomInt(1e12)}` }), platform: 'android' },
  });
  expect(res.statusCode, res.body).toBeLessThan(300);
  const body = res.json() as { access: string; user: { id: string } };
  const username = testUsername('b');
  await t.app.inject({ method: 'PATCH', url: '/v1/me', headers: bearer(body.access), payload: { username } });
  return { access: body.access, user: body.user, username };
}

const send = (token: string | null, method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) =>
  t.app.inject({ method, url, payload, headers: token ? bearer(token) : {} });
const report = (token: string | null, userId: string, payload: object) =>
  send(token, 'POST', `/v1/players/${userId}/reports`, payload);
const reportsOn = async (userId: string) =>
  (
    await t.pool.query(
      'SELECT reporter_id, reason, note, place, ref, status FROM player_reports WHERE reported_id = $1 ORDER BY id',
      [userId],
    )
  ).rows;

describe('reporting a player', () => {
  it('keeps one open report per reporter and player, and updates it when sent again', async () => {
    const reporter = await signInGuest(t.app);
    const them = await account();
    expect(
      (
        await report(reporter.access, them.user.id, {
          reason: 'username',
          note: '  Rude name  ',
          place: 'profile',
        })
      ).statusCode,
    ).toBe(202);
    expect(
      (await report(reporter.access, them.user.id, { reason: 'cheating', place: 'duel', ref: 'd_123' }))
        .statusCode,
    ).toBe(202);
    expect(await reportsOn(them.user.id)).toEqual([
      {
        reporter_id: reporter.user.id,
        reason: 'cheating',
        note: null,
        place: 'duel',
        ref: 'd_123',
        status: 'open',
      },
    ]);
  });

  it('refuses yourself, nobody, a made-up reason and no sign-in; thanks for the Sabi Bot and keeps nothing', async () => {
    const p = await account();
    expect((await report(p.access, p.user.id, { reason: 'other', place: 'profile' })).statusCode).toBe(400);
    expect((await report(p.access, 'u_nobody_here', { reason: 'other', place: 'profile' })).statusCode).toBe(
      404,
    );
    expect((await report(p.access, SABI_BOT_ID, { reason: 'cheating', place: 'duel' })).statusCode).toBe(202);
    expect(await reportsOn(SABI_BOT_ID)).toEqual([]);
    const other = await account();
    expect((await report(p.access, other.user.id, { reason: 'spam', place: 'profile' })).statusCode).toBe(
      400,
    );
    expect((await report(p.access, other.user.id, { reason: 'other', place: 'chat' })).statusCode).toBe(400);
    expect((await report(null, other.user.id, { reason: 'other', place: 'profile' })).statusCode).toBe(401);
  });
});

describe('player reports in the console', () => {
  it('alerts staff at three reporters, lists the player once, and closes all their reports', async () => {
    const moderator = await staff(['moderator'], 'Ngozi Mod');
    const support = await staff(['support']);
    const them = await account();
    const named = [await account(), await account()];
    const reporters = [...named, await signInGuest(t.app)];
    const alert = () =>
      t.pool.query('SELECT kind, title, url FROM staff_alerts WHERE dedupe_key LIKE $1', [
        `player_reports:${them.user.id}:%`,
      ]);
    for (const [i, r] of reporters.entries()) {
      await report(r.access, them.user.id, { reason: i === 0 ? 'username' : 'harassment', place: 'profile' });
      expect((await alert()).rowCount, `after ${i + 1} reports`).toBe(i === 2 ? 1 : 0);
    }
    expect((await alert()).rows[0]).toEqual({
      kind: 'problem',
      title: `${them.username} was reported by 3 players`,
      url: '/player-reports',
    });

    expect((await send(support, 'GET', '/admin/player-reports')).statusCode).toBe(403);
    const open = (await send(moderator, 'GET', '/admin/player-reports')).json() as AdminPlayerReportsResponse;
    const group = open.players.find((p) => p.user_id === them.user.id)!;
    expect(group).toMatchObject({ username: them.username, status: 'active', reporters: 3 });
    // Newest first; a guest reporter has no name.
    expect(group.reports.map((r) => r.reporter)).toEqual([null, named[1]!.username, named[0]!.username]);
    expect(group.reports.map((r) => r.reason)).toEqual(['harassment', 'harassment', 'username']);

    const closed = await send(moderator, 'POST', `/admin/player-reports/${them.user.id}`, {
      status: 'actioned',
      note: 'Took the username away',
    });
    expect(closed.json()).toEqual({ closed: 3 });
    expect(
      (
        (await send(moderator, 'GET', '/admin/player-reports')).json() as AdminPlayerReportsResponse
      ).players.some((p) => p.user_id === them.user.id),
    ).toBe(false);
    const actioned = (
      (
        await send(moderator, 'GET', '/admin/player-reports?status=actioned')
      ).json() as AdminPlayerReportsResponse
    ).players.find((p) => p.user_id === them.user.id)!;
    expect(actioned.reports[0]).toMatchObject({
      status: 'actioned',
      reviewed_by: 'Ngozi Mod',
      review_note: 'Took the username away',
    });
    expect(
      (
        await send(moderator, 'POST', `/admin/player-reports/${them.user.id}`, {
          status: 'dismissed',
          note: 'Again',
        })
      ).statusCode,
    ).toBe(404);

    // The player's Safety tab shows them too.
    const safety = (
      await send(support, 'GET', `/admin/users/${them.user.id}/safety`)
    ).json() as AdminSafetyResponse;
    expect(safety.reports).toHaveLength(3);
    expect(safety.reports.every((r) => r.status === 'actioned')).toBe(true);
  });
});

describe('blocks', () => {
  it('lists the players you blocked, and only to you', async () => {
    const a = await signedUp();
    const b = await signedUp();
    const friends = async (p: { access: string }) =>
      (await send(p.access, 'GET', '/v1/friends')).json() as FriendsResponse;
    expect((await send(a.access, 'POST', '/v1/blocks', { user_id: b.user.id })).statusCode).toBe(204);
    expect((await friends(a)).blocked.map((e) => e.user.id)).toEqual([b.user.id]);
    expect((await friends(b)).blocked).toEqual([]);
    expect((await send(a.access, 'DELETE', `/v1/blocks/${b.user.id}`)).statusCode).toBe(204);
    expect((await friends(a)).blocked).toEqual([]);
  });
});

describe('a deleted account', () => {
  it('takes the reports about it, and its own reports lose their link to it', async () => {
    const gone = await account();
    const other = await account();
    await report(other.access, gone.user.id, { reason: 'username', place: 'profile' });
    await report(gone.access, other.user.id, { reason: 'cheating', place: 'duel' });
    await eraseAccount(t.pool, t.config.analyticsKey, gone.user.id, t.clock.now(), {
      handledBy: 'player',
      source: 'app',
    });
    expect(await reportsOn(gone.user.id)).toEqual([]);
    expect(await reportsOn(other.user.id)).toMatchObject([{ reporter_id: null, reason: 'cheating' }]);
  });
});
