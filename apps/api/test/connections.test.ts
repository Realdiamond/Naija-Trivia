/**
 * Where players connect from (migration 0037): each new or renewed session notes the address,
 * with its country and Nigerian state; staff see it on the Devices tab, with how many other
 * players used the same address; it goes when the account is erased.
 */
import { randomInt } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AdminDevicesResponse, AuthResponse } from '@sheyyousabi/shared-types';
import { SYSTEM_ADMIN_ID } from '../src/admin/permissions';
import { AdminSessions } from '../src/admin/sessions';
import { eraseAccount } from '../src/compliance/erase';
import { newId } from '../src/ids';
import { bearer, createTestApp, newDeviceId } from './helpers';

// Test addresses (RFC 5737): 198.51.100.x is "Lagos", 203.0.113.x is "abroad".
const locateIp = (ip: string) =>
  ip.startsWith('198.51.100.')
    ? { country: 'NG', state: 'LA' }
    : ip.startsWith('203.0.113.')
      ? { country: 'GB', state: null }
      : { country: null, state: null };

let t: Awaited<ReturnType<typeof createTestApp>>;
beforeAll(async () => {
  t = await createTestApp({}, { locateIp });
  await t.pool.query(
    `INSERT INTO admin_users (id, email, name, status) VALUES ($1, 'system@sheyyousabi.invalid', 'System', 'removed')
     ON CONFLICT (id) DO NOTHING`,
    [SYSTEM_ADMIN_ID],
  );
});
afterAll(() => t.close());

const ip = () => `198.51.100.${randomInt(1, 255)}`;

async function guestFrom(forwardedFor: string, deviceId = newDeviceId()) {
  const res = await t.app.inject({
    method: 'POST',
    url: '/v1/auth/guest',
    headers: { 'x-forwarded-for': forwardedFor },
    payload: { device_id: deviceId, platform: 'android' },
  });
  expect(res.statusCode).toBeLessThan(300);
  return res.json() as AuthResponse;
}

const connections = async (userId: string) =>
  (
    await t.pool.query<{ ip: string; country: string | null; state: string | null; times: number }>(
      `SELECT host(ip) AS ip, trim(country) AS country, trim(state) AS state, times
         FROM user_connections WHERE user_id = $1 ORDER BY first_seen_at, ip`,
      [userId],
    )
  ).rows;

async function staffToken(): Promise<string> {
  const id = newId('adm');
  await t.pool.query('INSERT INTO admin_users (id, email, name) VALUES ($1, $2, $3)', [
    id,
    `conn-${randomInt(1e9)}@sheyyousabi.app`,
    'Support',
  ]);
  await t.pool.query('INSERT INTO admin_role_grants (admin_id, role, granted_by) VALUES ($1, $2, $3)', [
    id,
    'support',
    SYSTEM_ADMIN_ID,
  ]);
  return (await new AdminSessions(t.redis, t.clock.now).create(id)).token;
}

describe('where players connect from', () => {
  it('notes the address of each new and renewed session, with its country and state', async () => {
    const home = ip();
    const deviceId = newDeviceId();
    const guest = await guestFrom(home, deviceId);
    expect(await connections(guest.user.id)).toEqual([{ ip: home, country: 'NG', state: 'LA', times: 1 }]);

    // Signing in again from home counts; a session renewed abroad adds the new address.
    await guestFrom(home, deviceId);
    t.clock.t += 60_000;
    const renewed = await t.app.inject({
      method: 'POST',
      url: '/v1/auth/refresh',
      headers: { 'x-forwarded-for': '203.0.113.7', 'x-platform': 'android' },
      payload: { refresh: (await guestFrom(home, deviceId)).refresh },
    });
    expect(renewed.statusCode).toBe(200);
    expect(await connections(guest.user.id)).toEqual([
      { ip: home, country: 'NG', state: 'LA', times: 3 },
      { ip: '203.0.113.7', country: 'GB', state: null, times: 1 },
    ]);
  });

  it('takes the address Heroku saw, not one the client wrote in X-Forwarded-For', async () => {
    const real = ip();
    const guest = await guestFrom(`203.0.113.99, ${real}`);
    expect((await connections(guest.user.id)).map((c) => c.ip)).toEqual([real]);
  });

  it('shows staff the addresses on the Devices tab, with the other players there', async () => {
    const shared = ip();
    const player = await guestFrom(shared);
    await guestFrom(shared);
    await guestFrom(shared);
    const res = await t.app.inject({
      method: 'GET',
      url: `/admin/users/${player.user.id}/devices`,
      headers: bearer(await staffToken()),
    });
    expect(res.statusCode).toBe(200);
    expect((res.json() as AdminDevicesResponse).connections).toMatchObject([
      { ip: shared, country: 'NG', state: 'LA', times: 1, others: 2 },
    ]);
  });

  it('goes with the account', async () => {
    const guest = await guestFrom(ip());
    await eraseAccount(t.pool, t.config.analyticsKey, guest.user.id, t.clock.now(), {
      handledBy: 'player',
      source: 'app',
    });
    expect(await connections(guest.user.id)).toEqual([]);
  });
});
