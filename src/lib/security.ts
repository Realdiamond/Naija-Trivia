// Security headers and request logging applied to every response.
import type { MiddlewareHandler } from 'hono';
import type { Env } from '../env';
import { noteProblem, safePath } from './watch';
import { squareTestBase } from '../booking/square';

// Square's Web Payments SDK is the only third-party script; it loads its own card iframe.
// Cloudflare Turnstile (the "are you human" check) is allowed only for its own script and frame.
const SQUARE_LIVE = 'https://web.squarecdn.com https://*.squarecdn.com https://*.squareup.com';
const SQUARE_TEST = 'https://sandbox.web.squarecdn.com https://*.squareupsandbox.com';
const TURNSTILE = 'https://challenges.cloudflare.com';
// Google Pay (shown by Square's script): Google's own pay.js, its button images and its payment sheet.
const GPAY = 'https://pay.google.com';
const GPAY_IMG = 'https://www.gstatic.com';
const SQUARE_FONTS = 'https://d1g145x70srn7h.cloudfront.net';

// Google Analytics is only allowed by the security policy while a measurement ID is set (Settings → Google).
// The flag is refreshed every time a page reads the site settings.
const GA_SCRIPT = 'https://www.googletagmanager.com';
const GA_DATA = 'https://www.google-analytics.com https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com';
let analytics = false;
export const allowAnalytics = (on: boolean) => { analytics = on; };

const cspCache = new Map<string, string>();
export function csp(env: Env): string {
  const live = env.SQUARE_ENV === 'production';
  const fake = squareTestBase(env) ?? '';
  const key = `${live}:${analytics}:${fake}`;
  const hit = cspCache.get(key);
  if (hit) return hit;
  const GS = analytics ? ` ${GA_SCRIPT}` : '', GD = analytics ? ` ${GA_DATA}` : '';
  const SQ = live ? SQUARE_LIVE : `${SQUARE_LIVE} ${SQUARE_TEST}`
  const SQx = fake ? `${SQ} ${fake}` : SQ; // the test stand-in (developer machines only)
  const out = [
    "default-src 'self'",
    `script-src 'self' ${SQx} ${GPAY} ${TURNSTILE}${GS}`,
    `style-src 'self' 'unsafe-inline' ${SQ}`, // Square injects inline styles for the card field
    `img-src 'self' data: ${SQ} ${GPAY} ${GPAY_IMG}${GD}`,
    `font-src 'self' ${SQ} ${SQUARE_FONTS}`,
    `connect-src 'self' ${SQx} https://pci-connect.squareup.com${live ? '' : ' https://pci-connect.squareupsandbox.com'} https://*.sentry.io ${GPAY} https://google.com${GD}`,
    `frame-src 'self' ${SQ} ${GPAY} ${TURNSTILE} https://geoissuer.cardinalcommerce.com https://centinelapi.cardinalcommerce.com${live ? '' : ' https://centinelapistag.cardinalcommerce.com'}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    'upgrade-insecure-requests',
  ].join('; ');
  cspCache.set(key, out);
  return out;
}

/** Paths that work like passwords (order links) are never written to the logs. */
const logPath = safePath;

export const securityHeaders: MiddlewareHandler<{ Bindings: Env }> = async (c, next) => {
  const started = Date.now();
  const rid = c.req.header('cf-ray') ?? crypto.randomUUID();
  await next();
  const h = c.res.headers;
  // An admin's draft preview is shown inside the visual editor (same site only); everything else can't be framed.
  const framed = !!c.env.VE;
  h.set('Content-Security-Policy', framed ? csp(c.env).replace("frame-ancestors 'none'", "frame-ancestors 'self'") : csp(c.env));
  h.set('Strict-Transport-Security', 'max-age=31536000');
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('X-Frame-Options', framed ? 'SAMEORIGIN' : 'DENY');
  h.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  // payment: Apple Pay runs in the page itself; Google Pay's sheet runs in a frame from pay.google.com
  h.set('Permissions-Policy', `camera=(), microphone=(), geolocation=(), payment=(self "${GPAY}")`);
  const path0 = new URL(c.req.url).pathname;
  // Google Pay opens its sheet in a popup that must be able to answer the page that opened it
  h.set('Cross-Origin-Opener-Policy', /^\/(book|order)\//.test(path0) ? 'same-origin-allow-popups' : 'same-origin');
  h.set('X-Request-Id', rid);
  const path = new URL(c.req.url).pathname;
  if (!path.startsWith('/media/') && !path.startsWith('/fonts/')) {
    // One structured line per request (no query strings, bodies or personal data).
    const ms = Date.now() - started;
    console.log(JSON.stringify({ rid, method: c.req.method, path: logPath(path), status: c.res.status, ms }));
    // slow pages are counted for the dashboard (sign 3: know what "normal" looks like)
    if (ms > 4000) {
      const p = noteProblem(c.env, 'slow', logPath(path), `${c.req.method} took ${(ms / 1000).toFixed(1)} s`);
      try { c.executionCtx.waitUntil(p); } catch { await p; }
    }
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

/** Takes back one count from rateLimited() (e.g. the code turned out to be right, so it was not a wrong guess). */
export async function releaseLimit(env: Env, key: string, windowSeconds: number) {
  const window = Math.floor(Date.now() / 1000 / windowSeconds) * Math.max(1, Math.round(windowSeconds / 60));
  await env.DB.prepare('UPDATE rate_limits SET count = count - 1 WHERE key = ? AND window = ? AND count > 0').bind(key, window).run();
}

export const clientIp = (req: Request) => req.headers.get('cf-connecting-ip') ?? 'local';


/** Read-only check: is this key already over its limit in the current window? (Does not count as a hit.) */
export async function overLimit(env: Env, key: string, limit: number, windowSeconds: number): Promise<boolean> {
  const window = Math.floor(Date.now() / 1000 / windowSeconds) * Math.max(1, Math.round(windowSeconds / 60));
  const row = await env.DB.prepare('SELECT count FROM rate_limits WHERE key = ? AND window = ?').bind(key, window).first<{ count: number }>();
  return (row?.count ?? 0) >= limit;
}

/**
 * True only when a form was posted from this website itself. Browsers always send Origin on POST;
 * if it is missing we accept Sec-Fetch-Site: same-origin and nothing else.
 */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get('Origin');
  if (!origin) return req.headers.get('Sec-Fetch-Site') === 'same-origin';
  try { return new URL(origin).host === new URL(req.url).host; } catch { return false; }
}

/** Cloudflare Turnstile ("are you human"). Switched on by setting TURNSTILE_SITE_KEY and TURNSTILE_SECRET. */
export const turnstileOn = (env: Env) => !!(env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET);
export async function turnstileOk(env: Env, token: unknown, ip: string): Promise<boolean> {
  if (!turnstileOn(env)) return true;
  if (typeof token !== 'string' || !token || token.length > 2048) return false;
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ secret: env.TURNSTILE_SECRET, response: token, remoteip: ip }), signal: AbortSignal.timeout(8000),
    });
    const json: any = await res.json();
    return json.success === true;
  } catch {
    return false; // fail closed: a visitor can simply try again
  }
}
