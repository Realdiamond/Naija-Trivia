/**
 * The wallet (API §2.8): a player's coins and gems, and what moved them. Guests have a wallet too;
 * it moves into their account when they sign in to one. And rewarded ads (step 2.4c): AdMob's
 * signed callback pays, and the app asks how many will still pay today.
 */
import type { FastifyInstance } from 'fastify';
import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { COIN_PACKS, coinPack } from '@sheyyousabi/game-rules';
import {
  ErrorCode,
  PaystackCheckoutRequest,
  ShopEventRequest,
  type PaystackCheckoutResponse,
  type PaystackLatestResponse,
  VatarClaimRequest,
  type VatarClaimResponse,
  type PaystackVerifyResponse,
  WalletHistoryQuery,
  type ShopResponse,
  type RewardedAdStatus,
  type LedgerReason,
  type Currency,
  type Wallet,
  type WalletHistory,
  type PaymentBackOutReason,
} from '@sheyyousabi/shared-types';
import type { AppDeps } from '../app';
import { audienceOf } from '../liveops/store';
import { requireAuth } from '../auth/context';
import { ApiError, parse } from '../errors';
import { raiseStaffAlert } from '../admin/alerts';
import { rewardAd, rewardedLeft, verifySsv, type AdKeys } from './ads';
import { handleRevenueCat, type RevenueCatEvent } from './purchases';
import { refundPaystack, settlePaystack, startPaystackCheckout } from './paystack';
import { claimVatarPurchase } from '../vatar/purchases';
import { balances, userAccount } from './ledger';

/** How a back-out reason reads in a staff alert. */
const BACKOUT_WORDS: Record<PaymentBackOutReason, string> = {
  too_expensive: 'too expensive',
  no_card: "doesn't have a way to pay",
  payment_failed: 'the payment failed',
  just_looking: 'just looking',
  no_account: "didn't want to sign in",
  other: 'something else',
};

const PAGE = 30;

export function economyRoutes(app: FastifyInstance, deps: AppDeps, adKeys: AdKeys): void {
  // AdMob's server-side verification callback: signed by Google, so no sign-in. Anything we
  // accept (paid, over the day's cap, seen before, not ours) is a 200, so Google stops retrying.
  app.get('/v1/ads/ssv', { config: { rateLimit: { max: 600, timeWindow: '1 minute' } } }, async (request) => {
    const query = request.url.split('?')[1] ?? '';
    const callback = await verifySsv(query, adKeys);
    if (!callback) throw new ApiError(403, ErrorCode.forbidden, 'Not a verified AdMob callback');
    const outcome = await rewardAd(deps, callback);
    request.log.info({ outcome, transaction_id: callback.transactionId }, 'rewarded ad callback');
    return { outcome };
  });

  // Switched off (step 2.7c), the shop has nothing to sell; store purchases already made still pay.
  app.get('/v1/shop', async (request): Promise<ShopResponse> => {
    const open = await deps.liveops.isOn('shop.enabled', audienceOf(request));
    return { packs: open ? [...COIN_PACKS] : [], paystack: open && deps.paystack !== null };
  });

  // Website payments through Paystack (7 Nov 2026). The coins come only from settlePaystack, once
  // Paystack itself says paid: never from anything the browser says.
  const paystackOff = () =>
    new ApiError(404, ErrorCode.notFound, 'Not available', 'Paying on the website isn’t switched on yet.');
  app.post(
    '/v1/shop/paystack/checkout',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (request): Promise<PaystackCheckoutResponse> => {
      const auth = requireAuth(request);
      const body = parse(PaystackCheckoutRequest, request.body);
      if (!deps.paystack || !(await deps.liveops.isOn('shop.enabled', audienceOf(request))))
        throw paystackOff();
      const started = await startPaystackCheckout(deps, deps.paystack, {
        userId: auth.userId,
        sku: body.sku,
        email: body.email,
      });
      return {
        reference: started.reference,
        access_code: started.accessCode,
        authorization_url: started.authorizationUrl,
      };
    },
  );

  /**
   * Back in the Android app from the website's shop (8 Nov 2026): did the player pay, and did they
   * already say there what stopped them? So the app only asks "What stopped you?" when it should.
   */
  const Since = z.object({ since: z.iso.datetime() });
  app.get(
    '/v1/shop/paystack/latest',
    { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (request): Promise<PaystackLatestResponse> => {
      const auth = requireAuth(request);
      if (!deps.paystack) throw paystackOff();
      const now = deps.clock.now();
      // The phone's clock may be off: a little before, and never more than a day back.
      const since = new Date(
        Math.max(Date.parse(parse(Since, request.query).since) - 120_000, now - 86_400_000),
      );
      const latest = (
        await deps.pool.query<{ store_tx_id: string; created_at: Date }>(
          `SELECT store_tx_id, created_at FROM purchases
            WHERE user_id = $1 AND store = 'paystack' AND created_at >= $2
            ORDER BY created_at DESC LIMIT 1`,
          [auth.userId, since],
        )
      ).rows[0];
      const asked = async (from: Date) =>
        (
          await deps.pool.query(
            'SELECT 1 FROM payment_backouts WHERE user_id = $1 AND created_at >= $2 LIMIT 1',
            [auth.userId, from],
          )
        ).rowCount! > 0;
      if (!latest) return { outcome: 'none', coins: 0, sku: null, asked: await asked(since) };
      const settled = await settlePaystack(deps, deps.paystack, latest.store_tx_id, auth.userId);
      return { ...settled, asked: await asked(latest.created_at) };
    },
  );

  app.get('/v1/shop/paystack/:reference', async (request): Promise<PaystackVerifyResponse> => {
    const auth = requireAuth(request);
    const { reference } = request.params as { reference: string };
    if (!deps.paystack) throw paystackOff();
    if (!/^sys_[0-9a-f]{24}$/.test(reference)) throw new ApiError(404, ErrorCode.notFound, 'No such payment');
    return settlePaystack(deps, deps.paystack, reference, auth.userId);
  });

  /**
   * Inside Lagos Life (8 Nov 2026): after Lagos Life's pay sheet says paid (or when the game opens
   * with purchases not yet delivered), the game asks us to check the purchase with Vatar.
   */
  app.post('/v1/shop/vatar/claim', async (request): Promise<VatarClaimResponse> => {
    const auth = requireAuth(request);
    const { purchase_id: id } = parse(VatarClaimRequest, request.body);
    if (!deps.vatar) throw new ApiError(503, ErrorCode.featureOff, 'Buying in Lagos Life is off');
    const claimed = await claimVatarPurchase(deps, deps.vatar, id, auth.userId);
    if (!claimed)
      throw new ApiError(404, ErrorCode.notFound, 'No such purchase', 'We don’t know that purchase.');
    return claimed;
  });

  // Paystack's webhook, signed with our secret key over the exact body: so this one route keeps
  // the body as text until the signature is checked. Anything signed gets a 200 so Paystack stops.
  void app.register(async (scoped) => {
    scoped.addContentTypeParser('application/json', { parseAs: 'string' }, (_request, body, done) => {
      done(null, body);
    });
    scoped.post(
      '/v1/webhooks/paystack',
      { config: { rateLimit: { max: 600, timeWindow: '1 minute' } } },
      async (request) => {
        const raw = typeof request.body === 'string' ? request.body : '';
        const signature = request.headers['x-paystack-signature'];
        if (
          !deps.paystack ||
          !deps.paystack.signedBy(raw, typeof signature === 'string' ? signature : undefined)
        ) {
          throw new ApiError(401, ErrorCode.unauthorized, 'Not signed by Paystack');
        }
        const event = JSON.parse(raw) as {
          event?: string;
          data?: { reference?: string; transaction_reference?: string; transaction?: { reference?: string } };
        };
        const reference = event.data?.reference;
        let outcome = 'ignored';
        if (event.event === 'charge.success' && reference?.startsWith('sys_')) {
          outcome = await settlePaystack(deps, deps.paystack, reference)
            .then((r) => r.outcome)
            .catch(() => 'unknown');
        } else if (event.event === 'refund.processed') {
          const refunded = event.data?.transaction_reference ?? event.data?.transaction?.reference;
          if (refunded?.startsWith('sys_')) outcome = await refundPaystack(deps, refunded);
        }
        request.log.info({ event: event.event, outcome }, 'paystack webhook');
        return { outcome };
      },
    );
    // Vatar's purchase.paid, signed with the webhook secret over the exact body. It is a nudge,
    // not proof: the purchase is checked with Vatar's API before any coins move. Vatar wants an
    // answer within 5 s, so the check runs after we answer.
    scoped.post(
      '/v1/webhooks/vatar',
      { config: { rateLimit: { max: 600, timeWindow: '1 minute' } } },
      async (request) => {
        const raw = typeof request.body === 'string' ? request.body : '';
        const signature = request.headers['x-vatar-signature'];
        if (!deps.vatar || !deps.vatar.signedBy(raw, typeof signature === 'string' ? signature : undefined)) {
          throw new ApiError(401, ErrorCode.unauthorized, 'Not signed by Vatar');
        }
        let body: Record<string, unknown>;
        try {
          body = JSON.parse(raw) as Record<string, unknown>;
        } catch {
          body = {};
        }
        const header = request.headers['x-vatar-event'];
        const event = typeof header === 'string' ? header : (body.type ?? body.event);
        const data = (body.data ?? body) as Record<string, unknown>;
        const purchaseId = [data.purchaseId, data.purchase_id, data.id].find(
          (v): v is string => typeof v === 'string' && v.length > 0 && v.length <= 100,
        );
        if (event === 'purchase.paid' && purchaseId) {
          const vatar = deps.vatar;
          void claimVatarPurchase(deps, vatar, purchaseId).then(
            (r) => request.log.info({ purchaseId, outcome: r?.outcome ?? 'not_ours' }, 'vatar webhook'),
            (err: unknown) => request.log.error({ err, purchaseId }, 'vatar webhook check failed'),
          );
        } else {
          request.log.info({ event }, 'vatar webhook ignored');
        }
        return { ok: true };
      },
    );
  });

  // The payment journey for staff alerts: once an hour per player for opening the shop, once in
  // ten minutes per pack for tapping buy, so a curious player doesn't flood anyone's phone.
  app.post(
    '/v1/shop/events',
    { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const { userId } = requireAuth(request);
      const body = parse(ShopEventRequest, request.body);
      const now = deps.clock.now();
      const user = await deps.pool.query<{ username: string | null }>(
        'SELECT username FROM users WHERE id = $1',
        [userId],
      );
      const name = user.rows[0]?.username ?? 'A guest';
      const pack = body.sku ? coinPack(body.sku) : null;
      if (body.kind === 'opened') {
        await raiseStaffAlert(deps.pool, {
          kind: 'payment_opened',
          title: 'Someone opened the shop 👀',
          body: `${name} is looking at coin packs.`,
          url: `/staff/player/${userId}`,
          dedupeKey: `payment_opened:${userId}:${Math.floor(now / 3_600_000)}`,
          now,
        });
      } else if (body.kind === 'cancelled') {
        const reason = body.reason ?? 'other';
        await deps.pool.query(
          'INSERT INTO payment_backouts (user_id, sku, reason, note, created_at) VALUES ($1, $2, $3, $4, $5)',
          [userId, pack?.sku ?? null, reason, body.note || null, new Date(now)],
        );
        await raiseStaffAlert(deps.pool, {
          kind: 'payment_cancelled',
          title: pack
            ? `Backed out of paying ₦${pack.price_ngn.toLocaleString('en-NG')}`
            : 'Backed out of paying',
          body: `${name}: ${BACKOUT_WORDS[reason]}${body.note ? ` · “${body.note}”` : ''}`,
          url: `/staff/player/${userId}`,
          dedupeKey: `payment_cancelled:${userId}:${now}`,
          now,
        });
      } else if (pack) {
        await raiseStaffAlert(deps.pool, {
          kind: 'payment_started',
          title: `Started paying: ₦${pack.price_ngn.toLocaleString('en-NG')}`,
          body: `${name} tapped buy on ${pack.coins.toLocaleString('en-NG')} coins.`,
          url: `/staff/player/${userId}`,
          dedupeKey: `payment_started:${userId}:${pack.sku}:${Math.floor(now / 600_000)}`,
          now,
        });
      }
      return reply.status(204).send();
    },
  );

  // RevenueCat's webhook (TRD FR-ECO-3): its Authorization header must match our secret. Anything
  // handled is a 200 so RevenueCat stops retrying; a failure is a 500 and it tries again.
  app.post('/v1/webhooks/revenuecat', async (request) => {
    const expected = deps.config.revenueCatWebhookAuth;
    const given = request.headers.authorization ?? '';
    if (
      !expected ||
      given.length !== expected.length ||
      !timingSafeEqual(Buffer.from(given), Buffer.from(expected))
    ) {
      throw new ApiError(401, ErrorCode.unauthorized, 'Not RevenueCat');
    }
    const event = (request.body as { event?: RevenueCatEvent } | undefined)?.event;
    if (!event || typeof event.type !== 'string') {
      throw new ApiError(400, ErrorCode.validation, 'The request is not valid', 'event: missing');
    }
    const outcome = await handleRevenueCat(deps, event);
    request.log.info({ outcome, type: event.type, event_id: event.id }, 'revenuecat webhook');
    return { outcome };
  });

  app.get('/v1/ads/rewarded', async (request): Promise<RewardedAdStatus> => {
    const { userId, platform } = requireAuth(request);
    const config = await deps.liveops.values(platform);
    return {
      coins: config['econ.rewarded_ad_coins'],
      left_today: await rewardedLeft(deps.pool, userId, deps.clock.now(), config['ads.rewarded_daily_cap']),
    };
  });

  app.get('/v1/wallet', async (request): Promise<Wallet> => balances(deps.pool, requireAuth(request).userId));

  app.get('/v1/wallet/history', async (request): Promise<WalletHistory> => {
    const { userId } = requireAuth(request);
    const { before } = parse(WalletHistoryQuery, request.query);
    const rows = (
      await deps.pool.query<{
        id: string;
        amount: string;
        currency: Currency;
        reason: LedgerReason;
        ref_type: string | null;
        ref_id: string | null;
        created_at: Date;
      }>(
        `SELECT e.id, e.amount, a.currency, t.reason, t.ref_type, t.ref_id, e.created_at
           FROM ledger_entries e
           JOIN ledger_accounts a ON a.id = e.account_id
           JOIN ledger_transactions t ON t.id = e.transaction_id
          WHERE e.account_id = ANY($1) AND ($2::bigint IS NULL OR e.id < $2)
          ORDER BY e.id DESC LIMIT $3`,
        [[userAccount(userId, 'coins'), userAccount(userId, 'gems')], before ?? null, PAGE],
      )
    ).rows;
    return {
      items: rows.map((r) => ({
        id: r.id,
        amount: Number(r.amount),
        currency: r.currency,
        reason: r.reason,
        ref_type: r.ref_type,
        ref_id: r.ref_id,
        created_at: r.created_at.toISOString(),
      })),
      next: rows.length === PAGE ? rows[rows.length - 1]!.id : null,
    };
  });
}
