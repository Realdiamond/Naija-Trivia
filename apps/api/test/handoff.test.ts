/**
 * The Android shop pays on the website (the owner's ask of 7 Nov 2026): a one-time link signs the
 * website in to the app's account, so bought coins land on the account playing in the app.
 */
import { createHash, randomInt } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AuthResponse, WebHandoffResponse } from '@sheyyousabi/shared-types';
import { bearer, createTestApp, signInGuest } from './helpers';

let t: Awaited<ReturnType<typeof createTestApp>>;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t.close();
});

const SAME_SITE = { 'x-requested-with': 'sheyyousabi', origin: 'http://localhost:8081' };

async function account() {
  const res = await t.app.inject({
    method: 'POST',
    url: '/v1/auth/google',
    payload: { id_token: await t.signGoogle({ sub: `g-hand-${randomInt(1e12)}` }), platform: 'android' },
  });
  const body = res.json() as { access: string; user: { id: string } };
  return { access: body.access, id: body.user.id };
}

const handoff = (access: string) =>
  t.app.inject({ method: 'POST', url: '/v1/auth/handoff', headers: bearer(access) });
const redeem = (token: string, headers: Record<string, string> = SAME_SITE) =>
  t.app.inject({ method: 'POST', url: '/v1/auth/handoff/redeem', headers, payload: { token } });
const tokenOf = (url: string) => new URL(url).searchParams.get('handoff')!;

describe('the Android shop’s link to the website', () => {
  it('signs the website in to the app’s account, once', async () => {
    const p = await account();
    const res = await handoff(p.access);
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json() as WebHandoffResponse;
    expect(body.expires_in).toBe(120);
    expect(body.url).toMatch(
      new RegExp(`^${t.config.publicWebUrl.replace(/\/+$/, '')}/shop\\?handoff=[\\w-]{43}$`),
    );

    const used = await redeem(tokenOf(body.url));
    expect(used.statusCode, used.body).toBe(200);
    expect((used.json() as AuthResponse).user.id).toBe(p.id);
    // A web session: the refresh token is a cookie, not in the body.
    expect((used.json() as AuthResponse).refresh).toBeUndefined();
    expect(String(used.headers['set-cookie'])).toMatch(/ws_rt=/);

    // Only once.
    const again = await redeem(tokenOf(body.url));
    expect(again.statusCode).toBe(401);
    expect(again.json().title).toBe('This link has expired');
  });

  it('is for accounts only, and only from the website', async () => {
    const guest = await signInGuest(t.app);
    const refused = await handoff(guest.access);
    expect(refused.statusCode).toBe(403);
    expect(refused.json().title).toBe('Sign in to buy');
    expect((await t.app.inject({ method: 'POST', url: '/v1/auth/handoff' })).statusCode).toBe(401);

    const p = await account();
    const token = tokenOf((await handoff(p.access)).json().url);
    // Another site can't sign someone in with it.
    expect(
      (await redeem(token, { 'x-requested-with': 'sheyyousabi', origin: 'https://evil.example' })).statusCode,
    ).toBe(403);
    expect((await redeem('not-a-real-token-at-all-000000000')).statusCode).toBe(401);
    // Still unused after those: the website itself can use it.
    expect((await redeem(token)).statusCode).toBe(200);
  });

  it('expires after two minutes', async () => {
    const p = await account();
    const token = tokenOf((await handoff(p.access)).json().url);
    // Kept only as a hash of the token, for 120 seconds.
    const key = `handoff:${createHash('sha256').update(token).digest('hex')}`;
    expect(await t.redis.get(key)).toBe(p.id);
    expect(await t.redis.ttl(key)).toBeGreaterThan(100);
    await t.redis.del(key);
    expect((await redeem(token)).statusCode).toBe(401);
  });

  it('no longer works for a banned account', async () => {
    const p = await account();
    const token = tokenOf((await handoff(p.access)).json().url);
    await t.pool.query("UPDATE users SET status = 'banned' WHERE id = $1", [p.id]);
    expect((await redeem(token)).statusCode).toBe(401);
  });
});
