// Security headers and request logging applied to every response.
import type { MiddlewareHandler } from 'hono';
import type { Env } from '../env';

// Square's Web Payments SDK is the only third-party script; it loads its own card iframe.
const SQUARE = 'https://sandbox.web.squarecdn.com https://web.squarecdn.com https://*.squarecdn.com https://*.squareup.com https://*.squareupsandbox.com https://*.sentry.io https://o160250.ingest.sentry.io';

export const CSP = [
  "default-src 'self'",
  `script-src 'self' ${SQUARE}`,
  `style-src 'self' 'unsafe-inline' ${SQUARE}`, // Square injects inline styles for the card field
  `img-src 'self' data: ${SQUARE}`,
  `font-src 'self' ${SQUARE}`,
  `connect-src 'self' ${SQUARE} https://pci-connect.squareup.com https://pci-connect.squareupsandbox.com`,
  `frame-src 'self' ${SQUARE} https://geoissuer.cardinalcommerce.com https://centinelapi.cardinalcommerce.com https://centinelapistag.cardinalcommerce.com`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  'upgrade-insecure-requests',
].join('; ');

export const securityHeaders: MiddlewareHandler<{ Bindings: Env }> = async (c, next) => {
  const started = Date.now();
  const rid = c.req.header('cf-ray') ?? crypto.randomUUID();
  await next();
  const h = c.res.headers;
  h.set('Content-Security-Policy', CSP);
  h.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('X-Frame-Options', 'DENY');
  h.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  h.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(self)');
  h.set('Cross-Origin-Opener-Policy', 'same-origin');
  h.set('X-Request-Id', rid);
  const path = new URL(c.req.url).pathname;
  if (!path.startsWith('/media/') && !path.startsWith('/fonts/')) {
    // One structured line per request (no query strings, bodies or personal data).
    console.log(JSON.stringify({ rid, method: c.req.method, path, status: c.res.status, ms: Date.now() - started }));
  }
};

/** Fixed-window rate limit stored in D1. Returns true when the caller is over the limit. */
export async function rateLimited(env: Env, key: string, limit: number, windowSeconds: number): Promise<boolean> {
  // window = start of the fixed window, in minutes since epoch (lets the cleanup job delete old rows)
  const window = Math.floor(Date.now() / 1000 / windowSeconds) * Math.max(1, Math.round(windowSeconds / 60));
  const row = await env.DB.prepare(
    `INSERT INTO rate_limits (key, window, count) VALUES (?, ?, 1)
     ON CONFLICT(key, window) DO UPDATE SET count = count + 1 RETURNING count`,
  ).bind(key, window).first<{ count: number }>();
  return (row?.count ?? 0) > limit;
}

export const clientIp = (req: Request) => req.headers.get('cf-connecting-ip') ?? 'local';
