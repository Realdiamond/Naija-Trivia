/**
 * Coin packs on the website through Paystack (the owner's ask of 7 Nov 2026): an account starts a
 * checkout, and coins arrive only once Paystack says paid for the pack's price, exactly once,
 * whether the player comes back first or Paystack's signed webhook does. Refunds take them back.
 */
import { randomInt } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type {
  PaystackCheckoutResponse,
  PaystackVerifyResponse,
  ShopResponse,
  Wallet,
} from '@sheyyousabi/shared-types';
import { paystackSignature, type Paystack, type PaystackTransaction } from '../src/economy/paystack';
import { bearer, createTestApp, signInGuest } from './helpers';

const SECRET = 'sk_test_paystack_stand_in';

/** A Paystack the tests drive: what verify says for each reference, and what was started. */
function standIn() {
  const answers = new Map<string, PaystackTransaction>();
  const started: Array<{ email: string; amountKobo: number; reference: string; callbackUrl: string }> = [];
  const paystack: Paystack = {
    test: true,
    signedBy: (raw, signature) => signature === paystackSignature(raw, SECRET),
    async initialize(input) {
      started.push(input);
      return {
        authorizationUrl: `https://checkout.paystack.com/${input.reference}`,
        accessCode: `ac_${input.reference}`,
      };
    },
    async verify(reference) {
      return (
        answers.get(reference) ?? { status: 'ongoing', amount: 0, currency: 'NGN', fees: null, channel: null }
      );
    },
  };
  return { paystack, answers, started };
}

let t: Awaited<ReturnType<typeof createTestApp>>;
const fake = standIn();
beforeAll(async () => {
  t = await createTestApp({}, { paystack: fake.paystack });
});
afterAll(async () => {
  await t.close();
});

async function account(email?: string) {
  const res = await t.app.inject({
    method: 'POST',
    url: '/v1/auth/google',
    payload: { id_token: await t.signGoogle({ sub: `g-pay-${randomInt(1e12)}` }), platform: 'web' },
  });
  const body = res.json() as { access: string; user: { id: string } };
  if (email) {
    await t.pool.query(
      "INSERT INTO auth_identities (id, user_id, provider, subject, verified_at) VALUES ($1, $2, 'email', $3, now())",
      [`ai_${randomInt(1e12)}`, body.user.id, email],
    );
  }
  return { access: body.access, id: body.user.id };
}

const checkout = (access: string, payload: object) =>
  t.app.inject({ method: 'POST', url: '/v1/shop/paystack/checkout', headers: bearer(access), payload });
const verify = async (access: string, reference: string) =>
  t.app.inject({ method: 'GET', url: `/v1/shop/paystack/${reference}`, headers: bearer(access) });
const wallet = async (access: string) =>
  (await t.app.inject({ method: 'GET', url: '/v1/wallet', headers: bearer(access) })).json() as Wallet;
const hook = (body: object, secret = SECRET) => {
  const raw = JSON.stringify(body);
  return t.app.inject({
    method: 'POST',
    url: '/v1/webhooks/paystack',
    headers: { 'content-type': 'application/json', 'x-paystack-signature': paystackSignature(raw, secret) },
    payload: raw,
  });
};
const paid = (amountKobo: number): PaystackTransaction => ({
  status: 'success',
  amount: amountKobo,
  currency: 'NGN',
  fees: 1500,
  channel: 'bank_transfer',
});

describe('paying on the website with Paystack', () => {
  it('starts a checkout for accounts only, with an email for the receipt', async () => {
    const shop = (await t.app.inject({ method: 'GET', url: '/v1/shop' })).json() as ShopResponse;
    expect(shop.paystack).toBe(true);

    const guest = await signInGuest(t.app);
    const refused = await checkout(guest.access, { sku: 'coins_large' });
    expect(refused.statusCode).toBe(403);
    expect(refused.json().title).toBe('Sign in to buy');

    const noEmail = await account();
    expect((await checkout(noEmail.access, { sku: 'coins_large' })).statusCode).toBe(400);
    expect((await checkout(noEmail.access, { sku: 'coins_large', email: 'not-an-email' })).statusCode).toBe(
      400,
    );
    expect((await checkout(noEmail.access, { sku: 'nothing_here', email: 'a@b.ng' })).statusCode).toBe(404);

    const p = await account('ada@example.com');
    const res = await checkout(p.access, { sku: 'coins_large' });
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json() as PaystackCheckoutResponse;
    expect(body.authorization_url).toBe(`https://checkout.paystack.com/${body.reference}`);
    expect(body.access_code).toBe(`ac_${body.reference}`);
    expect(fake.started.at(-1)).toMatchObject({
      email: 'ada@example.com',
      amountKobo: 100_000,
      reference: body.reference,
      callbackUrl: `${t.config.publicWebUrl}/shop`,
      metadata: {
        sku: 'coins_large',
        player: p.id,
        cancel_action: `${t.config.publicWebUrl}/shop?reference=${body.reference}&cancelled=1`,
      },
    });
    const row = await t.pool.query(
      'SELECT store, product_id, status, environment, coins, price_micros FROM purchases WHERE store_tx_id = $1',
      [body.reference],
    );
    expect(row.rows[0]).toMatchObject({
      store: 'paystack',
      product_id: 'coins_large',
      status: 'pending',
      environment: 'sandbox',
      coins: 2200,
      price_micros: '1000000000',
    });
  });

  it('adds the coins once Paystack says paid, exactly once, whoever asks first', async () => {
    const p = await account();
    const { reference } = (
      await checkout(p.access, { sku: 'coins_large', email: 'tolu@example.com' })
    ).json();

    // Still on Paystack's page: nothing yet.
    expect((await verify(p.access, reference)).json()).toEqual({
      outcome: 'pending',
      coins: 0,
      sku: 'coins_large',
    });
    expect((await wallet(p.access)).coins).toBe(0);

    fake.answers.set(reference, paid(100_000));
    expect((await verify(p.access, reference)).json() as PaystackVerifyResponse).toEqual({
      outcome: 'paid',
      coins: 2200,
      sku: 'coins_large',
    });
    // Coming back again, and Paystack's webhook after: no more coins.
    expect((await verify(p.access, reference)).json().outcome).toBe('paid');
    expect((await hook({ event: 'charge.success', data: { reference } })).json()).toEqual({
      outcome: 'paid',
    });
    expect((await wallet(p.access)).coins).toBe(2200);

    const alert = await t.pool.query(
      "SELECT title, body FROM staff_alerts WHERE kind = 'payment_paid' AND url = $1",
      [`/staff/player/${p.id}`],
    );
    expect(alert.rows).toEqual([
      {
        title: 'Paid ₦1,000 💰',
        body: expect.stringContaining(
          'bought 2,200 coins on the website (Paystack, bank transfer). A test payment',
        ),
      },
    ]);
    // Someone else can't look at this payment.
    const other = await account();
    expect((await verify(other.access, reference)).statusCode).toBe(404);
  });

  it('tells the Android app, back from the website, whether they paid and whether they were asked why not', async () => {
    const p = await account('bisi-back@example.com');
    const latest = async (since: number) =>
      (
        await t.app.inject({
          method: 'GET',
          url: `/v1/shop/paystack/latest?since=${new Date(since).toISOString()}`,
          headers: bearer(p.access),
        })
      ).json();
    const opened = t.clock.now();
    // Closed the website before Paystack: nothing started, nothing said yet.
    expect(await latest(opened)).toEqual({ outcome: 'none', coins: 0, sku: null, asked: false });

    t.clock.advance(60_000);
    const { reference } = (await checkout(p.access, { sku: 'coins_small' })).json();
    fake.answers.set(reference, {
      status: 'abandoned',
      amount: 0,
      currency: 'NGN',
      fees: null,
      channel: null,
    });
    expect(await latest(opened)).toEqual({ outcome: 'failed', coins: 0, sku: 'coins_small', asked: false });
    // They said why on the website: the app doesn't ask again.
    const told = await t.app.inject({
      method: 'POST',
      url: '/v1/shop/events',
      headers: bearer(p.access),
      payload: { kind: 'cancelled', sku: 'coins_small', reason: 'no_account' },
    });
    expect(told.statusCode, told.body).toBeLessThan(300);
    expect((await latest(opened)).asked).toBe(true);

    // A later visit that paid.
    t.clock.advance(10 * 60_000);
    const again = t.clock.now();
    const second = (await checkout(p.access, { sku: 'coins_small' })).json();
    fake.answers.set(second.reference, paid(30_000));
    expect(await latest(again)).toEqual({ outcome: 'paid', coins: 500, sku: 'coins_small', asked: false });
    const alert = await t.pool.query(
      "SELECT body FROM staff_alerts WHERE kind = 'payment_cancelled' AND url = $1",
      [`/staff/player/${p.id}`],
    );
    expect(alert.rows).toEqual([{ body: expect.stringContaining("didn't want to sign in") }]);
  });

  it("pays from the webhook alone when the player doesn't come back", async () => {
    const p = await account();
    const { reference } = (
      await checkout(p.access, { sku: 'coins_small', email: 'emeka@example.com' })
    ).json();
    fake.answers.set(reference, paid(30_000));
    expect(
      (await hook({ event: 'charge.success', data: { reference } }, 'sk_test_someone_else')).statusCode,
    ).toBe(401);
    expect((await hook({ event: 'charge.success', data: { reference } })).json()).toEqual({
      outcome: 'paid',
    });
    expect((await wallet(p.access)).coins).toBe(500);
    // Not ours, or not a payment: a 200 so Paystack stops, and nothing happens.
    expect((await hook({ event: 'charge.success', data: { reference: 'T_someone_elses' } })).json()).toEqual({
      outcome: 'ignored',
    });
    expect((await hook({ event: 'transfer.success', data: {} })).json()).toEqual({ outcome: 'ignored' });
  });

  it('gives nothing for the wrong amount, and tells the staff', async () => {
    const p = await account();
    const { reference } = (await checkout(p.access, { sku: 'coins_xxl', email: 'ngozi@example.com' })).json();
    fake.answers.set(reference, paid(100));
    expect((await verify(p.access, reference)).json().outcome).toBe('pending');
    expect((await wallet(p.access)).coins).toBe(0);
    const problem = await t.pool.query('SELECT title FROM staff_alerts WHERE dedupe_key = $1', [
      `paystack_amount:${reference}`,
    ]);
    expect(problem.rows).toEqual([{ title: 'A Paystack payment for the wrong amount' }]);
  });

  it('takes back what is left of the coins when Paystack refunds, once', async () => {
    const p = await account();
    const { reference } = (
      await checkout(p.access, { sku: 'coins_medium', email: 'bisi@example.com' })
    ).json();
    fake.answers.set(reference, paid(50_000));
    await verify(p.access, reference);
    expect((await wallet(p.access)).coins).toBe(1000);
    const refund = { event: 'refund.processed', data: { transaction_reference: reference } };
    expect((await hook(refund)).json()).toEqual({ outcome: 'refunded' });
    expect((await hook(refund)).json()).toEqual({ outcome: 'duplicate' });
    expect((await wallet(p.access)).coins).toBe(0);
    const row = await t.pool.query('SELECT status FROM purchases WHERE store_tx_id = $1', [reference]);
    expect(row.rows[0].status).toBe('refunded');
  });

  it('is off without a key', async () => {
    const off = await createTestApp();
    try {
      const shop = (await off.app.inject({ method: 'GET', url: '/v1/shop' })).json() as ShopResponse;
      expect(shop.paystack).toBe(false);
      const guest = await signInGuest(off.app);
      expect(
        (
          await off.app.inject({
            method: 'POST',
            url: '/v1/shop/paystack/checkout',
            headers: bearer(guest.access),
            payload: { sku: 'coins_small' },
          })
        ).statusCode,
      ).toBe(404);
    } finally {
      await off.close();
    }
  });
});
