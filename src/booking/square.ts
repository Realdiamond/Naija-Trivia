// Square Payments API (card payments, refunds) and webhook signature checks.
// Card numbers never reach this server: the browser sends a one-time token from Square's own card field.
import type { Env } from '../env';

export const squareReady = (env: Env) => !!(env.SQUARE_ACCESS_TOKEN && env.SQUARE_APP_ID && env.SQUARE_LOCATION_ID);
/** Developer machines only: a stand-in Square for tests (tests/e2e/fake-square.cjs). Never used on preview or production. */
export const squareTestBase = (env: Env) => (env.ENVIRONMENT === 'development' && env.SQUARE_ENV !== 'production' && /^http:\/\/(localhost|127\.0\.0\.1):\d{2,5}$/.test(env.SQUARE_TEST_BASE ?? '') ? env.SQUARE_TEST_BASE! : null);
const base = (env: Env) => squareTestBase(env) ?? (env.SQUARE_ENV === 'production' ? 'https://connect.squareup.com' : 'https://connect.squareupsandbox.com');
export const sdkUrl = (env: Env) => { const t = squareTestBase(env); return t ? `${t}/sdk.js` : env.SQUARE_ENV === 'production' ? 'https://web.squarecdn.com/v1/square.js' : 'https://sandbox.web.squarecdn.com/v1/square.js'; };

type SquareError = { category: string; code: string; detail?: string };
export type PayResult =
  | { ok: true; paymentId: string; status: string; amount: number }
  | { ok: false; retryable: boolean; message: string; code: string; declined?: boolean };

async function call(env: Env, path: string, body: unknown): Promise<{ status: number; json: any }> {
  let lastErr: unknown;
  // Retry network failures and 5xx with the SAME idempotency key (Square returns the original result, never charges twice).
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(base(env) + path, {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.SQUARE_ACCESS_TOKEN}`, 'Content-Type': 'application/json', 'Square-Version': '2025-01-23' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15000),
      });
      const json = await res.json().catch(() => ({}));
      if (res.status >= 500 && attempt < 2) { await new Promise((r) => setTimeout(r, 400 * 2 ** attempt + Math.random() * 200)); continue; }
      return { status: res.status, json };
    } catch (e) { lastErr = e; await new Promise((r) => setTimeout(r, 400 * 2 ** attempt)); }
  }
  throw lastErr ?? new Error('square unreachable');
}

const FRIENDLY: Record<string, string> = {
  CARD_DECLINED: 'Your card was declined. Please try another card.',
  CVV_FAILURE: 'The security code (CVV) didn’t match. Please check it and try again.',
  ADDRESS_VERIFICATION_FAILURE: 'The postal code didn’t match your card. Please check it.',
  INVALID_EXPIRATION: 'The expiry date isn’t valid.',
  GENERIC_DECLINE: 'Your card was declined. Please try another card.',
  INSUFFICIENT_FUNDS: 'Your card was declined (insufficient funds).',
  INVALID_CARD: 'That card number isn’t valid.',
  CARD_EXPIRED: 'That card has expired.',
  VERIFY_CVV_FAILURE: 'The security code (CVV) didn’t match.',
};

export async function createPayment(env: Env, p: { idempotencyKey: string; sourceId: string; verificationToken?: string; amountCents: number; orderRef: string; note: string; email: string }): Promise<PayResult> {
  try {
    const { status, json } = await call(env, '/v2/payments', {
      idempotency_key: p.idempotencyKey,
      source_id: p.sourceId,
      verification_token: p.verificationToken || undefined,
      amount_money: { amount: p.amountCents, currency: 'CAD' },
      location_id: env.SQUARE_LOCATION_ID,
      reference_id: p.orderRef,
      note: p.note.slice(0, 500),
      buyer_email_address: p.email,
      autocomplete: true,
    });
    if (status === 200 && json.payment) {
      const pay = json.payment;
      if (pay.status === 'COMPLETED' || pay.status === 'APPROVED') return { ok: true, paymentId: pay.id, status: pay.status, amount: Number(pay.amount_money?.amount ?? 0) };
      // PENDING = Square hasn't decided yet: treat like a network problem (the webhook confirms it later)
      if (pay.status === 'PENDING') return { ok: false, retryable: true, code: 'PENDING', message: 'Your payment is still being checked. Please wait a minute before trying again — you won’t be charged twice.' };
      return { ok: false, retryable: false, code: pay.status, message: 'The payment wasn’t completed. Please try again.' };
    }
    const err: SquareError | undefined = json.errors?.[0];
    console.log(JSON.stringify({ event: 'square_payment_error', status, code: err?.code, category: err?.category }));
    return { ok: false, retryable: status >= 500 || status === 429, declined: err?.category === 'PAYMENT_METHOD_ERROR', code: err?.code ?? String(status), message: FRIENDLY[err?.code ?? ''] ?? 'The payment couldn’t be processed. Please check your card details or try another card.' };
  } catch {
    // Unknown outcome (network). The webhook will confirm if it went through; the customer is told to check before retrying.
    return { ok: false, retryable: true, code: 'NETWORK', message: 'We couldn’t reach the payment service. Please wait a moment and try again — you won’t be charged twice.' };
  }
}

export async function refundPayment(env: Env, p: { idempotencyKey: string; paymentId: string; amountCents: number; reason: string }) {
  const { status, json } = await call(env, '/v2/refunds', {
    idempotency_key: p.idempotencyKey, payment_id: p.paymentId, amount_money: { amount: p.amountCents, currency: 'CAD' }, reason: p.reason.slice(0, 190),
  });
  if (status === 200 && json.refund) return { ok: true as const, refundId: json.refund.id as string, status: json.refund.status as string };
  return { ok: false as const, message: json.errors?.[0]?.detail ?? 'Refund failed.' };
}

/** Square signs webhooks with HMAC-SHA256 over (notification URL + raw body). Constant-time compare. */
export async function verifyWebhook(env: Env, url: string, body: string, signature: string | undefined): Promise<boolean> {
  if (!env.SQUARE_WEBHOOK_SIGNATURE_KEY || !signature) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.SQUARE_WEBHOOK_SIGNATURE_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(url + body)));
  const expected = btoa(String.fromCharCode(...mac));
  const a = new TextEncoder().encode(expected), b = new TextEncoder().encode(signature);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

/** Settings → Connections "Check Square": reads the shop location with the saved key (nothing is charged). */
export async function squareCheck(env: Env): Promise<{ ok: true; name: string; status: string; currency: string } | { ok: false; message: string }> {
  if (!squareReady(env)) return { ok: false, message: 'The Square keys are not set yet.' };
  try {
    const res = await fetch(`${base(env)}/v2/locations/${encodeURIComponent(env.SQUARE_LOCATION_ID!)}`, {
      headers: { Authorization: `Bearer ${env.SQUARE_ACCESS_TOKEN}`, 'Square-Version': '2025-01-23' }, signal: AbortSignal.timeout(10000),
    });
    const json: any = await res.json().catch(() => ({}));
    if (res.ok && json.location) return { ok: true, name: String(json.location.name ?? ''), status: String(json.location.status ?? ''), currency: String(json.location.currency ?? '') };
    if (res.status === 401) return { ok: false, message: 'Square refused the access token (wrong, expired, or for the other mode — test vs live).' };
    if (res.status === 404) return { ok: false, message: 'Square has no location with this Location ID for this account.' };
    return { ok: false, message: `Square answered ${res.status}: ${String(json.errors?.[0]?.detail ?? '').slice(0, 160)}` };
  } catch {
    return { ok: false, message: 'Square could not be reached. Try again in a moment.' };
  }
}
