// A stand-in for Square (the Web Payments SDK in the browser + the Payments API) so the whole checkout, including
// declined cards and Apple Pay / Google Pay, can be tested on a developer machine. The site only uses it when
// SQUARE_TEST_BASE is set and ENVIRONMENT is 'development' (never on preview or production).
// Usage: node tests/e2e/fake-square.cjs [port]   (payments received at GET /__state, controls at POST /__set)
//   card number field: any text; text containing "declined" is declined, "junk" is refused as a bad token
//   (not a card decline), "pending" comes back as a payment Square hasn't decided yet. /__set {"declineAll":true} declines everything,
//   {"delayMs":800} slows every payment down (to test double taps).
const http = require('http');
const PORT = Number(process.argv[2] || 8796);
const S = { payments: [], refunds: [], declineAll: false, delayMs: 0, n: 0 };
const RUN = Date.now().toString(36); // payment ids stay unique across restarts (the site's database keeps old ones)
const seen = new Map(); // idempotency key → answer (Square answers a repeated key with the first result)
const body = (req) => new Promise((r) => { let d = ''; req.on('data', (c) => (d += c)); req.on('end', () => r(d)); });
const send = (res, code, obj, type = 'application/json') => { res.writeHead(code, { 'Content-Type': type, 'Access-Control-Allow-Origin': '*' }); res.end(typeof obj === 'string' ? obj : JSON.stringify(obj)); };

const SDK = `(() => {
  const val = () => (document.querySelector('[data-fake-card]') || {}).value || '';
  window.Square = { payments(app, loc) {
    if (!app || !loc) throw new Error('missing ids');
    return {
      async card() {
        return {
          async attach(sel) { const el = document.querySelector(sel); el.innerHTML = '<input data-fake-card aria-label="Card number" placeholder="Card number (test)" style="width:100%;font-size:16px;padding:12px;border:1px solid #ccc;border-radius:10px">'; },
          async tokenize(v) { window.__tokenize = v; const x = val().trim(); if (!x) return { status: 'Invalid', errors: [{ message: 'Card number is not valid.' }] }; return { status: 'OK', token: 'cnon:' + x.replace(/\\s+/g, '-'), details: { verificationToken: 'verf-test' } }; },
          async destroy() {},
        };
      },
      paymentRequest(o) { const r = { o, update(n) { Object.assign(r.o, n); window.__wallet = r.o.total; return true; } }; window.__wallet = o.total; window.__walletReq = o; return r; },
      async applePay(req) { if (window.__noApplePay) throw new Error('Apple Pay is not available'); return { async tokenize() { window.__walletTok = (window.__walletTok || 0) + 1; return { status: 'OK', token: 'cnon:apple-pay-ok' }; } }; },
      async googlePay(req) {
        if (window.__noGooglePay) throw new Error('Google Pay is not available');
        return {
          async attach(sel, opts) { window.__gpayOpts = opts; document.querySelector(sel).innerHTML = '<button type="button" data-fake-gpay style="width:100%;height:48px;border-radius:10px;background:#000;color:#fff;border:0">Google Pay (test)</button>'; },
          async tokenize() { window.__walletTok = (window.__walletTok || 0) + 1; return { status: 'OK', token: 'cnon:google-pay-ok' }; },
          async destroy() {},
        };
      },
    };
  } };
})();`;

http.createServer(async (req, res) => {
  const p = new URL(req.url, `http://localhost:${PORT}`).pathname;
  if (p === '/sdk.js') return send(res, 200, SDK, 'application/javascript');
  if (p === '/__state') return send(res, 200, S);
  if (p === '/__set') { Object.assign(S, JSON.parse((await body(req)) || '{}')); return send(res, 200, { ok: true }); }
  if (p === '/__reset') { S.payments = []; S.refunds = []; S.declineAll = false; S.delayMs = 0; seen.clear(); return send(res, 200, { ok: true }); }
  if (!/^Bearer \S+/.test(req.headers.authorization || '')) return send(res, 401, { errors: [{ code: 'UNAUTHORIZED', category: 'AUTHENTICATION_ERROR' }] });
  if (req.method === 'POST' && p === '/v2/payments') {
    const b = JSON.parse((await body(req)) || '{}');
    if (S.delayMs) await new Promise((r) => setTimeout(r, S.delayMs));
    if (seen.has(b.idempotency_key)) return send(res, ...seen.get(b.idempotency_key));
    const declined = S.declineAll || String(b.source_id).includes('declined');
    S.payments.push({ source: b.source_id, amount: b.amount_money?.amount, ref: b.reference_id, key: b.idempotency_key, declined, verification: !!b.verification_token });
    const src = String(b.source_id);
    const answer = declined
      ? [400, { errors: [{ code: 'CARD_DECLINED', category: 'PAYMENT_METHOD_ERROR', detail: 'Card declined.' }] }]
      : src.includes('junk') ? [400, { errors: [{ code: 'NOT_FOUND', category: 'INVALID_REQUEST_ERROR', detail: 'Card nonce not found.' }] }]
      : src.includes('pending') ? [200, { payment: { id: 'pay_test_' + RUN + '_' + ++S.n, status: 'PENDING', amount_money: b.amount_money, reference_id: b.reference_id } }]
      : [200, { payment: { id: 'pay_test_' + RUN + '_' + ++S.n, status: 'COMPLETED', amount_money: b.amount_money, reference_id: b.reference_id } }];
    seen.set(b.idempotency_key, answer);
    return send(res, ...answer);
  }
  if (req.method === 'POST' && p === '/v2/refunds') {
    const b = JSON.parse((await body(req)) || '{}');
    S.refunds.push({ payment: b.payment_id, amount: b.amount_money?.amount });
    return send(res, 200, { refund: { id: 'ref_test_' + RUN + '_' + ++S.n, status: 'COMPLETED' } });
  }
  if (req.method === 'GET' && p.startsWith('/v2/locations/')) return send(res, 200, { location: { name: 'Test studio', status: 'ACTIVE', currency: 'CAD' } });
  send(res, 404, { errors: [{ code: 'NOT_FOUND' }] });
}).listen(PORT, '127.0.0.1', () => console.log('fake Square on ' + PORT));
