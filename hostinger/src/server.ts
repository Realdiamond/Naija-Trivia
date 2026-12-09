// Pottery by Tolu — Node.js server for Hostinger. Runs the same app as Cloudflare (src/index.tsx) with:
//   database → MariaDB (./d1.ts), photos → a folder on disk (./bucket.ts), email sockets → Node (./sockets.ts),
//   the 5-minute scheduled job → /__cron (called by an hPanel cron job) and, while the site is visited, by itself.
// Settings come from environment variables (hPanel → Node.js app → Environment variables). See docs/HOSTINGER.md.
import http from 'node:http';
import { getRequestListener } from '@hono/node-server';
import { timingSafeEqual, createHash } from 'node:crypto';
import worker from '../../src/index';
import type { Env } from '../../src/env';
import { DiskBucket } from './bucket';
import { checkServer, createD1, createPool, dbConfigFromEnv } from './db';
import { loadEnvFile } from './envfile';
import { checkFiles } from './integrity';
import { migrate } from './migrate';

const log = (o: Record<string, unknown>) => console.log(JSON.stringify({ t: new Date().toISOString(), ...o }));

loadEnvFile(process.env.PBT_ENV_FILE, log); // optional private settings file outside public_html (mode 600)
const E = process.env;

// ------------------------------------------------------------------ settings
const SITE = new URL(E.SITE_URL || 'http://localhost:8788');
const PORT = Number(E.PORT || 8788);
// Request size limits: photos up to 8 MB go to the upload address only; everything else is small.
const LIMITS: [RegExp, number][] = [
  [/^\/admin\/media\/upload(\?|$)/, 12 * 1024 * 1024],
  [/^\/admin\//, 4 * 1024 * 1024],
];
const BODY_LIMIT_DEFAULT = 1024 * 1024;
const bodyLimit = (path: string) => LIMITS.find(([re]) => re.test(path))?.[1] ?? BODY_LIMIT_DEFAULT;
const TRUST_PROXY_HOPS = Math.max(0, Math.min(5, Number(E.TRUST_PROXY_HOPS ?? 1)));
const DEV = E.PBT_DEV === '1' && E.ENVIRONMENT === 'development';
if (DEV && SITE.protocol === 'https:') throw new Error('PBT_DEV is for a developer computer only, never with an https SITE_URL');
const HOST = E.HOST || '127.0.0.1';
const CRON_SECRET = E.CRON_SECRET || '';
if (!DEV && CRON_SECRET.length < 32) log({ event: 'warning', message: 'CRON_SECRET is missing or shorter than 32 characters: /__cron is switched off' });

/** Only the settings the app knows about are passed to it (never the whole environment). */
const ENV_KEYS = ['SITE_URL', 'TIMEZONE', 'ENVIRONMENT', 'PUBLIC_URL', 'SQUARE_ENV', 'SQUARE_APP_ID', 'SQUARE_LOCATION_ID', 'SQUARE_ACCESS_TOKEN',
  'SQUARE_WEBHOOK_SIGNATURE_KEY', 'SMTP_USER', 'SMTP_PASSWORD', 'GOOGLE_SA_EMAIL', 'GOOGLE_SA_KEY', 'GCAL_ID', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET',
  'GOOGLE_TOKEN_KEY', 'TURNSTILE_SITE_KEY', 'TURNSTILE_SECRET', 'AUTO_EMAILS', ...(DEV ? ['GOOGLE_TEST_BASE', 'SMTP_TEST_SERVER', 'SQUARE_TEST_BASE'] : [])];

const pool = createPool(dbConfigFromEnv(E));
const DB = createD1(pool, log);
const MEDIA = new DiskBucket(E.MEDIA_DIR || (() => { throw new Error('Missing setting MEDIA_DIR (a folder outside public_html for photos)'); })());
const env: Env = { DB: DB as unknown as Env['DB'], MEDIA: MEDIA as unknown as Env['MEDIA'], SITE_URL: SITE.origin, TIMEZONE: 'America/Winnipeg' } as Env;
for (const k of ENV_KEYS) if (E[k] !== undefined && E[k] !== '') (env as Record<string, unknown>)[k] = E[k];
env.SITE_URL = SITE.origin;

// ------------------------------------------------------------------ background work (Cloudflare's waitUntil)
const pending = new Set<Promise<unknown>>();
const ctx = () => ({
  waitUntil(p: Promise<unknown>) {
    const q = Promise.resolve(p).catch((e) => log({ event: 'background_failed', error: String(e).slice(0, 300) })).finally(() => pending.delete(q));
    pending.add(q);
  },
  passThroughOnException() {},
  props: {},
});

// ------------------------------------------------------------------ the scheduled job
let cronRunning = false, lastCron = 0;
async function runScheduled(why: string) {
  if (cronRunning) return 'busy';
  cronRunning = true;
  const conn = await pool.getConnection();
  try {
    // one run at a time, even if several copies of the app are running
    const [r] = (await conn.query("SELECT GET_LOCK(CONCAT(DATABASE(), '.pbt_cron'), 0) AS l")) as unknown as [{ l: number }[]];
    if (Number(r[0]?.l) !== 1) return 'busy';
    try {
      lastCron = Date.now();
      const c = ctx();
      await worker.scheduled!({ cron: '*/5 * * * *', scheduledTime: Date.now(), noRetry() {} } as unknown as ScheduledController, env, c as unknown as ExecutionContext);
      await Promise.allSettled([...pending]);
      await checkFiles(env, log).catch((e) => log({ event: 'file_check_failed', error: String(e).slice(0, 300) }));
      log({ event: 'cron_done', why, ms: Date.now() - lastCron });
      return 'done';
    } finally { await conn.query("DO RELEASE_LOCK(CONCAT(DATABASE(), '.pbt_cron'))").catch(() => conn.destroy()); }
  } finally { try { conn.release(); } catch { /* destroyed */ } cronRunning = false; }
}
const sameSecret = (given: string) => {
  if (CRON_SECRET.length < 32 || !given) return false;
  const a = createHash('sha256').update(given).digest(), b = createHash('sha256').update(CRON_SECRET).digest();
  return timingSafeEqual(a, b);
};

// ------------------------------------------------------------------ requests
/** The visitor's address: the entry added by the trusted proxy in front (Hostinger), never one the visitor wrote. */
function clientIp(req: http.IncomingMessage): string {
  const chain = String(req.headers['x-forwarded-for'] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const all = [...chain, req.socket.remoteAddress ?? ''];
  const ip = all[Math.max(0, all.length - 1 - TRUST_PROXY_HOPS)] || 'unknown';
  return ip.replace(/^::ffff:/, '').slice(0, 64);
}

/** A body sent without a stated length (chunked) is counted as it arrives and cut off past the limit. */
function limitBody(req: Request): Request {
  if (!req.body || req.headers.get('content-length') !== null) return req; // a stated length is enforced before reading
  const limit = bodyLimit(new URL(req.url).pathname);
  let n = 0;
  const counted = req.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, ctrl) { n += chunk.byteLength; if (n > limit) ctrl.error(new Error('request body too large')); else ctrl.enqueue(chunk); },
  }));
  // (built from its parts: the server's own Request object cannot be copied directly)
  return new Request(req.url, { method: req.method, headers: req.headers, body: counted, duplex: 'half', signal: req.signal } as RequestInit);
}

const app = getRequestListener((req: Request) => worker.fetch!(limitBody(req) as Request<unknown, IncomingRequestCfProperties>, env, ctx() as unknown as ExecutionContext), {
  overrideGlobalObjects: false,
});

const server = http.createServer(async (req, res) => {
  try {
    const host = String(req.headers.host ?? '').toLowerCase();
    const path = req.url ?? '/';
    if (!path.startsWith('/')) { res.writeHead(400, { Connection: 'close' }).end(); return; }
    // health of the process itself (Hostinger's checks); no database
    if (path === '/__alive') { res.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok'); return; }
    // only the site's own address is served; other names (www., the temporary Hostinger name) are sent there
    if (host !== SITE.host && !DEV) {
      if (req.method === 'GET' || req.method === 'HEAD') { res.writeHead(301, { Location: SITE.origin + path }).end(); return; }
      res.writeHead(421).end(); return;
    }
    // the scheduled job: hPanel cron calls  curl -s -X POST -H "Authorization: Bearer <CRON_SECRET>" https://site/__cron
    if (path === '/__cron') {
      const auth = String(req.headers.authorization ?? '');
      if (req.method !== 'POST' || !sameSecret(auth.replace(/^Bearer\s+/i, ''))) { res.writeHead(404).end(); return; }
      if (Date.now() - lastCron < 60_000) { res.writeHead(200, { 'Content-Type': 'text/plain' }).end('recent'); return; }
      runScheduled('cron').catch((e) => log({ event: 'cron_failed', error: String(e).slice(0, 300) }));
      res.writeHead(202, { 'Content-Type': 'text/plain' }).end('started'); return;
    }
    // developer machines only: what `wrangler dev --test-scheduled` offers, for the browser tests
    if (DEV && path.startsWith('/__scheduled') && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '')) {
      const r = await runScheduled('test');
      res.writeHead(200, { 'Content-Type': 'text/plain' }).end(r); return;
    }
    // plain http (when the site is https) goes to https; Hostinger's proxy says which one the visitor used
    if (SITE.protocol === 'https:' && String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim() === 'http') {
      if (req.method === 'GET' || req.method === 'HEAD') { res.writeHead(301, { Location: SITE.origin + path }).end(); return; }
      res.writeHead(421, { Connection: 'close' }).end(); return;
    }
    const len = Number(req.headers['content-length'] ?? 0);
    if (!(len <= bodyLimit(path))) { res.on('finish', () => req.socket.destroy()); res.writeHead(413, { Connection: 'close' }).end('Too large'); return; }
    // Headers that only Cloudflare may set are removed, then set from what this server knows. The app reads the raw
    // header list (rawHeaders), so that is what is rewritten; the address the app sees is always the configured one.
    const ip = clientIp(req);
    const raw: string[] = [];
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      const name = req.rawHeaders[i].toLowerCase();
      if (name.startsWith('cf-') || name === 'x-real-ip' || name === 'host') continue;
      raw.push(req.rawHeaders[i], req.rawHeaders[i + 1]);
    }
    raw.push('Host', SITE.host, 'CF-Connecting-IP', ip);
    req.rawHeaders.splice(0, req.rawHeaders.length, ...raw);
    for (const h of Object.keys(req.headers)) if (h.startsWith('cf-') || h === 'x-real-ip') delete req.headers[h];
    req.headers['cf-connecting-ip'] = ip;
    req.headers.host = SITE.host;
    (req as http.IncomingMessage & { url: string }).url = SITE.origin + path;
    await app(req, res);
    // while people use the site, the scheduled job also runs by itself every 5 minutes
    if (Date.now() - lastCron > 5 * 60_000 && !cronRunning) runScheduled('visit').catch((e) => log({ event: 'cron_failed', error: String(e).slice(0, 300) }));
  } catch (e) {
    log({ event: 'request_failed', error: String(e).slice(0, 300) });
    if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain' }).end('Something went wrong');
    else res.end();
  }
});
server.requestTimeout = 60_000;
server.headersTimeout = 20_000;
server.keepAliveTimeout = 5_000;
server.maxHeadersCount = 100;
server.maxRequestsPerSocket = 200;
server.maxConnections = Number(E.MAX_CONNECTIONS || 200);

process.on('unhandledRejection', (e) => log({ event: 'unhandled_rejection', error: String(e).slice(0, 300) }));
process.on('SIGTERM', () => { server.close(); Promise.allSettled([...pending]).then(() => pool.end()).finally(() => process.exit(0)); });

(async () => {
  const version = await checkServer(pool);
  const applied = await migrate(pool, log);
  if (!['127.0.0.1', '::1', 'localhost'].includes(HOST)) log({ event: 'warning', message: `listening on ${HOST}: only Hostinger's proxy should reach this port; keep TRUST_PROXY_HOPS right` });
  server.listen(PORT, HOST, () => log({ event: 'listening', port: PORT, site: SITE.origin, mariadb: version, migrations: applied, dev: DEV }));
})().catch((e) => { log({ event: 'startup_failed', error: String(e) }); process.exit(1); });
