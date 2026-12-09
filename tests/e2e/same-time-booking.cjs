// Same-moment bookings: 8, 10 and 16 people press "Pay" at the very same moment for a time that has exactly 7 places left.
// Each person is a separate browser (with its own address) on the real checkout page (name, email, phone, "I agree",
// the human check when it is on, and a card on the local stand-in Square). All forms are filled first; then every
// browser presses Pay at the same planned millisecond. On preview (real Square sandbox) the browsers send, at that
// moment, the same request the checkout page sends when Pay is pressed (the places are held; nobody is charged).
// Expected: exactly 7 people get a place (paid locally, held on preview); everyone else stays on the checkout and sees
// "Sorry — those spots were just taken..." (no error page, no crash); the database holds exactly 7 more seats, never 8.
// Runs for all four kinds of booking: a 6-week class, an event, a drop-in style service, and an Open Studio package.
//
// Everything it makes is labelled "sametime" and is deleted again at the end (also if a check fails).
// A record of every row it adds and deletes is written to RECORD (a file name), so it can always be cleaned by hand.
//   Cloudflare local:  node tests/e2e/same-time-booking.cjs                       (wrangler dev on :8787)
//   Hostinger local:   BASE=http://localhost:8788 SQL_CMD="node hostinger/.test-build/sql-cli.mjs" node tests/e2e/same-time-booking.cjs
//   Preview:           BASE=https://…workers.dev D1_REMOTE=<database id> node tests/e2e/same-time-booking.cjs   (Cloudflare API)
// Optional: SIZES=8,10,16  KINDS=cohort,event,service,package
const { chromium } = require('playwright');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { cleanupSql, fillDetails, typeCard, HUMAN } = require('./ck-helpers.cjs');

const B = process.env.BASE || 'http://localhost:8787';
const REMOTE = process.env.D1_REMOTE || '';
const UI = !REMOTE; // locally the stand-in Square takes the card, so the whole Pay button is pressed
const ACCOUNT = process.env.CF_ACCOUNT || '651137e43fdf40dc1c0c2d695be1b8de';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sametime-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** SQL on the site's database (SQLite wording); returns the rows. */
const sql = (q) => {
  if (REMOTE) {
    fs.writeFileSync(path.join(tmp, 'q.json'), JSON.stringify({ sql: q }));
    let out;
    for (let i = 0; ; i++) { // the Cloudflare API asks callers to slow down (code 971): wait and try again
      out = JSON.parse(execFileSync('curl', ['-s', '-H', 'Authorization: Bearer placeholder', '-H', 'Content-Type: application/json', '--data', '@' + path.join(tmp, 'q.json'),
      `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/d1/database/${REMOTE}/query`]).toString());
      execFileSync('sleep', ['1.5']);
      if (out.success || i >= 6 || !(out.errors || []).some((e) => e.code === 971)) break;
      execFileSync('sleep', [String(10 * (i + 1))]);
    }
    if (!out.success) throw new Error('SQL failed: ' + JSON.stringify(out.errors) + ' | ' + q);
    return out.result[0].results;
  }
  if (process.env.SQL_CMD) return JSON.parse(execFileSync('sh', ['-c', process.env.SQL_CMD], { input: q, stdio: ['pipe', 'pipe', 'inherit'] }).toString() || '[]');
  return JSON.parse(execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--json', '--command', q], { stdio: ['ignore', 'pipe', 'ignore'] }).toString())[0].results;
};

const T = String(Date.now() % 100000000);
const TAG = `sametime-${T}`;
const RECORD = process.env.RECORD || path.join(tmp, 'record.log');
const note = (line) => fs.appendFileSync(RECORD, `${new Date().toISOString()} ${line}\n`);
const ok = (c, m, n = '') => { console.log(`${c ? 'PASS' : 'FAIL'} | ${m}${n ? ' | ' + n : ''}`); if (!c) process.exitCode = 1; };
const SIZES = (process.env.SIZES || '8,10,16').split(',').map(Number);
const KINDS = (process.env.KINDS || 'cohort,event,service,package').split(',');
const SEATS = 7;
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const now = () => new Date().toISOString();
const daysAhead = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

// seats already taken at a slot, counted exactly like the checkout does
const takenSql = {
  cohort: (s) => `SELECT COALESCE(SUM(seats),0) n FROM bookings WHERE cohort_id = ${s.cohortId} AND (status IN ('confirmed','attended') OR (status='held' AND hold_expires_at > ${q(now())}))`,
  event: (s) => `SELECT COALESCE(SUM(seats),0) n FROM bookings WHERE event_occurrence_id = ${s.occId} AND (status IN ('confirmed','attended') OR (status='held' AND hold_expires_at > ${q(now())}))`,
  service: (s) => `SELECT COALESCE(SUM(seats),0) n FROM bookings WHERE service_id = ${s.svcId} AND date = ${q(s.date)} AND start_time = ${q(s.time)} AND cohort_id IS NULL AND (status IN ('confirmed','attended') OR (status='held' AND hold_expires_at > ${q(now())}))`,
};
takenSql.package = takenSql.service;
const taken = (kind, s) => Number(sql(takenSql[kind](s))[0].n);

/** A customer used only to hold the seats that should NOT be free (so exactly 7 are left). */
function placeholderCustomer() {
  const email = `${TAG}-placeholder@example.com`;
  sql(`INSERT INTO customers (name, email, phone) VALUES ('SAME-TIME TEST placeholder (delete)', ${q(email)}, '+1 204 555 0100')`);
  const id = sql(`SELECT id FROM customers WHERE email = ${q(email)}`)[0].id;
  note(`ADD customers id=${id} email=${email}`);
  return id;
}

// Finds an open date and time on a service/package booking page: the same month data the booking calendar shows
// (this month and the next two), skipping the first few open days (least likely to matter).
async function pickSlot(page, url, skipDays) {
  await page.goto(B + url);
  let m = await page.evaluate(() => { const j = document.querySelector('script[data-month]'); return j ? JSON.parse(j.textContent).m : null; });
  const open = [];
  for (let i = 0; m && i < 3; i++) {
    const data = await (await page.request.get(`${B}${url}/month?m=${m}`)).json();
    for (const d of Object.keys(data.days || {}).sort()) {
      const t = (data.days[d] || []).find((x) => x[2] > 0);
      if (t) open.push({ date: d, time: t[0] });
    }
    m = data.next;
  }
  const slot = open[Math.min(skipDays, Math.max(0, open.length - 3))];
  if (!slot) throw new Error('no open time found on ' + url);
  return slot;
}

// ------------------------------------------------------------------ set up one slot with exactly 7 free seats
async function setUp(kind, page, ctx) {
  if (kind === 'cohort') {
    const svc = sql("SELECT s.id, s.page_slug, (SELECT staff_id FROM cohorts c WHERE c.service_id = s.id AND c.staff_id IS NOT NULL LIMIT 1) staff FROM services s WHERE s.live = 1 AND s.kind = 'six_week' ORDER BY s.id LIMIT 1")[0];
    const date = daysAhead(120 + (Number(T) % 60)), time = '23:' + String(Number(T) % 50 + 5).padStart(2, '0');
    sql(`INSERT INTO cohorts (service_id, start_date, start_time, weeks, capacity, staff_id, short_info, status) VALUES (${svc.id}, ${q(date)}, ${q(time)}, 6, ${SEATS}, ${svc.staff ?? 'NULL'}, 'SAME-TIME TEST - delete', 'open')`);
    const id = sql(`SELECT id FROM cohorts WHERE service_id = ${svc.id} AND start_date = ${q(date)} AND start_time = ${q(time)}`)[0].id;
    note(`ADD cohorts id=${id} service=${svc.id} ${date} ${time} capacity=${SEATS}`);
    ctx.undo.push(`DELETE FROM cohorts WHERE id = ${id}`);
    return { cohortId: id, cap: SEATS, url: `/book/cohort/${id}`, label: `6-week class (test class ${date} ${time})` };
  }
  if (kind === 'event') {
    // a weekly event (its time comes from the weekly rule); one of its listed dates that has no row yet gets exactly 7 places
    const evs = sql("SELECT id, slug, recurrence_time t FROM events WHERE live = 1 AND recurrence = 'weekly' AND recurrence_time IS NOT NULL ORDER BY id");
    for (const ev of evs) {
      // the dates the booking calendar offers (the same month data it loads), this month and the next two
      await page.goto(B + `/book/event/${ev.slug}`);
      const dates = [];
      let m = await page.evaluate(() => { const j = document.querySelector('script[data-month]'); return j ? JSON.parse(j.textContent).m : null; });
      for (let i = 0; m && i < 3; i++) {
        const data = await (await page.request.get(`${B}/book/event/${ev.slug}/month?m=${m}`)).json();
        dates.push(...Object.keys(data.days || {}).filter((d) => (data.days[d] || []).some((t) => t[2] > 0)));
        m = data.next;
      }
      for (const date of dates.sort().reverse()) {             // furthest date first: least likely to matter
        if (!date || sql(`SELECT id FROM event_occurrences WHERE event_id = ${ev.id} AND date = ${q(date)}`).length) continue;
        sql(`INSERT INTO event_occurrences (event_id, date, start_time, capacity) VALUES (${ev.id}, ${q(date)}, ${q(ev.t)}, ${SEATS})`);
        const id = sql(`SELECT id FROM event_occurrences WHERE event_id = ${ev.id} AND date = ${q(date)} AND start_time = ${q(ev.t)}`)[0].id;
        note(`ADD event_occurrences id=${id} event=${ev.slug} ${date} ${ev.t} capacity=${SEATS}`);
        ctx.undo.push(`DELETE FROM event_occurrences WHERE id = ${id}`);
        return { occId: id, cap: SEATS, url: `/book/event/${ev.slug}?date=${date}`, label: `event ${ev.slug} on ${date} ${ev.t}` };
      }
    }
    throw new Error('no weekly event date without an existing row');
  }
  // service: a drop-in style service with room for 7+ people; package: the Open Studio session it books
  let row;
  if (kind === 'service') {
    // drop-in style services hold 3–5 people, so the test raises one to exactly 7 for a few minutes and puts it back
    row = sql("SELECT id, slug, capacity FROM services WHERE live = 1 AND kind = 'drop_in' ORDER BY capacity DESC, id LIMIT 1")[0];
    if (!row) throw new Error('no drop-in service');
    if (row.capacity < SEATS) {
      sql(`UPDATE services SET capacity = ${SEATS} WHERE id = ${row.id}`);
      note(`CHANGE services id=${row.id} (${row.slug}) capacity ${row.capacity} -> ${SEATS} (put back at the end)`);
      ctx.undo.push(`UPDATE services SET capacity = ${row.capacity} WHERE id = ${row.id}`);
      row = { ...row, capacity: SEATS };
    }
  } else {
    row = sql("SELECT p.slug, s.id, s.capacity FROM packages p JOIN services s ON s.id = p.session_service_id WHERE p.live = 1 AND p.sessions = 1 AND s.capacity >= 7 ORDER BY s.capacity, p.id LIMIT 1")[0];
    if (!row) throw new Error(`no ${kind} with room for ${SEATS}`);
  }
  const slot = await pickSlot(page, `/book/${kind}/${row.slug}`, 10);
  const s = { svcId: row.id, cap: row.capacity, date: slot.date, time: slot.time, url: `/book/${kind}/${row.slug}?date=${slot.date}&time=${encodeURIComponent(slot.time)}`, label: `${kind} ${row.slug} ${slot.date} ${slot.time} (capacity ${row.capacity})` };
  const extra = row.capacity - taken(kind, s) - SEATS;
  if (extra < 0) throw new Error(`${s.label}: fewer than ${SEATS} places left`);
  if (extra > 0) {
    ctx.placeholder ??= placeholderCustomer();
    const pub = `${TAG}-ph-${kind}`;
    sql(`INSERT INTO bookings (public_id, customer_id, service_id, date, start_time, end_time, seats, status, hold_expires_at)
         VALUES (${q(pub)}, ${ctx.placeholder}, ${row.id}, ${q(s.date)}, ${q(s.time)}, ${q(s.time)}, ${extra}, 'held', '2099-01-01T00:00:00Z')`);
    note(`ADD bookings public_id=${pub} (placeholder, ${extra} seats so exactly ${SEATS} stay free) ${s.label}`);
    ctx.undo.unshift(`DELETE FROM bookings WHERE public_id = ${q(pub)}`);
  }
  return s;
}

// ------------------------------------------------------------------ one race: N people, one moment
async function race(browser, kind, slot, n, run) {
  const people = [];
  for (let i = 0; i < n; i++) {
    const ctx = await browser.newContext({ extraHTTPHeaders: REMOTE ? {} : { 'cf-connecting-ip': `10.77.${run}.${i + 1}`, 'x-forwarded-for': `10.77.${run}.${i + 1}` } });
    const page = await ctx.newPage();
    const p = { i, ctx, page, errs: [] };
    page.on('pageerror', (e) => p.errs.push(String(e)));
    people.push(p);
  }
  // everyone opens the checkout page and fills in their details (in parallel, like real people)
  const url = B + slot.url.replace(/(\?|$)/, '/checkout$1');
  await Promise.all(people.map(async (p) => {
    await p.page.goto(url, { timeout: 90000 });
    await fillDetails(p.page, { name: `SAME-TIME TEST ${p.i + 1}`, email: `${TAG}-${kind}-${n}-${p.i + 1}@example.com`, phone: '+1 204 555 0199' });
    if (UI) { await p.page.waitForSelector('input[data-fake-card]', { timeout: 60000 }); await typeCard(p.page); }
    await p.page.waitForFunction(HUMAN, null, { timeout: 60000 });
  }));
  // the same planned moment for every browser, 1.5 s from now
  const at = Date.now() + 1500;
  const results = await Promise.all(people.map(async (p) => {
    const resp = p.page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/checkout', { timeout: 90000 });
    await p.page.evaluate(([t, ui]) => new Promise((res) => setTimeout(() => {
      if (ui) document.querySelector('[data-pay]').click();
      else { // what checkout.js sends when Pay is pressed
        const f = document.getElementById('ck'), c = JSON.parse(f.dataset.checkout), v = (n) => f.querySelector(`[name="${n}"]`)?.value ?? '';
        fetch('/api/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: c.kind, ref: c.ref, ...c.picks, seats: 1, agree: true, name: v('name'), email: v('email'), phone: v('phone'), turnstile: v('cf-turnstile-response') }) });
      }
      res();
    }, Math.max(0, t - Date.now()))), [at, UI]);
    const r = await resp;
    const j = await r.json().catch(() => ({}));
    // wait until the browser shows the answer (the done page, or the checkout with its message)
    if (UI) await p.page.waitForFunction(() => /\/order\//.test(location.pathname) || !document.querySelector('[data-pay-error]')?.hidden, null, { timeout: 30000 }).catch(() => {});
    const msg = UI ? (await p.page.locator('[data-pay-error]').innerText().catch(() => '')) : Object.values(j.errors || {}).join(' ');
    if (!j.ok && !msg && process.env.DEBUG) fs.writeFileSync(path.join(tmp, `lost-${p.i}.html`), await p.page.content());
    return { status: r.status(), ok: !!j.ok, url: p.page.url(), msg, errs: p.errs };
  }));
  await Promise.all(people.map((p) => p.ctx.close()));
  return results;
}

(async () => {
  note(`START ${TAG} base=${B} remote=${REMOTE || 'no'}`);
  console.log(`record of every change: ${RECORD}`);
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ extraHTTPHeaders: REMOTE ? {} : { 'cf-connecting-ip': '10.77.0.1', 'x-forwarded-for': '10.77.0.1' } })).newPage();
  const ctx = { undo: [], placeholder: null };
  let run = 0;
  try {
    for (const kind of KINDS) {
      const slot = await setUp(kind, page, ctx);
      console.log(`\n== ${slot.label}`);
      for (const n of SIZES) {
        run++;
        const rlBefore = REMOTE ? sql("SELECT key, window, count FROM rate_limits WHERE key LIKE 'book:%'") : [];
        const before = taken(kind, slot);
        const t0 = Date.now();
        const res = await race(browser, kind, slot, n, run);
        const secs = ((Date.now() - t0) / 1000).toFixed(1);
        const got = res.filter((r) => r.ok);
        const lost = res.filter((r) => !r.ok);
        const after = taken(kind, slot);
        const mine = sql(`SELECT COUNT(*) n, COALESCE(SUM(b.seats),0) s FROM bookings b JOIN customers c ON c.id = b.customer_id WHERE c.email LIKE ${q(`${TAG}-${kind}-${n}-%`)} AND b.status IN ('held', 'confirmed')`)[0];
        console.log(`-- ${n} people for ${SEATS} places (${secs} s): ${got.length} booked, ${lost.length} turned away`);
        ok(slot.cap - before === SEATS, `${kind} ${n}: started with exactly ${SEATS} places free`, `capacity ${slot.cap}, taken before ${before}`);
        ok(got.length === SEATS, `${kind} ${n}: exactly ${SEATS} people got a place`, `got ${got.length}`);
        ok(Number(mine.n) === SEATS && Number(mine.s) === SEATS, `${kind} ${n}: the database holds exactly ${SEATS} seats for them (never more)`, `bookings ${mine.n}, seats ${mine.s}`);
        ok(after - before === SEATS, `${kind} ${n}: the time is now full`, `seats taken ${before} → ${after}`);
        ok(lost.length === n - SEATS, `${kind} ${n}: the other ${n - SEATS} were turned away`, `turned away ${lost.length}`);
        const friendly = lost.filter((r) => r.status < 500 && r.status !== 429 && r.status !== 403 && /just taken|isn’t available|isn't available|choose another|full/i.test(r.msg));
        ok(friendly.length === lost.length, `${kind} ${n}: everyone turned away saw a friendly message (no error page)`,
          [...new Set(lost.map((r) => `${r.status} "${r.msg.slice(0, 90)}"`))].join(' / '));
        ok(res.every((r) => r.status < 500 && r.errs.length === 0), `${kind} ${n}: no server errors or page errors`, res.filter((r) => r.status >= 500 || r.errs.length).map((r) => r.status + ' ' + r.errs.join(';')).join(' | '));
        // clean this round so the next round starts again with exactly 7 places free
        const like = q(`${TAG}-${kind}-${n}-%`);
        for (const x of cleanupSql(`email LIKE ${like}`)) sql(x);
        note(`DELETE bookings/orders/customers with email LIKE ${like} (round ${kind} ${n})`);
        if (REMOTE) {
          // the preview sees one address for all these browsers, so the "too many tries" counter would stop the next round:
          // (our traffic leaves through a small group of addresses): reset only the counter rows that went up during this round
          for (const r of sql("SELECT key, window, count FROM rate_limits WHERE key LIKE 'book:%'")) {
            const was = rlBefore.find((x) => x.key === r.key && x.window === r.window)?.count ?? 0;
            if (r.count > was) { sql(`DELETE FROM rate_limits WHERE key = ${q(r.key)} AND window = ${r.window}`); note(`DELETE rate_limits key=${r.key} window=${r.window} (count ${was} -> ${r.count})`); }
          }
        }
      }
    }
  } finally {
    // remove everything this test added (rounds already cleaned; this catches a round that stopped half-way)
    const like = q(`${TAG}-%`);
    try {
      const steps = cleanupSql(`email LIKE ${like}`);
      for (const x of steps.slice(0, 6)) sql(x); // everything down to the bookings
      for (const u of ctx.undo) { sql(u); note(`UNDO ${u}`); }
      for (const x of steps.slice(6)) sql(x);
      note(`DELETE all rows with email LIKE ${like}`);
      const left = sql(`SELECT (SELECT COUNT(*) FROM customers WHERE email LIKE ${like}) c, (SELECT COUNT(*) FROM bookings WHERE public_id LIKE ${like}) b, (SELECT COUNT(*) FROM cohorts WHERE short_info = 'SAME-TIME TEST - delete') k`)[0];
      ok(Number(left.c) + Number(left.b) + Number(left.k) === 0, 'clean-up: nothing from this test is left in the database', JSON.stringify(left));
    } catch (e) { ok(false, 'clean-up', String(e)); note('CLEANUP FAILED ' + e); }
    note(`END ${TAG}`);
    await browser.close();
  }
})().catch((e) => { console.log('FAIL | crashed | ' + (e.stack || e)); process.exitCode = 1; });
