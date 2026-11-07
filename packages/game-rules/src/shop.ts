/**
 * Coin packs (doc 11 §3), bought through Google Play (and the App Store later) via RevenueCat.
 * The server credits the coins for the pack bought, never an amount the store or app reports.
 * Prices are Naira list prices; what the player pays is the store's price for their country.
 */

export interface CoinPack {
  sku: string;
  coins: number;
  /** Extra coins against the smallest pack's rate, in percent. */
  bonus_pct: number;
  price_ngn: number;
  /** Marked in the shop: the one most people should pick, and the most coins for the money. */
  tag: 'popular' | 'best' | null;
}

/**
 * Six packs, from ₦300 to ₦5,000 (the owner's choice of 7 Nov 2026): 500 coins for ₦300, and more
 * extra coins the more someone buys. Each sku is the product's id in Play Console (and later the
 * App Store and Paystack), so it never changes; only coins and prices do.
 */
export const COIN_PACKS: readonly CoinPack[] = [
  { sku: 'coins_small', coins: 500, bonus_pct: 0, price_ngn: 300, tag: null },
  { sku: 'coins_medium', coins: 1000, bonus_pct: 20, price_ngn: 500, tag: null },
  { sku: 'coins_large', coins: 2200, bonus_pct: 32, price_ngn: 1000, tag: 'popular' },
  { sku: 'coins_mega', coins: 3500, bonus_pct: 40, price_ngn: 1500, tag: null },
  { sku: 'coins_xl', coins: 6500, bonus_pct: 56, price_ngn: 2500, tag: null },
  { sku: 'coins_xxl', coins: 14000, bonus_pct: 68, price_ngn: 5000, tag: 'best' },
];

export function coinPack(sku: string): CoinPack | null {
  return COIN_PACKS.find((p) => p.sku === sku) ?? null;
}

/** The share of a store sale we keep (Play and the App Store small-business rate). */
export const STORE_TAKEHOME = 0.85;
