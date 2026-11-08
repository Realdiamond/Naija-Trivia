/** Coins and the wallet (GDD §5.1, API §2.8). Gems come with the shop's premium items (v1.1). */
import { z } from 'zod';

export const Currency = z.enum(['coins', 'gems']);
export type Currency = z.infer<typeof Currency>;

/** Why coins moved. The app turns each into words in the wallet's history. */
export const LedgerReason = z.enum([
  'duel_win',
  'duel_loss',
  'duel_draw',
  'daily',
  'level_up',
  /** A guest's coins, moved into the account they signed in to. */
  'merge',
  'lifeline',
  'rewarded_ad',
  'iap',
  'refund',
  'admin_grant',
  /** Unlocking a coins pack (step 2.8f). */
  'pack',
]);
export type LedgerReason = z.infer<typeof LedgerReason>;

export const Wallet = z.object({
  coins: z.number().int().min(0),
  gems: z.number().int().min(0),
});
export type Wallet = z.infer<typeof Wallet>;

export const WalletEntry = z.object({
  id: z.string(),
  /** Positive when earned, negative when spent. */
  amount: z.number().int(),
  currency: Currency,
  reason: LedgerReason,
  /** What it was for: `duel` (a duel id), `daily` (its number), `level` (the level reached). */
  ref_type: z.string().nullable(),
  ref_id: z.string().nullable(),
  created_at: z.iso.datetime(),
});
export type WalletEntry = z.infer<typeof WalletEntry>;

export const WalletHistoryQuery = z.object({
  /** The `next` of the page before. */
  before: z.string().regex(/^\d+$/).optional(),
});

export const WalletHistory = z.object({
  items: z.array(WalletEntry),
  next: z.string().nullable(),
});
export type WalletHistory = z.infer<typeof WalletHistory>;

/** Rewarded ads (step 2.4c): what one pays, and how many more will pay today. */
export const RewardedAdStatus = z.object({
  coins: z.number().int().min(0),
  left_today: z.number().int().min(0),
});
export type RewardedAdStatus = z.infer<typeof RewardedAdStatus>;

/** A coin pack (doc 11 §3, step 2.4d). The store shows the price the player actually pays. */
export const CoinPackView = z.object({
  sku: z.string(),
  coins: z.number().int().positive(),
  bonus_pct: z.number().int().min(0),
  /** The Naira list price, for when the store's own price isn't known. */
  price_ngn: z.number().int().positive(),
  /** Marked in the shop: "Most popular" or "Best value". */
  tag: z.enum(['popular', 'best']).nullable(),
});
export type CoinPackView = z.infer<typeof CoinPackView>;

export const ShopResponse = z.object({
  packs: z.array(CoinPackView),
  /** The website can pay through Paystack (7 Nov 2026); phones pay through their store. */
  paystack: z.boolean(),
});
export type ShopResponse = z.infer<typeof ShopResponse>;

/** Starts paying for a pack on the website. `email` is for the receipt, when the account has none. */
export const PaystackCheckoutRequest = z
  .object({ sku: z.string().min(1).max(40), email: z.string().trim().max(254).optional() })
  .strict();
export type PaystackCheckoutRequest = z.infer<typeof PaystackCheckoutRequest>;

export const PaystackCheckoutResponse = z.object({
  reference: z.string(),
  /** Opens Paystack's pop-up over the shop (InlineJS resumeTransaction). */
  access_code: z.string(),
  /** Paystack's checkout page: where the website goes when the pop-up can't load. */
  authorization_url: z.string(),
});
export type PaystackCheckoutResponse = z.infer<typeof PaystackCheckoutResponse>;

/** After paying: paid (coins added), pending (Paystack hasn't confirmed yet) or failed. */
export const PaystackVerifyResponse = z.object({
  outcome: z.enum(['paid', 'pending', 'failed']),
  coins: z.number().int(),
  sku: z.string().nullable(),
});
export type PaystackVerifyResponse = z.infer<typeof PaystackVerifyResponse>;

/**
 * Back in the Android app from the website's shop (8 Nov 2026): the player's latest Paystack
 * payment started since `since`, and whether they already said what stopped them there.
 * `none`: they didn't get as far as Paystack.
 */
export const PaystackLatestResponse = z.object({
  outcome: z.enum(['paid', 'pending', 'failed', 'none']),
  coins: z.number().int(),
  sku: z.string().nullable(),
  /** A "What stopped you?" answer was already sent, so the app shouldn't ask again. */
  asked: z.boolean(),
});
export type PaystackLatestResponse = z.infer<typeof PaystackLatestResponse>;

/** A coin pack paid through Lagos Life's pay sheet (Vatar): the server checks it with Vatar. */
export const VatarClaimRequest = z.object({ purchase_id: z.string().min(1).max(100) });
export type VatarClaimRequest = z.infer<typeof VatarClaimRequest>;

/**
 * `granted`: coins added now; `already`: given before (this or another check got there first);
 * `refunded`: Lagos Life refunded it, so no coins; `pending`: not paid yet, or it needs a look.
 */
export const VatarClaimResponse = z.object({
  outcome: z.enum(['granted', 'already', 'refunded', 'pending']),
  coins: z.number().int(),
  sku: z.string().nullable(),
});
export type VatarClaimResponse = z.infer<typeof VatarClaimResponse>;

/** The payment journey, for the staff alerts (step 2.9b): the shop opened, a buy tapped. */
/** Why someone backed out of paying, if they say (the owner's ask of 7 Nov 2026). */
export const PaymentBackOutReason = z.enum([
  'too_expensive',
  'no_card',
  'payment_failed',
  'just_looking',
  /** Asked to sign in first, and didn't want to (8 Nov 2026). */
  'no_account',
  'other',
]);
export type PaymentBackOutReason = z.infer<typeof PaymentBackOutReason>;

export const ShopEventRequest = z.object({
  kind: z.enum(['opened', 'started', 'cancelled']),
  sku: z.string().max(40).optional(),
  /** For `cancelled`: why, and a note if they wrote one. */
  reason: PaymentBackOutReason.optional(),
  note: z.string().trim().max(300).optional(),
});
export type ShopEventRequest = z.infer<typeof ShopEventRequest>;

/** What a finished game paid one player. */
export const GameReward = z.object({
  coins: z.number().int().min(0),
  xp: z.number().int().min(0),
});
export type GameReward = z.infer<typeof GameReward>;
