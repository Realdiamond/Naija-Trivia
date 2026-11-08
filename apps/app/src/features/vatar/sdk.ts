/**
 * The Vatar Games SDK (v1) that Lagos Life gives games in its frame: a ~5 KB script loaded from
 * lagoslife.app itself (their docs say not to copy it: it gets security fixes), which talks only
 * to Lagos Life's own window. Every call returns a promise; refusals are Errors with a `.code`.
 */

export interface VatarPlayer {
  /** Per-game pseudonym: `t_…` in the sandbox, `p_…` live. */
  id: string;
  name: string;
  /** A PNG data URL, or null. */
  avatar: string | null;
}

export interface VatarLeaderboard {
  top: Array<{ rank: number; name: string; score: number }>;
  me: { rank: number; label: string; score: number } | null;
}

export interface VatarSdk {
  init(): Promise<{
    player: VatarPlayer;
    session: string;
    mode: 'live' | 'test';
    theme: 'dark' | 'light';
  }>;
  session(): Promise<{ session: string; exp: number }>;
  purchase(productId: string): Promise<{ purchaseId: string; productId: string }>;
  onPurchase(fn: (p: { purchaseId: string; productId: string }) => void): () => void;
  purchases(): Promise<Array<{ purchaseId: string; productId: string }>>;
  submitScore(n: number): Promise<{ best: number; accepted: boolean }>;
  leaderboard(): Promise<VatarLeaderboard>;
  onPause(fn: () => void): () => void;
  onResume(fn: () => void): () => void;
}

export const SDK_URL = 'https://lagoslife.app/sdk/vatar-games-v1.js';

declare global {
  interface Window {
    Vatar?: VatarSdk;
  }
}

let loading: Promise<VatarSdk> | null = null;

/** Adds Lagos Life's script once and waits for it (10 s at most). */
export function loadSdk(): Promise<VatarSdk> {
  loading ??= new Promise<VatarSdk>((resolve, reject) => {
    if (window.Vatar) return resolve(window.Vatar);
    const script = document.createElement('script');
    script.src = SDK_URL;
    script.async = true;
    const timer = setTimeout(() => reject(new Error('timeout')), 10_000);
    script.onload = () => {
      clearTimeout(timer);
      if (window.Vatar) resolve(window.Vatar);
      else reject(new Error('not_loaded'));
    };
    script.onerror = () => {
      clearTimeout(timer);
      reject(new Error('not_loaded'));
    };
    document.head.appendChild(script);
  }).catch((err: unknown) => {
    loading = null;
    throw err;
  });
  return loading;
}

/** The `.code` of an SDK refusal ("cancelled", "payment_failed", "not_framed"…), if it has one. */
export function sdkCode(err: unknown): string | null {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : null;
}
