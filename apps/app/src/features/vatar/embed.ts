/**
 * Shey You Sabi? inside Lagos Life (the owner's ask of 8 Nov 2026): the same web app, opened in
 * Lagos Life's Games app at /lagos-life/, in their frame. There:
 * - the player is their Lagos Life self: our server checks the SDK's session with Vatar, and we
 *   ask again whenever our session runs out (the website's sign-in cookie can't work in a frame);
 * - coin packs are paid through Lagos Life's pay sheet and checked by our server before coins move;
 * - their XP goes to Lagos Life's leaderboard for the game;
 * - nothing their rules forbid shows: sign-in, other ways to pay, sharing, downloads, new tabs,
 *   notifications, install prompts, and no usage stats (no tracking of their players).
 */
import { Platform } from 'react-native';
import { create } from 'zustand';
import { routes, type VatarClaimResponse } from '@sheyyousabi/shared-types';
import { api } from '../../api';
import { loadSdk, sdkCode, type VatarLeaderboard, type VatarPlayer, type VatarSdk } from './sdk';

const FLAG = 'sheyyousabi.lagosLife';
const onWeb = Platform.OS === 'web' && typeof window !== 'undefined';

function inFrame(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    // A cross-site parent that won't even say: framed.
    return true;
  }
}

function remembered(): boolean {
  try {
    return sessionStorage.getItem(FLAG) === '1';
  } catch {
    return false;
  }
}

const framed = onWeb && inFrame();
const entered = onWeb && window.location.pathname.replace(/\/+$/, '') === '/lagos-life';
if (entered && framed) {
  try {
    sessionStorage.setItem(FLAG, '1');
  } catch {
    // Storage blocked: this page load still knows.
  }
}

/** Running inside Lagos Life's frame. */
export const embedded = framed && (entered || remembered());
/** /lagos-life/ opened in a normal browser tab: it only works inside Lagos Life. */
export const openedOutsideLagosLife = entered && !framed;

export const useLagosLife = create<{
  player: VatarPlayer | null;
  /** Signed in for the first time just now: Welcome (language) and the taste test first. */
  firstRun: boolean;
}>(() => ({ player: null, firstRun: false }));

let sdk: VatarSdk | null = null;
let started: Promise<string> | null = null;

/** A Vatar session token: init()'s the first time, a fresh one after (they last 15 minutes). */
async function vatarSession(): Promise<string> {
  sdk ??= await loadSdk();
  const ready = sdk;
  if (!started) {
    started = ready.init().then((first) => {
      useLagosLife.setState({ player: first.player });
      return first.session;
    });
    started.catch(() => {
      started = null;
    });
    return started;
  }
  await started;
  return (await ready.session()).session;
}

if (embedded) {
  api.setRenewer(async () => {
    const res = await api.signInWithVatar(await vatarSession());
    if (res.is_new) useLagosLife.setState({ firstRun: true });
    return res;
  });
}

export type LagosLifeBuy = VatarClaimResponse['outcome'] | 'cancelled' | 'failed';

/** Asks our server to check a purchase with Vatar and give its coins (once). */
export async function claimPurchase(purchaseId: string): Promise<VatarClaimResponse['outcome']> {
  const res = await api.post<VatarClaimResponse>(routes.vatarClaim(), { purchase_id: purchaseId });
  return res.outcome;
}

/** Opens Lagos Life's pay sheet for a pack (its sku is the product id in Vatar's dashboard). */
export async function buyInLagosLife(sku: string): Promise<LagosLifeBuy> {
  sdk ??= await loadSdk();
  let purchaseId: string;
  try {
    ({ purchaseId } = await sdk.purchase(sku));
  } catch (err) {
    return sdkCode(err) === 'cancelled' ? 'cancelled' : 'failed';
  }
  try {
    return await claimPurchase(purchaseId);
  } catch {
    // Paid, but our check didn't get through: the webhook, or the next open, gives the coins.
    return 'pending';
  }
}

/** Paid purchases not given yet (the game closed during a payment), and ones paid elsewhere. */
export async function watchPurchases(onGranted: () => void): Promise<() => void> {
  sdk ??= await loadSdk();
  const take = (purchaseId: string) =>
    void claimPurchase(purchaseId)
      .then((outcome) => outcome === 'granted' && onGranted())
      .catch(() => undefined);
  for (const p of await sdk.purchases().catch(() => [])) take(p.purchaseId);
  return sdk.onPurchase((p) => take(p.purchaseId));
}

const SCORE_EVERY_MS = 20_000;
let sentXp = 0;
let sentAt = 0;
let waiting: ReturnType<typeof setTimeout> | null = null;

/** Puts the player's XP on Lagos Life's board (it keeps the best; one score per 20 s). */
export function submitXp(xp: number): void {
  const score = Math.floor(xp);
  if (!embedded || score <= sentXp) return;
  const wait = sentAt + SCORE_EVERY_MS - Date.now();
  if (waiting) clearTimeout(waiting);
  waiting = setTimeout(
    () => {
      waiting = null;
      void (async () => {
        sdk ??= await loadSdk();
        await sdk.submitScore(score);
        sentXp = score;
        sentAt = Date.now();
      })().catch(() => undefined);
    },
    Math.max(0, wait),
  );
}

export async function leaderboard(): Promise<VatarLeaderboard> {
  sdk ??= await loadSdk();
  return sdk.leaderboard();
}
