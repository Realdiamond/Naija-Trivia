// End-to-end: printed gift cards on the new site. Settings → buy "printed, collect at the studio" → pay → make & print
// cards → give one to the buyer → activation safety net → QR code → cancel → edit the card's words in the visual editor.
// Run against the local test server (npm run dev, .dev.vars with test keys):  node tests/e2e/printed-gift-cards.cjs  (SHOTS=dir for screenshots)
const { chromium, devices } = require('playwright');
const { createHmac } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const B = process.env.BASE || 'http://localhost:8787';
const KEY = process.env.WEBHOOK_KEY || 'local-test-signing-key';
const EMAIL = process.env.ADMIN_EMAIL || 'owner@example.com', PASS = process.env.ADMIN_PASSWORD || 'clay-and-glaze-2027';
const SHOTS = process.env.SHOTS;
const ok = (c, m, n = '') => { console.log(`${c ? 'PASS' : 'FAIL'} | ${m}${n ? ' | ' + n : ''}`); if (!c) process.exitCode = 1; };
const sql = (q) => JSON.parse(execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--json', '--command', q], { stdio: ['ignore', 'pipe', 'ignore'] }).toString())[0].results;
const shot = async (p, name, full = false) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: full }); };
const T = String(Date.now() % 1000000);
const pay = async (id, cents) => {
  const body = JSON.stringify({ event_id: `pgc-${T}-${id}`, type: 'payment.updated', data: { object: { payment: { id: `pgcpay-${T}-${id}`, status: 'COMPLETED', reference_id: id, amount_money: { amount: cents, currency: 'CAD' } } } } });
  const sig = createHmac('sha256', KEY).update(B + '/api/square/webhook' + body).digest('base64');
  return (await fetch(B + '/api/square/webhook', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-square-hmacsha256-signature': sig }, body })).status;
};

(async () => {
  const b = await chromium.launch();
  const errs = [];
  const watch = (p) => { p.on('pageerror', (e) => errs.push(String(e))); p.on('response', (r) => { if (r.status() >= 500) errs.push(r.status() + ' ' + r.url()); }); };

  // ---------------------------------------------------------------- admin: settings
  const a = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage(); watch(a);
  await a.goto(B + '/admin/login'); await a.fill('input[name=email]', EMAIL); await a.fill('input[name=password]', PASS);
  await Promise.all([a.waitForNavigation(), a.click('form.wpa-login-form button')]);
  const saved = sql("SELECT value FROM settings WHERE key = 'gift_cards'")[0].value;
  await a.goto(B + '/admin/settings?tab=gift_cards');
  ok(await a.inputValue('[name=printed_amounts]') !== '', 'Settings → Gift cards shows the printed amounts', await a.inputValue('[name=printed_amounts]'));
  await a.fill('[name=printed_amounts]', '50, 100, abc');
  await a.click('button.wpa-btn-primary');
  ok(/whole dollar amounts/.test(await a.content()), 'a wrong amount is refused with a clear message');
  await a.fill('[name=amounts]', '50, 75, 100, 150, 200'); await a.fill('[name=printed_amounts]', '$200, 50, 100');
  await a.check('[name=printed_enabled]'); await a.check('[name=require_activation]');
  await Promise.all([a.waitForNavigation(), a.click('button.wpa-btn-primary')]);
  const g = JSON.parse(sql("SELECT value FROM settings WHERE key = 'gift_cards'")[0].value);
  ok(JSON.stringify(g.printed_amounts) === '[50,100,200]' && g.require_activation === true && g.printed_enabled === true, 'printed amounts and the activation switch are saved', JSON.stringify(g));
  await shot(a, 'pgc-1-settings', true);

  // ---------------------------------------------------------------- buyer: printed card, collect at the studio
  const p = await (await b.newContext({ ...devices['iPhone 13'], extraHTTPHeaders: { 'cf-connecting-ip': '10.78.1.' + (Number(T) % 250) } })).newPage(); watch(p);
  await p.goto(B + '/gift-cards');
  ok(/printed card to collect at the studio/.test(await p.locator('.bk-sum').innerText()), 'the gift card page mentions printed cards');
  await p.goto(B + '/book/gift-card?amount=75');
  ok(await p.locator('[name=delivery]').count() === 0, '$75 (not a printed amount): no printed choice');
  await p.goto(B + '/book/gift-card?amount=100');
  ok(await p.locator('[name=delivery]').count() === 2, '$100: e-gift card or printed card');
  await p.locator('label:has(input[name=delivery][value=pickup])').click();
  ok(!(await p.locator('[name=recipientName]').isVisible()) && await p.locator('.co-pickup-note').isVisible(), 'choosing printed hides the recipient boxes and shows where to collect');
  await shot(p, 'pgc-2-checkout', true);
  await p.fill('[name=name]', 'Pickup Buyer'); await p.fill('[name=email]', `pickup-${T}@example.com`); await p.check('[name=agree]');
  await Promise.all([p.waitForURL(/\/order\//), p.click('form.co-form button.bk-cta')]);
  const oid = p.url().split('/').pop();
  const ord = sql(`SELECT id, subtotal_cents, description, json_extract(item, '$.delivery') d FROM orders WHERE public_id = '${oid}'`)[0];
  ok(ord.d === 'pickup' && ord.subtotal_cents === 10000 && /Printed gift card/.test(ord.description), 'order saved as a printed card to collect', ord.description);
  ok(await pay(oid, 10000) === 200, 'payment accepted');
  await p.reload();
  const done = await p.locator('.co-done').innerText();
  ok(/ready to collect/i.test(done) && !/PBT-GIFT-/.test(done), 'confirmation says ready to collect — no code shown');
  ok(sql(`SELECT COUNT(*) n FROM gift_cards WHERE order_id = ${ord.id}`)[0].n === 0, 'no e-gift code was made for the printed order');
  ok(sql(`SELECT COUNT(*) n FROM outbox WHERE dedupe_key = 'order-confirmed:${ord.id}'`)[0].n === 1, '“ready to collect” email queued');
  await shot(p, 'pgc-3-paid', true);
  // a printed card for an amount that isn't offered is refused even if the form is changed by hand
  const tamper = await p.evaluate(async () => {
    const f = new FormData(); Object.entries({ amount: '75', delivery: 'pickup', name: 'X', email: 'x@example.com', agree: 'on' }).forEach(([k, v]) => f.append(k, v));
    const r = await fetch('/book/gift-card?amount=75', { method: 'POST', body: f, redirect: 'manual' }); return [r.status, await r.text()];
  });
  ok(tamper[0] === 400 && /isn’t available for this amount/.test(tamper[1]), 'printed card for $75 is refused', String(tamper[0]));

  // ---------------------------------------------------------------- admin: make, print, give
  await a.goto(B + '/admin/printed-cards');
  ok(/Pickup Buyer/.test(await a.locator('.wpa-box').filter({ hasText: 'To collect' }).innerText()), 'the buyer is listed under “To collect”');
  await a.selectOption('select[name=amount]', '100'); await a.fill('input[name=qty]', '5');
  await Promise.all([a.waitForNavigation(), a.click('form[action$="/make"] button')]);
  const made = new URL(a.url()).searchParams.get('made').split(',').map(Number);
  const cards = sql(`SELECT id, code, initial_cents, needs_activation, status FROM gift_cards WHERE id IN (${made.join(',')})`);
  ok(cards.length === 5 && cards.every((c) => c.initial_cents === 10000 && c.needs_activation === 1 && /^PBT-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(c.code)), '5 × $100 cards made, waiting for activation (switch is on)', cards.map((c) => c.code).join(' '));
  await shot(a, 'pgc-4-admin', true);
  const pr = await a.context().newPage();
  await pr.goto(`${B}/admin/printed-cards/print?ids=${made.join(',')}`);
  ok(await pr.locator('.sheet').count() === 2 && await pr.locator('.gcp-card').count() === 5 && await pr.locator('.gcp-qr svg').count() === 5, 'print sheet: 5 cards on 2 A4 sheets, each with a QR code');
  const box = await pr.locator('.gcp-card').first().boundingBox();
  ok(Math.abs(box.width - 396.85) < 2 && Math.abs(box.height - 559.37) < 2, 'each card is exactly A6 (105 × 148 mm)', `${box.width.toFixed(1)} × ${box.height.toFixed(1)} px`);
  if (SHOTS) await pr.pdf({ path: `${SHOTS}/pgc-print.pdf`, format: 'A4', printBackground: true, margin: { top: 0, bottom: 0, left: 0, right: 0 } });
  await shot(pr, 'pgc-5-print');
  await pr.close();
  // give the first card to the buyer
  await a.goto(B + '/admin/printed-cards');
  const row = a.locator('tr', { hasText: `pickup-${T}@example.com` });
  await row.locator('select[name=card]').selectOption(String(cards[0].id));
  a.once('dialog', (d) => d.accept());
  await Promise.all([a.waitForNavigation(), row.locator('button').click()]);
  const given = sql(`SELECT g.order_id, g.needs_activation, g.handed_to, o.collected_at, o.collected_card_id FROM gift_cards g JOIN orders o ON o.id = ${ord.id} WHERE g.id = ${cards[0].id}`)[0];
  ok(given.order_id === ord.id && given.needs_activation === 0 && given.collected_card_id === cards[0].id && !!given.collected_at, 'giving the card closes the order and activates the card');
  await p.reload();
  ok(/collected — enjoy/i.test(await p.locator('.co-done').innerText()), 'the buyer’s order page shows it was collected');

  // ---------------------------------------------------------------- safety net: an unactivated card does not work
  const c2 = cards[1];
  const useCode = async (code) => {
    await p.goto(B + '/classes/wheel-throwing');
    await p.locator('[data-booking] a.bk-pill').first().click();
    await Promise.all([p.waitForURL(/\/book\/cohort\//), p.locator('[data-booking] a.bk-cta[data-f="cta"]').click()]);
    await p.fill('[name=name]', 'Card User'); await p.fill('[name=email]', `carduser-${T}@example.com`); await p.fill('[name=phone]', '+1 204 555 0199');
    await p.fill('[name=code]', code); await p.check('[name=agree]');
    await Promise.all([p.waitForLoadState(), p.click('form.co-form button.bk-cta')]);
    await p.waitForLoadState('networkidle');
    return p.url();
  };
  let u = await useCode(c2.code);
  ok(!/\/order\//.test(u) && /isn’t valid/.test(await p.content()), 'a printed card that was not activated is refused at checkout');
  ok(sql(`SELECT COUNT(*) n FROM outbox WHERE dedupe_key LIKE 'gc-activate:${c2.id}:%'`)[0].n === 1, 'the studio is emailed that the card needs activating');
  // QR code: the owner lands on the card
  await a.goto(`${B}/?pbt_card=${c2.code}`);
  ok(a.url().includes(`/admin/printed-cards?card=${c2.code}`), 'scanning the QR code (signed in) opens the card in the admin');
  await Promise.all([a.waitForNavigation(), a.click('form[action$="/activate"] button')]);
  ok(sql(`SELECT needs_activation n FROM gift_cards WHERE id = ${c2.id}`)[0].n === 0, 'Activate makes the card work');
  u = await useCode(c2.code);
  ok(/\/order\//.test(u) && /Gift card/.test(await p.locator('.co-lines').first().innerText()), 'the activated card now pays at checkout');
  const anon = await fetch(`${B}/?pbt_card=${c2.code}`, { redirect: 'manual' });
  ok(anon.status === 302 && /\/classes$/.test(anon.headers.get('location')), 'scanning without signing in goes to the classes');
  // hand over in person and cancel
  await a.goto(`${B}/admin/printed-cards?card=${cards[2].code}`);
  await a.fill('form[action$="/hand"] input[name=to]', 'Walk-in Customer');
  await Promise.all([a.waitForNavigation(), a.click('form[action$="/hand"] button')]);
  const h = sql(`SELECT handed_to, needs_activation FROM gift_cards WHERE id = ${cards[2].id}`)[0];
  ok(h.handed_to === 'Walk-in Customer' && h.needs_activation === 0, 'hand over at the studio (activates it)');
  await a.goto(`${B}/admin/printed-cards?card=${cards[3].code}`);
  a.once('dialog', (d) => d.accept());
  await Promise.all([a.waitForNavigation(), a.click('form[action$="/cancel"] button')]);
  ok(sql(`SELECT status FROM gift_cards WHERE id = ${cards[3].id}`)[0].status === 'void', 'cancel an unused card');

  // ---------------------------------------------------------------- the card's words in the visual editor
  await a.evaluate(() => fetch('/admin/pages/gift-card-design/discard', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }));
  await a.goto(`${B}/admin/pages/gift-card-design/visual`);
  await a.waitForSelector('#ve-loading', { state: 'hidden' });
  const frame = () => a.frameLocator('.ve-frame.is-on');
  await frame().locator('.gcp-never').first().click();
  ok((await a.textContent('.ve-title')) === 'Words next to the amount', 'clicking “never expires” on the card opens it in the editor', await a.textContent('.ve-title'));
  await a.fill('.ve-input[data-fp]', `valid forever ${T}`);
  await a.waitForTimeout(1200);
  ok((await frame().locator('.gcp-never').first().innerText()) === `valid forever ${T}`, 'the card preview changes while typing');
  await frame().locator('.gcp-amount').first().click();
  ok((await a.textContent('.ve-eyebrow')).includes('Not edited here'), 'the amount is locked, with where to change it');
  await shot(a, 'pgc-6-editor');
  await a.click('#ve-publish');
  await a.waitForFunction(() => /up to date/.test(document.querySelector('#ve-status').textContent), null, { timeout: 10000 });
  const sheet = await a.evaluate(async (id) => (await fetch(`/admin/printed-cards/print?ids=${id}`)).text(), cards[4].id);
  ok(sheet.includes(`valid forever ${T}`), 'published words appear on the printed cards');
  await a.waitForFunction(() => !document.body.dataset.busy && !/Saving/.test(document.querySelector('#ve-status').textContent), null, { timeout: 15000 }); await a.waitForTimeout(1500);
  await frame().locator('.gcp-never').first().click();
  await a.fill('.ve-input[data-fp]', 'never expires'); await a.waitForTimeout(1200); await a.click('#ve-publish');
  await a.waitForFunction(() => /up to date/.test(document.querySelector('#ve-status').textContent), null, { timeout: 10000 });
  ok((await a.evaluate(async (id) => (await fetch(`/admin/printed-cards/print?ids=${id}`)).text(), cards[4].id)).includes('never expires'), 'original words published back');
  ok((await fetch(`${B}/gift-card-design`)).status === 404, 'the design page is not public');

  // ---------------------------------------------------------------- staff accounts can't manage printed cards
  const role = (r) => execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--command', `UPDATE admin_users SET role = '${r}' WHERE email = '${EMAIL}'`], { stdio: 'ignore' });
  role('staff');
  try {
    const st = await a.evaluate(async () => [(await fetch('/admin/printed-cards')).status, (await fetch('/admin/printed-cards/make', { method: 'POST', body: new URLSearchParams({ amount: '100', qty: '1' }) })).status,
      (await fetch('/admin/settings?tab=gift_cards', { method: 'POST', body: new URLSearchParams({ amounts: '1' }) })).status]);
    await a.goto(B + '/admin');
    ok(st.every((x) => x === 403) && !(await a.content()).includes('Printed gift cards'), 'staff accounts can’t open printed cards, make cards or change gift card settings (menu hidden)', st.join(','));
    const anonQr = await fetch(`${B}/?pbt_card=${cards[4].code}`, { redirect: 'manual', headers: { cookie: (await a.context().cookies()).map((x) => `${x.name}=${x.value}`).join('; ') } });
    ok(/\/classes$/.test(anonQr.headers.get('location') ?? ''), 'a staff account scanning a card goes to the classes, not the card');
  } finally { role('owner'); }

  // put the settings back as they were
  execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--command', `UPDATE settings SET value = '${saved.replace(/'/g, "''")}' WHERE key = 'gift_cards'`], { stdio: 'ignore' });
  ok(errs.length === 0, 'no errors', errs.join(' | '));
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
