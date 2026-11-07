/**
 * Paystack's checkout as a pop-up over the shop (InlineJS v2), so the player never leaves the
 * game (the owner's ask of 7 Nov 2026). The server starts the transaction for the pack's price
 * and gives its access code; the pop-up only shows it. Whatever the pop-up says, the coins come
 * from the server asking Paystack. When the pop-up can't load (blocked, offline), the shop goes
 * to Paystack's page instead.
 */
import { loadScript } from '../../platform/loadScript';

const INLINE_JS = 'https://js.paystack.co/v2/inline.js';

interface PaystackPopup {
  resumeTransaction(
    accessCode: string,
    callbacks: {
      onLoad?: () => void;
      onSuccess?: (transaction: { reference?: string }) => void;
      onCancel?: () => void;
      onError?: (error: { message?: string }) => void;
    },
  ): unknown;
}

/** paid: Paystack's pop-up says so (the server still checks); closed: they shut it. */
export type PopupOutcome = 'paid' | 'closed' | 'unavailable';

const timeout = (ms: number) =>
  new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timed out')), ms));

export async function payInPopup(accessCode: string): Promise<PopupOutcome> {
  try {
    await Promise.race([loadScript(INLINE_JS), timeout(10_000)]);
  } catch {
    return 'unavailable';
  }
  const Pop = (window as unknown as { PaystackPop?: new () => PaystackPopup }).PaystackPop;
  if (!Pop) return 'unavailable';
  return new Promise<PopupOutcome>((resolve) => {
    let shown = false;
    try {
      new Pop().resumeTransaction(accessCode, {
        onLoad: () => {
          shown = true;
        },
        onSuccess: () => resolve('paid'),
        onCancel: () => resolve('closed'),
        // Couldn't show the checkout: Paystack's page instead. Once shown, it's like closing it.
        onError: () => resolve(shown ? 'closed' : 'unavailable'),
      });
    } catch {
      resolve('unavailable');
    }
  });
}
