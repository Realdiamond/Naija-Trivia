// Attack tests for the Hostinger Node server (hostinger/src/server.ts) in its production settings: starts its own copy
// on port 8790 (PBT_DEV off), against the MariaDB test database, and tries what an attacker would.
// Needs: `node hostinger/build.mjs` done, MariaDB test database (pbt_e2e). Usage: node tests/e2e/hostinger-server.cjs
const { spawn } = require('node:child_process');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');
const crypto = require('node:crypto');
const { sql } = require('./db.cjs');

// the site address is https, as on Hostinger; the test talks plain http to the port, like Hostinger's proxy does
const PORT = 8790, SITE = `https://localhost:${PORT}`;
const SECRET = crypto.randomBytes(24).toString('hex'); // 48 characters, made fresh for this run
let failures = 0;
const ok = (c, m, extra = '') => { console.log(`${c ? 'PASS' : 'FAIL'} | ${m}${extra ? ' | ' + extra : ''}`); if (!c) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A raw request, so Host and other headers are exactly what an attacker would send. */
const req = (method, p, headers = {}, body) => new Promise((resolve, reject) => {
  const r = http.request({ host: '127.0.0.1', port: PORT, method, path: p, agent: false, headers: { host: `localhost:${PORT}`, ...headers } }, (res) => {
    const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }));
  });
  r.on('error', reject);
  if (body) r.write(body);
  r.end();
});
/** Bytes straight onto the socket (for request lines no HTTP library would send). */
const rawSocket = (text) => new Promise((resolve) => {
  const s = net.connect(PORT, '127.0.0.1', () => s.write(text));
  let out = ''; s.on('data', (d) => { out += d; }); s.on('close', () => resolve(out)); s.on('error', () => resolve(out));
  setTimeout(() => s.destroy(), 3000);
});

(async () => {
  const server = spawn(process.execPath, [path.join(__dirname, '../../hostinger/dist/server.mjs')], {
    env: {
      PATH: process.env.PATH, PORT: String(PORT), SITE_URL: SITE, CRON_SECRET: SECRET, TRUST_PROXY_HOPS: '1',
      DB_HOST: '127.0.0.1', DB_USER: 'pbt', DB_PASSWORD: 'local-test-only', DB_NAME: process.env.DB_NAME || 'pbt_e2e',
      MEDIA_DIR: process.env.MEDIA_DIR || path.join(require('node:os').tmpdir(), 'pbt-media-attack'),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = ''; server.stdout.on('data', (d) => { log += d; }); server.stderr.on('data', (d) => { log += d; });
  try {
    for (let i = 0; i < 50 && !log.includes('"listening"'); i++) await sleep(200);
    ok(log.includes('"listening"') && log.includes('"dev":false'), 'the server starts in production settings');
    ok(!log.includes(SECRET) && !log.includes('local-test-only'), 'no secret or password is written to the log');

    // ---- addresses: only the site's own address is served
    const evil = await req('GET', '/classes?x=1', { host: 'evil.example' });
    ok(evil.status === 301 && evil.headers.location === `${SITE}/classes?x=1`, 'another host name is sent to the real address (never to the name the visitor gave)', `${evil.status} ${evil.headers.location}`);
    const evilPost = await req('POST', '/admin/login', { host: 'evil.example', 'content-type': 'application/x-www-form-urlencoded' }, 'email=a&password=b');
    ok(evilPost.status === 421, 'a form sent to another host name is refused, not processed', String(evilPost.status));
    const abs = await rawSocket('GET http://evil.example/admin HTTP/1.1\r\nHost: evil.example\r\nConnection: close\r\n\r\n');
    ok(/^HTTP\/1\.1 (400|301)/.test(abs) && !/evil\.example/.test(abs.split('\r\n\r\n')[0].replace(/^HTTP[^\r]*/, '')), 'a request with a full outside address in it is refused', abs.split('\r\n')[0]);
    // ---- the scheduled job endpoint
    ok((await req('GET', '/__cron')).status === 404, 'the job address answers "not found" to a plain visit');
    ok((await req('POST', '/__cron')).status === 404, 'the job cannot be started without the secret');
    ok((await req('POST', '/__cron', { authorization: `Bearer ${SECRET.slice(0, -1)}x` })).status === 404, 'a nearly-right secret is refused');
    ok((await req('POST', '/__cron', { authorization: `Bearer ${SECRET}`, host: 'evil.example' })).status === 421, 'the right secret on another host name is refused');
    const run = await req('POST', '/__cron', { authorization: `Bearer ${SECRET}` });
    ok(run.status === 202, 'the job starts with the right secret', String(run.status));
    const again = await req('POST', '/__cron', { authorization: `Bearer ${SECRET}` });
    ok(again.status === 200 && again.body === 'recent', 'calling it again at once does not run it twice');
    ok((await req('GET', '/__scheduled?cron=*/5+*+*+*+*')).status === 404, 'the developer-only job address does not exist on the real site');
    for (let i = 0; i < 50 && !log.includes('"cron_done"'); i++) await sleep(200);
    ok(log.includes('"cron_done"'), 'the job ran to the end');

    const page = await req('GET', '/');
    ok(page.status === 200 && !page.body.includes('evil.example'), 'the home page works on the real address');
    ok(!page.headers['x-powered-by'] && !page.headers.server, 'responses do not say what software runs the site');
    ok(/frame-ancestors 'none'/.test(page.headers['content-security-policy'] ?? '') && page.headers['x-content-type-options'] === 'nosniff', 'security headers are present (same as Cloudflare)');

    // ---- the visitor's address cannot be faked (login limits and the activity log depend on it)
    const before = sql("SELECT COALESCE(MAX(id), 0) AS m FROM login_attempts")[0].m;
    const login = await req('POST', '/admin/login', {
      'content-type': 'application/x-www-form-urlencoded', origin: SITE,
      'cf-connecting-ip': '6.6.6.6', 'x-real-ip': '5.5.5.5', 'x-forwarded-for': '7.7.7.7, 8.8.8.8',
    }, 'email=nobody-here%40example.com&password=wrong-password-1');
    const ips = sql(`SELECT ip FROM login_attempts WHERE id > ${Number(before)}`).map((r) => r.ip);
    ok(ips.length > 0 && ips.every((ip) => ip === '8.8.8.8'), 'the address recorded is the one added by the trusted proxy, not one the visitor wrote', `${login.status} ${ips.join(',')}`);

    // ---- size limits
    const big = await req('POST', '/contact', { 'content-type': 'application/x-www-form-urlencoded', 'content-length': String(25 * 1024 * 1024) });
    ok(big.status === 413, 'a request claiming to be larger than 20 MB is refused before it is read', String(big.status));
    // a body sent in pieces without a stated length is counted as it arrives
    const huge = await new Promise((resolve) => {
      const r = http.request({ host: '127.0.0.1', port: PORT, method: 'POST', path: '/contact', agent: false, headers: { host: `localhost:${PORT}`, origin: SITE, 'content-type': 'application/x-www-form-urlencoded' } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
      r.on('error', () => resolve('closed'));
      const piece = Buffer.alloc(1024 * 1024, 97);
      let sent = 0;
      const more = () => { while (sent < 22) { sent++; if (!r.write(piece)) { r.once('drain', more); return; } } r.end(); };
      more();
    });
    ok(huge === 'closed' || (typeof huge === 'number' && huge >= 400), 'a 22 MB body sent in pieces is cut off', String(huge));
    ok((await req('GET', '/__alive')).status === 200, 'the server is still fine afterwards');

    // ---- photos: nothing outside the photo folder
    for (const p of ['/media/..%2f..%2fetc%2fpasswd', '/media/%2e%2e/%2e%2e/etc/passwd', '/media/2026/..%2f..%2f..%2fhostinger%2fdist%2fserver.mjs', '/media/.%2e/x', '/media/%00', '/media/a%5c..%5c..%5cetc%5cpasswd']) {
      const r = await req('GET', p);
      ok(r.status === 404 && !/root:|createRequire/.test(r.body), `photo address ${p} cannot reach other files`, String(r.status));
    }
    const raw = await rawSocket('GET /media/../../etc/passwd HTTP/1.1\r\nHost: localhost:' + PORT + '\r\nConnection: close\r\n\r\n');
    ok(!/root:x:/.test(raw), 'an un-normalised "../" path cannot read system files', raw.split('\r\n')[0]);

    // ---- errors do not leak details
    const err = await req('GET', '/book/service/%E0%A4%A');
    ok(!/\bat [\w.<>]+ \(.*:\d+:\d+\)|node_modules|\.tsx?:\d|SQLITE|MariaDB|D1_ERROR/i.test(err.body), 'error pages show no code, file names or database details', String(err.status));

    // ---- the health address for Hostinger needs nothing
    // plain http from the visitor (the proxy says so) goes to https
    const plain = await req('GET', '/classes', { 'x-forwarded-proto': 'http' });
    ok(plain.status === 301 && plain.headers.location === `${SITE}/classes`, 'a visit over plain http is sent to https', `${plain.status} ${plain.headers.location}`);
    ok((await req('POST', '/contact', { 'x-forwarded-proto': 'http', 'content-type': 'application/x-www-form-urlencoded' }, 'a=1')).status === 421, 'a form sent over plain http is refused');
    // smaller limits away from the photo upload
    const mid = await req('POST', '/contact', { 'content-type': 'application/x-www-form-urlencoded', 'content-length': String(2 * 1024 * 1024) });
    ok(mid.status === 413, 'public forms are limited to 1 MB', String(mid.status));

    const alive = await req('GET', '/__alive', { host: 'anything' });
    ok(alive.status === 200 && alive.body === 'ok', 'the process health check answers');
  } finally {
    server.kill('SIGTERM');
    await sleep(500);
  }
  console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
