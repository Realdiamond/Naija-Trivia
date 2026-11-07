/**
 * Coin packs on the website and the iPhone web app, through Paystack (the owner's ask of
 * 7 Nov 2026; Google Play stays the Android app's way to pay). The player picks a pack, the
 * server starts a Paystack transaction for the pack's Naira price and sends the player to
 * Paystack's own checkout page (card, bank transfer, USSD…). Coins are added only once Paystack
 * itself says the payment succeeded for the right amount: when the player comes back (we ask
 * Paystack), or when Paystack's signed webhook arrives, whichever is first. Each purchase pays
 * once; a refund takes back what is left of its coins.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { coinPack, type CoinPack } from '@sheyyousabi/game-rules';
import { ErrorCode } from '@sheyyousabi/shared-types';
import type { AppDeps } from '../app';
import { raiseStaffAlert } from '../admin/alerts';
import { withTransaction } from '../db';
import { ApiError } from '../errors';
import type { EventContext } from '../events';
import { newId } from '../ids';
import { grantCoins, reclaimCoins } from './ledger';
import { emitCoins } from './purchases';

export interface PaystackTransaction {
  /** 'success', 'failed', 'abandoned', 'ongoing', 'pending'… as Paystack says it. */
  status: string;
  /** In kobo. */
  amount: number;
  currency: string;
  /** What Paystack charged us, in kobo, once paid. */
  fees: number | null;
  channel: string | null;
}

export interface Paystack {
  /**
   * Starts a transaction. The player pays in Paystack's pop-up over the shop (`accessCode`), or
   * on Paystack's page at `authorizationUrl` when the pop-up can't load.
   */
  initialize(input: {
    email: string;
    amountKobo: number;
    reference: string;
    callbackUrl: string;
    metadata: Record<string, string>;
  }): Promise<{ authorizationUrl: string; accessCode: string }>;
  /** Paystack's own word on a transaction. */
  verify(reference: string): Promise<PaystackTransaction>;
  /** Whether a webhook body was signed with our secret key. */
  signedBy(rawBody: string, signature: string | undefined): boolean;
  /** A test key: no real money moves. */
  test: boolean;
}

const BASE = 'https://api.paystack.co';

export function paystackSignature(rawBody: string, secret: string): string {
  return createHmac('sha512', secret).update(rawBody).digest('hex');
}

function signedBy(secret: string, rawBody: string, signature: string | undefined): boolean {
  if (!signature) return false;
  const expected = Buffer.from(paystackSignature(rawBody, secret));
  const given = Buffer.from(signature);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** The real Paystack API, with the secret key (sk_test_… or sk_live_…). */
export function httpPaystack(secret: string, fetchImpl: typeof fetch = fetch): Paystack {
  const call = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
    const res = await fetchImpl(`${BASE}${path}`, {
      ...init,
      headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await res.json().catch(() => ({}))) as { status?: boolean; message?: string; data?: T };
    if (!res.ok || !body.status || !body.data) {
      throw new ApiError(
        502,
        ErrorCode.internal,
        'Paystack did not answer',
        `Paystack said: ${body.message ?? res.status}. Try again in a minute.`,
      );
    }
    return body.data;
  };
  return {
    test: secret.startsWith('sk_test_'),
    signedBy: (raw, signature) => signedBy(secret, raw, signature),
    async initialize(input) {
      const data = await call<{ authorization_url: string; access_code: string }>('/transaction/initialize', {
        method: 'POST',
        body: JSON.stringify({
          email: input.email,
          amount: input.amountKobo,
          currency: 'NGN',
          reference: input.reference,
          callback_url: input.callbackUrl,
          metadata: input.metadata,
        }),
      });
      return { authorizationUrl: data.authorization_url, accessCode: data.access_code };
    },
    async verify(reference) {
      const data = await call<{
        status: string;
        amount: number;
        currency: string;
        fees: number | null;
        channel: string | null;
      }>(`/transaction/verify/${encodeURIComponent(reference)}`);
      return {
        status: data.status,
        amount: data.amount,
        currency: data.currency,
        fees: data.fees ?? null,
        channel: data.channel ?? null,
      };
    },
  };
}

/**
 * For development and the end-to-end tests only (a key starting sk_fake_): no Paystack, the
 * "checkout" comes straight back to the game paid. Never in production (config.ts refuses it).
 */
export function fakePaystack(secret: string): Paystack {
  const started = new Map<string, number>();
  return {
    test: true,
    signedBy: (raw, signature) => signedBy(secret, raw, signature),
    async initialize(input) {
      started.set(input.reference, input.amountKobo);
      const back = new URL(input.callbackUrl);
      back.searchParams.set('reference', input.reference);
      return { authorizationUrl: back.toString(), accessCode: `fake_${input.reference}` };
    },
    async verify(reference) {
      const amount = started.get(reference);
      return amount === undefined
        ? { status: 'abandoned', amount: 0, currency: 'NGN', fees: null, channel: null }
        : { status: 'success', amount, currency: 'NGN', fees: 0, channel: 'card' };
    },
  };
}

/** Paystack's local fee (1.5% + ₦100, no ₦100 under ₦2,500, at most ₦2,000), for the revenue numbers. */
export function paystackFeeKobo(amountKobo: number): number {
  const fee = amountKobo * 0.015 + (amountKobo >= 250_000 ? 10_000 : 0);
  return Math.min(200_000, Math.round(fee));
}

const looksLikeEmail = (s: string) => /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(s);

/** The email Paystack sends the receipt to: the one given, or the account's email sign-in. */
async function receiptEmail(deps: Pick<AppDeps, 'pool'>, userId: string, given?: string): Promise<string> {
  const typed = given?.trim().toLowerCase();
  if (typed) {
    if (!looksLikeEmail(typed)) {
      throw new ApiError(
        400,
        ErrorCode.validation,
        'Check the email',
        'That email address doesn’t look right.',
      );
    }
    return typed;
  }
  const found = await deps.pool.query<{ subject: string }>(
    "SELECT subject FROM auth_identities WHERE user_id = $1 AND provider = 'email' ORDER BY created_at LIMIT 1",
    [userId],
  );
  const email = found.rows[0]?.subject;
  if (!email) {
    throw new ApiError(
      400,
      ErrorCode.validation,
      'An email is needed',
      'Add the email Paystack should send your receipt to.',
    );
  }
  return email;
}

/** Starts paying for a pack: a pending purchase, then Paystack's checkout page. */
export async function startPaystackCheckout(
  deps: Pick<AppDeps, 'pool' | 'clock' | 'config'>,
  paystack: Paystack,
  input: { userId: string; sku: string; email?: string },
): Promise<{ reference: string; authorizationUrl: string; accessCode: string }> {
  const pack = coinPack(input.sku);
  if (!pack) throw new ApiError(404, ErrorCode.notFound, 'No such pack', `There is no pack "${input.sku}".`);
  const user = await deps.pool.query<{ status: string }>('SELECT status FROM users WHERE id = $1', [
    input.userId,
  ]);
  if (user.rows[0]?.status !== 'active') {
    // A guest's coins live on one browser; an account keeps what they paid for.
    throw new ApiError(
      403,
      ErrorCode.forbidden,
      'Sign in to buy',
      'Sign in or make an account first, so the coins you buy are never lost.',
    );
  }
  const email = await receiptEmail(deps, input.userId, input.email);
  const now = deps.clock.now();
  const reference = `sys_${randomBytes(12).toString('hex')}`;
  await deps.pool.query(
    `INSERT INTO purchases (id, user_id, store, product_id, store_tx_id, price_micros, currency, status,
                            environment, coins, created_at)
     VALUES ($1, $2, 'paystack', $3, $4, $5, 'NGN', 'pending', $6, $7, $8)`,
    [
      newId('pu', now),
      input.userId,
      pack.sku,
      reference,
      pack.price_ngn * 1e6,
      paystack.test ? 'sandbox' : 'production',
      pack.coins,
      new Date(now),
    ],
  );
  const shop = `${deps.config.publicWebUrl.replace(/\/$/, '')}/shop`;
  const { authorizationUrl, accessCode } = await paystack.initialize({
    email,
    amountKobo: pack.price_ngn * 100,
    reference,
    callbackUrl: shop,
    // Paystack's Cancel button comes back to the shop too, which then asks what stopped them.
    metadata: {
      sku: pack.sku,
      player: input.userId,
      cancel_action: `${shop}?reference=${reference}&cancelled=1`,
    },
  });
  return { reference, authorizationUrl, accessCode };
}

export type PaystackOutcome = 'paid' | 'pending' | 'failed';

/**
 * Asks Paystack about a purchase and, the first time it says paid for the right amount, adds the
 * coins. Safe to call any number of times, from the player's return and from the webhook.
 */
export async function settlePaystack(
  deps: Pick<AppDeps, 'pool' | 'clock' | 'events'>,
  paystack: Paystack,
  reference: string,
  forUser?: string,
): Promise<{ outcome: PaystackOutcome; coins: number; sku: string | null }> {
  const found = await deps.pool.query<{ user_id: string; product_id: string; status: string; coins: number }>(
    "SELECT user_id, product_id, status, coins FROM purchases WHERE store = 'paystack' AND store_tx_id = $1",
    [reference],
  );
  const row = found.rows[0];
  if (!row || (forUser && row.user_id !== forUser)) {
    throw new ApiError(404, ErrorCode.notFound, 'No such payment', 'We don’t know that payment.');
  }
  if (row.status !== 'pending') {
    return { outcome: row.status === 'completed' ? 'paid' : 'failed', coins: row.coins, sku: row.product_id };
  }
  const pack = coinPack(row.product_id)!;
  const tx = await paystack.verify(reference);
  if (tx.status !== 'success') {
    const outcome: PaystackOutcome = ['failed', 'abandoned', 'reversed'].includes(tx.status)
      ? 'failed'
      : 'pending';
    return { outcome, coins: 0, sku: pack.sku };
  }
  const now = deps.clock.now();
  if (tx.amount !== pack.price_ngn * 100 || tx.currency !== 'NGN') {
    // Paid, but not what this pack costs: someone must look before any coins are given.
    await raiseStaffAlert(deps.pool, {
      kind: 'problem',
      title: 'A Paystack payment for the wrong amount',
      body: `${tx.currency} ${(tx.amount / 100).toLocaleString('en-NG')} for ${pack.sku}, which costs ₦${pack.price_ngn.toLocaleString('en-NG')} (reference ${reference}). No coins were given.`,
      dedupeKey: `paystack_amount:${reference}`,
      now,
    });
    return { outcome: 'pending', coins: 0, sku: pack.sku };
  }
  return grant(deps, paystack, reference, pack, tx);
}

async function grant(
  deps: Pick<AppDeps, 'pool' | 'clock' | 'events'>,
  paystack: Paystack,
  reference: string,
  pack: CoinPack,
  tx: PaystackTransaction,
): Promise<{ outcome: PaystackOutcome; coins: number; sku: string }> {
  const now = deps.clock.now();
  const done = await withTransaction(deps.pool, async (client) => {
    const purchase = (
      await client.query<{ id: string; user_id: string }>(
        `UPDATE purchases SET status = 'completed' WHERE store_tx_id = $1 AND status = 'pending' RETURNING id, user_id`,
        [reference],
      )
    ).rows[0];
    // The other path (return or webhook) got there first.
    if (!purchase) return null;
    const key = `iap:paystack:${reference}`;
    const change = await grantCoins(client, purchase.user_id, pack.coins, {
      key,
      reason: 'iap',
      refType: 'purchase',
      refId: purchase.id,
      now,
    });
    await client.query(
      'UPDATE purchases SET ledger_tx_id = (SELECT id FROM ledger_transactions WHERE idempotency_key = $2) WHERE id = $1',
      [purchase.id, key],
    );
    const user = (
      await client.query<{ username: string | null; last_platform: EventContext['platform'] | null }>(
        'SELECT username, last_platform FROM users WHERE id = $1',
        [purchase.user_id],
      )
    ).rows[0];
    await raiseStaffAlert(client, {
      kind: 'payment_paid',
      title: `Paid ₦${pack.price_ngn.toLocaleString('en-NG')} 💰`,
      body: `${user?.username ?? 'A player'} bought ${pack.coins.toLocaleString('en-NG')} coins on the website (Paystack${tx.channel ? `, ${tx.channel.replace(/_/g, ' ')}` : ''}).${
        paystack.test ? ' A test payment: no real money.' : ''
      }`,
      url: `/staff/player/${purchase.user_id}`,
      now,
    });
    return { userId: purchase.user_id, change, platform: user?.last_platform ?? 'web' };
  });
  if (done) {
    const ctx: EventContext = { userId: done.userId, platform: done.platform };
    const fees = tx.fees ?? paystackFeeKobo(tx.amount);
    await deps.events.emit(
      'purchase_completed',
      { sku: pack.sku, store: 'paystack', net_kobo: tx.amount - fees },
      ctx,
    );
    await emitCoins(deps, done.change, ctx);
  }
  return { outcome: 'paid', coins: pack.coins, sku: pack.sku };
}

/** A refund Paystack processed: takes back what is left of the purchase's coins, once. */
export async function refundPaystack(
  deps: Pick<AppDeps, 'pool' | 'clock' | 'events'>,
  reference: string,
): Promise<'refunded' | 'duplicate'> {
  const now = deps.clock.now();
  const result = await withTransaction(deps.pool, async (client) => {
    const purchase = (
      await client.query<{ id: string; user_id: string; product_id: string; coins: number | null }>(
        `UPDATE purchases SET status = 'refunded', refunded_at = $2
          WHERE store = 'paystack' AND store_tx_id = $1 AND status = 'completed' RETURNING id, user_id, product_id, coins`,
        [reference, new Date(now)],
      )
    ).rows[0];
    if (!purchase) return null;
    const change = await reclaimCoins(client, purchase.user_id, purchase.coins ?? 0, {
      key: `refund:paystack:${reference}`,
      reason: 'refund',
      refType: 'purchase',
      refId: purchase.id,
      now,
    });
    return { purchase, change };
  });
  if (!result) return 'duplicate';
  const pack = coinPack(result.purchase.product_id);
  const ctx: EventContext = { userId: result.purchase.user_id, platform: 'web' };
  const amount = (pack?.price_ngn ?? 0) * 100;
  await deps.events.emit(
    'purchase_refunded',
    { sku: result.purchase.product_id, store: 'paystack', net_kobo: -(amount - paystackFeeKobo(amount)) },
    ctx,
  );
  await emitCoins(deps, result.change, ctx);
  return 'refunded';
}
