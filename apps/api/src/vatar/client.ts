/**
 * Vatar, the company behind Lagos Life (the owner's ask of 8 Nov 2026): its Games server API,
 * which confirms who a player is and whether a purchase was paid, and the check on its webhook's
 * signature. The secret stays on this server; the game in Lagos Life's frame never sees it.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

export const VatarSession = z.object({
  playerId: z.string().min(1).max(100),
  name: z.string().max(200).nullable().optional(),
  gameId: z.string().max(100).optional(),
  exp: z.number().optional(),
  mode: z.enum(['live', 'test']),
});
export type VatarSession = z.infer<typeof VatarSession>;

/** As Vatar's docs show it: `createdAt` is epoch milliseconds, `amount` naira. */
export const VatarPurchase = z.object({
  id: z.string().min(1).max(100),
  productId: z.string().min(1).max(32),
  playerId: z.string().min(1).max(100),
  /** Naira. */
  amount: z.coerce.number(),
  currency: z.string(),
  status: z.enum(['paid', 'delivered', 'refunded']),
  createdAt: z.union([z.number(), z.string()]).nullable().optional(),
  mode: z.enum(['live', 'test']),
});
export type VatarPurchase = z.infer<typeof VatarPurchase>;

export interface Vatar {
  /** Test keys move no money (sandbox); live keys do. */
  mode: 'live' | 'test';
  /** Who a session token belongs to; null when Vatar says it is not valid (or has expired). */
  verifySession(session: string): Promise<VatarSession | null>;
  /** A purchase as Vatar has it; null when Vatar doesn't know it for this game. */
  purchase(id: string): Promise<VatarPurchase | null>;
  /** Tells Vatar the coins were given. Safe to repeat. */
  deliver(id: string): Promise<'delivered' | 'refunded'>;
  /** Whether a webhook body carries Vatar's signature (`sha256=<hex>`). */
  signedBy(rawBody: string, signature: string | undefined): boolean;
}

export function vatarSignature(rawBody: string, secret: string): string {
  return `sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`;
}

function signedBy(secret: string | undefined, rawBody: string, signature: string | undefined): boolean {
  if (!secret || !signature) return false;
  const expected = Buffer.from(vatarSignature(rawBody, secret));
  const given = Buffer.from(signature.trim());
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export class VatarError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export function httpVatar(
  config: { secret: string; webhookSecret?: string; apiUrl: string },
  fetchImpl: typeof fetch = fetch,
): Vatar {
  const call = async (method: 'GET' | 'POST', path: string, body?: unknown) => {
    const res = await fetchImpl(`${config.apiUrl}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${config.secret}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      // Their webhook wants an answer within 5 s; a hung call must not hold a player either.
      signal: AbortSignal.timeout(8000),
    });
    const text = await res.text();
    let json: unknown;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: res.status, json };
  };
  const fail = (what: string, status: number, json: unknown): never => {
    const code = (json as { error?: unknown } | null)?.error;
    throw new VatarError(`Vatar ${what}: ${status}${typeof code === 'string' ? ` ${code}` : ''}`, status);
  };
  return {
    mode: config.secret.startsWith('vtr_live_') ? 'live' : 'test',
    async verifySession(session) {
      const { status, json } = await call('POST', '/session/verify', { session });
      if (status === 401 || status === 400) return null;
      if (status !== 200) return fail('session check', status, json);
      return VatarSession.parse(json);
    },
    async purchase(id) {
      const { status, json } = await call('GET', `/purchases/${encodeURIComponent(id)}`);
      if (status === 404) return null;
      if (status !== 200) return fail('purchase look-up', status, json);
      return VatarPurchase.parse(json);
    },
    async deliver(id) {
      // An empty JSON body, as in Vatar's own example.
      const { status, json } = await call('POST', `/purchases/${encodeURIComponent(id)}/deliver`, {});
      if (status === 409 && (json as { error?: string } | null)?.error === 'refunded') return 'refunded';
      if (status < 200 || status >= 300) return fail('delivery', status, json);
      return 'delivered';
    },
    signedBy: (rawBody, signature) => signedBy(config.webhookSecret, rawBody, signature),
  };
}

/**
 * A stand-in for development and the browser tests (VATAR_SECRET=vtr_fake_…, refused in
 * production): a session token "fake:<playerId>:<name>" is that player, and a purchase id
 * "fake:<playerId>:<sku>:<anything>" is that pack, paid at its price.
 */
export function fakeVatar(prices: (sku: string) => number | null): Vatar {
  const delivered = new Set<string>();
  return {
    mode: 'test',
    async verifySession(session) {
      const [kind, playerId, ...name] = session.split(':');
      if (kind !== 'fake' || !playerId) return null;
      return { playerId, name: name.join(':') || null, mode: 'test' };
    },
    async purchase(id) {
      const [kind, playerId, sku] = id.split(':');
      const price = sku ? prices(sku) : null;
      if (kind !== 'fake' || !playerId || !sku || price === null) return null;
      return {
        id,
        productId: sku,
        playerId,
        amount: price,
        currency: 'NGN',
        status: delivered.has(id) ? 'delivered' : 'paid',
        mode: 'test',
      };
    },
    async deliver(id) {
      delivered.add(id);
      return 'delivered';
    },
    signedBy: () => false,
  };
}
