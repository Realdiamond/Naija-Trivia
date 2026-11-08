/**
 * Shey You Sabi? inside Lagos Life (the owner's ask of 8 Nov 2026, Vatar Games SDK): a Lagos Life
 * player signs in with the session token Vatar gives the game, gets a username from their Lagos
 * Life name and family-safe settings; a coin pack paid through Lagos Life's pay sheet adds coins
 * once Vatar says it is paid for this player at the pack's price, exactly once, whether the game
 * asks first or Vatar's signed webhook does. (Who may frame our pages: hosting.test.ts.)
 */
import { randomInt } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AuthResponse, VatarClaimResponse, Wallet } from '@sheyyousabi/shared-types';
import { vatarSignature, type Vatar, type VatarPurchase, type VatarSession } from '../src/vatar/client';
import { usernameBase } from '../src/vatar/names';
import { bearer, createTestApp } from './helpers';

const WEBHOOK_SECRET = 'vtr_whsec_test_stand_in';

/** A Vatar the tests drive: who each session is, each purchase, and what was delivered. */
function standIn() {
  const sessions = new Map<string, VatarSession>();
  const purchases = new Map<string, VatarPurchase>();
  const delivered: string[] = [];
  const vatar: Vatar = {
    mode: 'test',
    async verifySession(session) {
      return sessions.get(session) ?? null;
    },
    async purchase(id) {
      return purchases.get(id) ?? null;
    },
    async deliver(id) {
      delivered.push(id);
      const p = purchases.get(id);
      if (p?.status === 'refunded') return 'refunded';
      if (p) p.status = 'delivered';
      return 'delivered';
    },
    signedBy: (raw, signature) => signature === vatarSignature(raw, WEBHOOK_SECRET),
  };
  return { vatar, sessions, purchases, delivered };
}

let t: Awaited<ReturnType<typeof createTestApp>>;
const fake = standIn();
beforeAll(async () => {
  t = await createTestApp({}, { vatar: fake.vatar });
});
afterAll(async () => {
  await t.close();
});
beforeEach(() => {
  fake.delivered.length = 0;
});

const signIn = (session: string) =>
  t.app.inject({ method: 'POST', url: '/v1/auth/vatar', payload: { session, platform: 'web' } });

/** A Lagos Life player with a fresh session token; signs them in. */
async function player(name: string) {
  const playerId = `t_${randomInt(1e12)}`;
  const session = `sess_${playerId}`;
  fake.sessions.set(session, { playerId, name, gameId: 'g_sys', exp: 0, mode: 'test' });
  const res = await signIn(session);
  return { playerId, session, res, body: res.json() as AuthResponse & { is_new?: boolean } };
}

function paid(playerId: string, productId = 'coins_medium', amount = 500): VatarPurchase {
  const purchase: VatarPurchase = {
    id: `pur_${randomInt(1e12)}`,
    productId,
    playerId,
    amount,
    currency: 'NGN',
    status: 'paid',
    createdAt: new Date(t.clock.now()).toISOString(),
    mode: 'test',
  };
  fake.purchases.set(purchase.id, purchase);
  return purchase;
}

const claim = (access: string, purchaseId: string) =>
  t.app.inject({
    method: 'POST',
    url: '/v1/shop/vatar/claim',
    headers: bearer(access),
    payload: { purchase_id: purchaseId },
  });
const wallet = async (access: string) =>
  (await t.app.inject({ method: 'GET', url: '/v1/wallet', headers: bearer(access) })).json() as Wallet;

describe('signing in from Lagos Life', () => {
  it('makes one account per Lagos Life player, named from Lagos Life and family-safe', async () => {
    const first = await player('Tunde Bakare');
    expect(first.res.statusCode).toBe(201);
    expect(first.body.user.username).toBe('Tunde_Bakare');
    expect(first.body.user.status).toBe('active');
    const row = (
      await t.pool.query(
        'SELECT family_mode, discoverable, acquisition_source, age_band FROM users WHERE id = $1',
        [first.body.user.id],
      )
    ).rows[0];
    expect(row).toEqual({
      family_mode: true,
      discoverable: false,
      acquisition_source: 'lagos_life',
      age_band: null,
    });

    // The same player again (a fresh token, as when our session runs out): the same account.
    const again = `sess_again_${first.playerId}`;
    fake.sessions.set(again, { playerId: first.playerId, name: 'Tunde Bakare', mode: 'test' });
    const back = await signIn(again);
    expect(back.statusCode).toBe(200);
    expect((back.json() as AuthResponse).user.id).toBe(first.body.user.id);
  });

  it('keeps names unique, and makes up one when the Lagos Life name can’t be a username', async () => {
    const a = await player('Ada Ebi');
    const b = await player('Ada Ebi');
    expect(a.body.user.username).toBe('Ada_Ebi');
    expect(b.body.user.username).toMatch(/^Ada_Ebi\d{2,5}$/);
    expect(usernameBase('  Chí   Ọ̀kọ̀  ')).toBe('Chi_Oko');
    expect(usernameBase('😎')).toBe('LagosPlayer');
    expect(usernameBase('12345')).toBe('LagosPlayer');
    expect(usernameBase('Admin Boss')).toBe('LagosPlayer');
  });

  it('refuses a token Lagos Life doesn’t confirm', async () => {
    expect((await signIn('sess_made_up')).statusCode).toBe(401);
  });
});

describe('coin packs paid through Lagos Life', () => {
  it('adds the pack’s coins once, then tells Vatar it was delivered', async () => {
    const p = await player('Bisi Buyer');
    const before = (await wallet(p.body.access)).coins;
    const purchase = paid(p.playerId);
    const first = await claim(p.body.access, purchase.id);
    expect(first.json()).toEqual({
      outcome: 'granted',
      coins: 1000,
      sku: 'coins_medium',
    } satisfies VatarClaimResponse);
    expect((await wallet(p.body.access)).coins).toBe(before + 1000);
    expect(fake.delivered).toEqual([purchase.id]);

    // Asking again pays nothing more.
    expect((await claim(p.body.access, purchase.id)).json()).toMatchObject({ outcome: 'already' });
    expect((await wallet(p.body.access)).coins).toBe(before + 1000);
    const row = (
      await t.pool.query('SELECT store, environment, status, coins FROM purchases WHERE store_tx_id = $1', [
        `vatar:${purchase.id}`,
      ])
    ).rows[0];
    expect(row).toEqual({ store: 'vatar', environment: 'sandbox', status: 'completed', coins: 1000 });
  });

  it('gives nothing for someone else’s purchase, a wrong price, an unknown product or a refund', async () => {
    const p = await player('Emeka Careful');
    const other = await player('Someone Else');
    const before = (await wallet(p.body.access)).coins;

    expect((await claim(p.body.access, paid(other.playerId).id)).statusCode).toBe(404);
    expect((await claim(p.body.access, 'pur_unknown')).statusCode).toBe(404);
    expect((await claim(p.body.access, paid(p.playerId, 'coins_medium', 100).id)).json()).toMatchObject({
      outcome: 'pending',
      coins: 0,
    });
    expect((await claim(p.body.access, paid(p.playerId, 'gold_bars', 500).id)).json()).toMatchObject({
      outcome: 'pending',
      coins: 0,
    });
    const refunded = { ...paid(p.playerId), status: 'refunded' as const };
    fake.purchases.set(refunded.id, refunded);
    expect((await claim(p.body.access, refunded.id)).json()).toMatchObject({ outcome: 'refunded', coins: 0 });

    expect((await wallet(p.body.access)).coins).toBe(before);
    const alerts = await t.pool.query(
      "SELECT count(*)::int AS n FROM staff_alerts WHERE title = 'A Lagos Life purchase that matches no coin pack'",
    );
    expect(alerts.rows[0].n).toBeGreaterThanOrEqual(2);
  });

  it('Vatar’s signed webhook pays too, and only once with the game’s own check', async () => {
    const p = await player('Webhook Wale');
    const before = (await wallet(p.body.access)).coins;
    const purchase = paid(p.playerId, 'coins_small', 300);
    const raw = JSON.stringify({ id: 'dlv_1', type: 'purchase.paid', data: { purchaseId: purchase.id } });

    const unsigned = await t.app.inject({
      method: 'POST',
      url: '/v1/webhooks/vatar',
      headers: { 'content-type': 'application/json', 'x-vatar-event': 'purchase.paid' },
      payload: raw,
    });
    expect(unsigned.statusCode).toBe(401);

    const signed = await t.app.inject({
      method: 'POST',
      url: '/v1/webhooks/vatar',
      headers: {
        'content-type': 'application/json',
        'x-vatar-event': 'purchase.paid',
        'x-vatar-signature': vatarSignature(raw, WEBHOOK_SECRET),
      },
      payload: raw,
    });
    expect(signed.statusCode).toBe(200);
    // The check runs after the answer; wait for the coins.
    await expect.poll(async () => (await wallet(p.body.access)).coins).toBe(before + 500);
    expect((await claim(p.body.access, purchase.id)).json()).toMatchObject({ outcome: 'already' });
    expect((await wallet(p.body.access)).coins).toBe(before + 500);
  });
});
