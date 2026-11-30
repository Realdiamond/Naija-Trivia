// A stand-in for Google (sign-in, tokens, Calendar API) so the "Connect Google Calendar" flow can be tested end to end
// on a developer machine. The site only talks to it when GOOGLE_TEST_BASE is set and it is not preview/production.
// Usage: node tests/e2e/fake-google.cjs [port]   (state at GET /__state, controls at POST /__set)
const http = require('http');
const PORT = Number(process.argv[2] || 8799);
const S = { email: 'studio.test@gmail.com', deny: false, broken: false, revoked: [], calendars: { primary: [], 'studio-bookings@group.calendar.google.com': [] }, personal: [], n: 0, log: [] };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const body = (req) => new Promise((r) => { let d = ''; req.on('data', (c) => (d += c)); req.on('end', () => r(d)); });
const send = (res, code, obj, headers = {}) => { res.writeHead(code, { 'Content-Type': 'application/json', ...headers }); res.end(obj === null ? '' : JSON.stringify(obj)); };

http.createServer(async (req, res) => {
  const u = new URL(req.url, `http://localhost:${PORT}`), p = u.pathname;
  S.log.push(`${req.method} ${p}`);
  if (p === '/__state') return send(res, 200, S);
  if (p === '/__set') { Object.assign(S, JSON.parse((await body(req)) || '{}')); return send(res, 200, { ok: true }); }
  if (p === '/auth') { // the consent screen: approves (or cancels) straight away
    const to = new URL(u.searchParams.get('redirect_uri'));
    to.searchParams.set('state', u.searchParams.get('state'));
    if (S.deny) to.searchParams.set('error', 'access_denied'); else to.searchParams.set('code', 'code-' + ++S.n);
    S.lastAuth = Object.fromEntries(u.searchParams);
    res.writeHead(302, { Location: to.toString() }); return res.end();
  }
  if (p === '/token') {
    const f = new URLSearchParams(await body(req));
    if (f.get('client_secret') !== 'test-secret') return send(res, 401, { error: 'invalid_client' });
    if (f.get('grant_type') === 'authorization_code') {
      const rt = 'refresh-' + ++S.n;
      return send(res, 200, { access_token: 'access-' + S.n, refresh_token: rt, expires_in: 3600, scope: S.lastAuth?.scope ?? '', id_token: `${b64({ alg: 'none' })}.${b64({ email: S.email, email_verified: true })}.x` });
    }
    if (S.broken || S.revoked.includes(f.get('refresh_token'))) return send(res, 400, { error: 'invalid_grant' });
    return send(res, 200, { access_token: 'access-' + ++S.n, expires_in: 3600 });
  }
  if (p === '/revoke') { S.revoked.push(new URLSearchParams(await body(req)).get('token')); return send(res, 200, {}); }
  if (S.broken || !/^Bearer access-/.test(req.headers.authorization || '')) return send(res, 401, { error: { message: 'no token' } });
  if (p === '/calendar/v3/users/me/calendarList') return send(res, 200, { items: [{ id: S.email, summary: S.email, primary: true }, { id: 'studio-bookings@group.calendar.google.com', summary: 'Studio bookings' }] });
  const m = p.match(/^\/calendar\/v3\/calendars\/([^/]+)\/events(?:\/([^/]+))?$/);
  if (m) {
    const calId = decodeURIComponent(m[1]) === S.email ? 'primary' : decodeURIComponent(m[1]);
    const list = (S.calendars[calId] ??= []), id = m[2] && decodeURIComponent(m[2]);
    if (req.method === 'GET') {
      const key = u.searchParams.get('privateExtendedProperty');
      if (key) return send(res, 200, { items: list.filter((e) => `pbt=${e.extendedProperties?.private?.pbt}` === key).map((e) => ({ id: e.id })) });
      return send(res, 200, { items: [...list, ...S.personal] }); // busy lookup: our events plus the person's own
    }
    if (req.method === 'POST') { const e = { ...JSON.parse(await body(req)), id: 'ev' + ++S.n }; list.push(e); return send(res, 200, e); }
    const i = list.findIndex((e) => e.id === id);
    if (i < 0) return send(res, 404, { error: { message: 'not found' } });
    if (req.method === 'PUT') { list[i] = { ...JSON.parse(await body(req)), id }; return send(res, 200, list[i]); }
    if (req.method === 'DELETE') { list.splice(i, 1); return send(res, 204, null); }
  }
  send(res, 404, { error: { message: 'unknown ' + p } });
}).listen(PORT, () => console.log('fake google on', PORT));
