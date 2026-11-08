/**
 * Coin packs bought inside Lagos Life (the owner's ask of 8 Nov 2026). Lagos Life's own pay sheet
 * takes the money; the game then asks this server to check the purchase, and Vatar's signed
 * purchase.paid webhook does the same in case the game was closed first. Coins are added only
 * when Vatar itself says the purchase is paid, for this player, for the pack's exact price, and
 * only once per purchase id; then Vatar is told it was delivered. The product ids in Vatar's
 * dashboard are our pack skus (coins_small … coins_xxl).
 */
import { coinPack } from '@sheyyousabi/game-rules';
import type { VatarClaimResponse } from '@sheyyousabi/shared-types';
import type { AppDeps } from '../app';
import { raiseStaffAlert } from '../admin/alerts';
import { withTransaction } from '../db';
import type { EventContext } from '../events';
import { newId } from '../ids';
import { grantCoins } from '../economy/ledger';
import { emitCoins } from '../economy/purchases';
import type { Vatar } from './client';

/** Vatar keeps 30% and pays the payment fees from it (Developer Agreement §6). */
export const VATAR_CREATOR_SHARE = 0.7;

/** The identity subject a Lagos Life player signs in with: test and live players never mix. */
export const vatarSubject = (mode: 'live' | 'test', playerId: string) => `${mode}:${playerId}`;

export async function claimVatarPurchase(
  deps: Pick<AppDeps, 'pool' | 'clock' | 'events'>,
  vatar: Vatar,
  purchaseId: string,
  /** The player asking (from the game); none for the webhook, which finds them from the purchase. */
  forUser?: string,
): Promise<VatarClaimResponse | null> {
  const purchase = await vatar.purchase(purchaseId);
  if (!purchase) return null;
  const owner = (
    await deps.pool.query<{ user_id: string }>(
      "SELECT user_id FROM auth_identities WHERE provider = 'vatar' AND subject = $1",
      [vatarSubject(purchase.mode, purchase.playerId)],
    )
  ).rows[0]?.user_id;
  // Someone else's purchase, or a player who never opened the game: nothing to give here.
  if (!owner || (forUser && owner !== forUser)) return null;

  const pack = coinPack(purchase.productId);
  const now = deps.clock.now();
  if (purchase.status === 'refunded') return { outcome: 'refunded', coins: 0, sku: pack?.sku ?? null };
  if (!pack || purchase.amount !== pack.price_ngn || purchase.currency.toUpperCase() !== 'NGN') {
    // Paid, but not for one of our packs at its price: someone must look before any coins move.
    await raiseStaffAlert(deps.pool, {
      kind: 'problem',
      title: 'A Lagos Life purchase that matches no coin pack',
      body: `${purchase.currency} ${purchase.amount.toLocaleString('en-NG')} for "${purchase.productId}" (purchase ${purchase.id}). No coins were given. Check the products in the Vatar dashboard.`,
      dedupeKey: `vatar_product:${purchase.id}`,
      now,
    });
    return { outcome: 'pending', coins: 0, sku: pack?.sku ?? null };
  }

  const done = await withTransaction(deps.pool, async (client) => {
    const inserted = (
      await client.query<{ id: string }>(
        `INSERT INTO purchases (id, user_id, store, product_id, store_tx_id, price_micros, currency, status,
                                environment, coins, created_at)
         VALUES ($1, $2, 'vatar', $3, $4, $5, 'NGN', 'completed', $6, $7, $8)
         ON CONFLICT (store_tx_id) DO NOTHING
         RETURNING id`,
        [
          newId('pu', now),
          owner,
          pack.sku,
          `vatar:${purchase.id}`,
          pack.price_ngn * 1e6,
          purchase.mode === 'test' ? 'sandbox' : 'production',
          pack.coins,
          new Date(now),
        ],
      )
    ).rows[0];
    // The game's check and the webhook can race: the first one pays, the other finds it done.
    if (!inserted) return null;
    const key = `iap:vatar:${purchase.id}`;
    const change = await grantCoins(client, owner, pack.coins, {
      key,
      reason: 'iap',
      refType: 'purchase',
      refId: inserted.id,
      now,
    });
    await client.query(
      'UPDATE purchases SET ledger_tx_id = (SELECT id FROM ledger_transactions WHERE idempotency_key = $2) WHERE id = $1',
      [inserted.id, key],
    );
    const user = (
      await client.query<{ username: string | null }>('SELECT username FROM users WHERE id = $1', [owner])
    ).rows[0];
    await raiseStaffAlert(client, {
      kind: 'payment_paid',
      title: `Paid ₦${pack.price_ngn.toLocaleString('en-NG')} in Lagos Life 💰`,
      body: `${user?.username ?? 'A player'} bought ${pack.coins.toLocaleString('en-NG')} coins inside Lagos Life.${
        purchase.mode === 'test' ? ' A test purchase: no real money.' : ''
      }`,
      url: `/staff/player/${owner}`,
      now,
    });
    return change;
  });

  if (done) {
    const ctx: EventContext = { userId: owner, platform: 'web' };
    await deps.events.emit(
      'purchase_completed',
      { sku: pack.sku, store: 'vatar', net_kobo: Math.round(pack.price_ngn * 100 * VATAR_CREATOR_SHARE) },
      ctx,
    );
    await emitCoins(deps, done, ctx);
  }
  // Tell Vatar either way: a repeat is safe, and an earlier try may not have reached them. If it
  // fails, the coins stay given: the game asks again on its next open (Vatar lists purchases paid
  // but not delivered), and so does the webhook.
  if (purchase.status === 'paid') await vatar.deliver(purchase.id).catch(() => undefined);
  return { outcome: done ? 'granted' : 'already', coins: pack.coins, sku: pack.sku };
}
