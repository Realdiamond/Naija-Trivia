// Browser test of "Connect Google Calendar" against the stand-in Google (tests/e2e/fake-google.cjs).
// Needs: `node tests/e2e/fake-google.cjs` running, `wrangler dev --test-scheduled` with the GOOGLE_* test values in .dev.vars.
// Usage: node tests/e2e/google-calendar.cjs
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const BASE = 'http://localhost:8787', FAKE = 'http://localhost:8799';
const sql = (q) => JSON.parse(execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--json', '--command', q], { stdio: ['ignore', 'pipe', 'ignore'] }).toString())[0].results;
let failures = 0;
const ok = (c, m, extra = '') => { console.log(`${c ? 'PASS' : 'FAIL'} | ${m}${extra ? ' | ' + extra : ''}`); if (!c) failures++; };
const fake = async (set) => (set ? fetch(FAKE + '/__set', { method: 'POST', body: JSON.stringify(set) }) : (await fetch(FAKE + '/__state')).json());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// the timer answers before its work is finished, so wait until the work shows in the database
const tick = async () => { await fetch(`${BASE}/__scheduled?cron=*/5+*+*+*+*`); await sleep(1200); };
const drain = async () => { for (let i = 0; i < 25; i++) { await tick(); if (!sql("SELECT count(*) n FROM outbox WHERE kind LIKE 'gcal%' AND status = 'pending' AND attempts = 0")[0].n) return; } };
const busySynced = async () => { for (let i = 0; i < 15; i++) { await tick(); if (!sql("SELECT count(*) n FROM calendar_connections WHERE block_busy = 1 AND status = 'ok' AND busy_synced_at IS NULL")[0].n) return; } };

(async () => {
  sql('DELETE FROM calendar_events; DELETE FROM calendar_busy; DELETE FROM calendar_connections; DELETE FROM calendar_links; DELETE FROM oauth_states');
  sql("DELETE FROM outbox WHERE kind LIKE 'gcal%' OR dedupe_key LIKE 'cal-broken%'; DELETE FROM rate_limits");
  await fake({ email: 'studio.test@gmail.com', deny: false, broken: false, personal: [], calendars: { primary: [], 'studio-bookings@group.calendar.google.com': [] } });
  const upcoming = sql("SELECT count(*) n FROM bookings WHERE status = 'confirmed' AND date >= date('now')")[0].n;
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1300, height: 900 } }); const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(BASE + '/admin/login'); await p.fill('input[name=email]', 'owner@example.com'); await p.fill('input[name=password]', 'clay-and-glaze-2027');
  await Promise.all([p.waitForNavigation(), p.click('form.wpa-login-form button')]);

  // --- nobody can finish a sign-in that was not started here, in this browser
  const bad = await p.goto(`${BASE}/oauth/google/callback?state=${'a'.repeat(64)}&code=x`);
  ok(bad.status() === 400, 'an answer from Google that was not asked for is refused');

  // --- the owner connects the studio calendar
  await p.goto(BASE + '/admin/google-calendar');
  ok(await p.locator('text=Not connected').count() >= 2, 'the page lists the studio and each instructor as not connected');
  const studio = p.locator('.wpa-box', { hasText: 'Studio calendar' });
  await studio.locator('button:has-text("Connect Google Calendar")').click();
  await p.waitForURL(/\/admin\/google-calendar\?done=connected/, { timeout: 20000 });
  ok(await studio.locator('strong:has-text("studio.test@gmail.com")').count() === 1 && await studio.locator('.wpa-pill:has-text("Connected")').count() === 1, 'after Google, the studio shows as connected with its email');
  const asked = (await fake()).lastAuth;
  ok(/calendar\.events/.test(asked.scope) && !/calendar(\s|$)|calendar\.readonly|drive|gmail/.test(asked.scope) && asked.access_type === 'offline', 'only the calendar permissions are requested', asked.scope);
  const stored = sql("SELECT refresh_token_enc t FROM calendar_connections WHERE owner = 'studio'")[0].t;
  ok(/^v1\./.test(stored) && !stored.includes('refresh-'), 'the Google token is stored encrypted');

  // --- upcoming bookings are added to the calendar by themselves
  await drain();
  let st = await fake();
  ok(st.calendars.primary.length === upcoming, `all ${upcoming} upcoming bookings were added to the calendar`, String(st.calendars.primary.length));
  await tick(); st = await fake();
  ok(st.calendars.primary.length === upcoming, 'running again adds no duplicates');

  // --- choose another calendar: bookings go there
  await p.goto(BASE + '/admin/google-calendar');
  await studio.locator('select[name=calendar_id]').selectOption({ label: 'Studio bookings' });
  await Promise.all([p.waitForNavigation(), studio.locator('button:has-text("Save")').click()]);
  await drain(); st = await fake();
  ok(st.calendars['studio-bookings@group.calendar.google.com'].length === upcoming, 'after choosing “Studio bookings”, the bookings are added to that calendar');

  // --- an instructor connects with a one-time link, without an admin login
  await fake({ email: 'tolu.personal@gmail.com' });
  const tolu = p.locator('.wpa-box').filter({ has: p.locator('h2, .wpa-box-title, strong', { hasText: /^Tolu$/ }) }).first();
  await Promise.all([p.waitForNavigation(), p.locator('form[action="/admin/google-calendar/link"]').first().locator('button').click()]);
  ok(!/link=|[0-9a-f]{64}/.test(p.url()), 'the link is not put in the address bar');
  const link = await p.locator('input[data-select-all]').inputValue();
  ok(/\/calendar\/connect\/[0-9a-f]{64}$/.test(link), 'the owner gets a one-time link to send');
  const guest = await b.newContext(); const g = await guest.newPage();
  await g.goto(link);
  ok(/Connect your Google Calendar/.test(await g.textContent('h1')), 'the instructor sees a plain page explaining what is connected');
  await g.click('button:has-text("Connect Google Calendar")');
  await g.waitForSelector('text=Almost done', { timeout: 20000 });
  ok(true, 'the instructor signs in without an admin login');
  const again = await g.goto(link);
  ok(again.status() === 404, 'the link cannot be used a second time');
  ok(!(await g.goto(BASE + '/admin/google-calendar')).url().endsWith('/admin/google-calendar'), 'the instructor still has no access to the admin');
  await guest.close();
  let staffConn = sql("SELECT id, owner, google_email, block_busy, status FROM calendar_connections WHERE owner LIKE 'staff:%'")[0];
  ok(staffConn && staffConn.google_email === 'tolu.personal@gmail.com' && staffConn.status === 'pending', 'a calendar connected through a link waits for the owner’s approval');
  await drain();
  ok((await fake()).calendars.primary.length === upcoming, 'nothing is sent to it before approval');
  await p.goto(BASE + '/admin/google-calendar');
  ok(!(await p.content()).includes('/calendar/connect/'), 'the one-time link is not shown again');
  await Promise.all([p.waitForNavigation(), p.locator('form[action$="/approve"] button').click()]);
  await drain();
  staffConn = sql("SELECT id, owner, google_email, block_busy, status FROM calendar_connections WHERE owner LIKE 'staff:%'")[0];
  const sentIds = sql(`SELECT event_id FROM calendar_events WHERE connection_id = ${staffConn.id}`).map((x) => x.event_id);
  const own = (await fake()).calendars.primary.filter((e) => sentIds.includes(e.id));
  ok(own.length > 0 && own.every((e) => !/@|\/order\/|Total/.test(e.summary + ' ' + e.description)), 'after approval the instructor gets their classes, without the customer’s email, payment or booking link', `${own.length} events`);
  const studioEv = (await fake()).calendars['studio-bookings@group.calendar.google.com'];
  ok(studioEv.every((e) => /@/.test(e.description)), 'the studio calendar still has the full customer details');
  ok(staffConn.status === 'ok' && staffConn.block_busy === 1, 'the instructor’s calendar blocks busy times by default');

  // --- busy in their own calendar → that time is not offered; free again → offered again
  const svc = sql("SELECT s.slug, a.weekday w, a.start_time t, s.duration_minutes d FROM services s JOIN availability a ON a.service_id = s.id JOIN service_staff ss ON ss.service_id = s.id WHERE ss.staff_id = " + staffConn.owner.slice(6) + " AND s.live = 1 AND s.slug = 'private-class-for-one' LIMIT 1")[0];
  const day = new Date(Date.now() + 4 * 86400000); while (day.getUTCDay() !== svc.w) day.setUTCDate(day.getUTCDate() + 1);
  const date = day.toISOString().slice(0, 10);
  const page = async () => (await (await fetch(`${BASE}/book/service/${svc.slug}?date=${date}`, { headers: { 'User-Agent': 'Mozilla/5.0' } })).text());
  // a time is offered when the booking calendar shows a time button for it on that day
  const offered = (html) => html.includes(`data-t="${svc.t}"`);
  ok(offered(await page()), `before: ${svc.t} on ${date} can be booked`);
  const offset = new Intl.DateTimeFormat('en', { timeZone: 'America/Winnipeg', timeZoneName: 'longOffset' }).formatToParts(day).find((x) => x.type === 'timeZoneName').value.replace('GMT', '') || '+00:00';
  await fake({ personal: [{ id: 'own1', status: 'confirmed', start: { dateTime: `${date}T${svc.t}:00${offset}` }, end: { dateTime: `${date}T23:00:00${offset}` } }] });
  sql('UPDATE calendar_connections SET busy_synced_at = NULL'); await busySynced();
  const busyRows = sql('SELECT count(*) n FROM calendar_busy')[0].n;
  const html1 = await page();
  ok(busyRows === 1 && !offered(html1), 'while the instructor is busy in Google, that time is not offered', `busy rows ${busyRows}`);
  ok(!JSON.stringify(sql('SELECT * FROM calendar_busy')).includes('own1'), 'only start and end times are stored, nothing about the event');
  await fake({ personal: [] }); sql('UPDATE calendar_connections SET busy_synced_at = NULL'); await busySynced();
  ok(offered(await page()), 'when they are free again, the time is offered again');

  // --- Google stops accepting the connection → shown in the admin, owner is emailed, reconnect fixes it
  await fake({ broken: true }); sql('UPDATE calendar_connections SET busy_synced_at = NULL'); await tick(); await tick(); await sleep(1500);
  await p.goto(BASE + '/admin/google-calendar');
  ok(await p.locator('.wpa-pill:has-text("Needs reconnecting")').count() >= 1, 'a broken connection shows “Needs reconnecting”');
  const brokenN = sql("SELECT count(*) n FROM calendar_connections WHERE status = 'broken'")[0].n;
  ok(brokenN >= 1 && sql("SELECT count(*) n FROM outbox WHERE dedupe_key LIKE 'cal-broken:%'")[0].n === brokenN, 'the owner is sent one email per broken connection, not more');
  await fake({ broken: false });
  for (let i = 0; i < 4 && await p.locator('button:has-text("Reconnect")').count(); i++) { await p.locator('button:has-text("Reconnect")').first().click(); await p.waitForURL(/done=connected/, { timeout: 20000 }); await p.goto(BASE + '/admin/google-calendar'); }
  ok(await p.locator('.wpa-pill:has-text("Needs reconnecting")').count() === 0, 'Reconnect puts it right');

  // --- cancelling at Google connects nothing
  await fake({ deny: true });
  const heidi = p.locator('form[action="/admin/google-calendar/connect"]').last();
  await heidi.locator('button').click();
  await p.waitForURL(/\/admin\/google-calendar\?err=cancelled/, { timeout: 20000 });
  ok(/cancelled/.test(await p.textContent('.wpa-notice.is-error')), 'cancelling on the Google screen connects nothing and says so');
  await fake({ deny: false });

  // --- disconnect
  p.on('dialog', (d) => d.accept());
  const before = sql('SELECT count(*) n FROM calendar_connections')[0].n;
  await p.goto(BASE + '/admin/google-calendar');
  await Promise.all([p.waitForNavigation(), studio.locator('button:has-text("Disconnect")').click()]);
  ok(sql('SELECT count(*) n FROM calendar_connections')[0].n === before - 1 && (await fake()).revoked.length >= 1, 'Disconnect removes the connection and tells Google to forget the access');

  ok(!errs.length, 'no script errors', errs.join(' / '));
  await b.close();
  sql('DELETE FROM calendar_events; DELETE FROM calendar_busy; DELETE FROM calendar_connections; DELETE FROM calendar_links; DELETE FROM oauth_states');
  console.log(failures ? `${failures} FAILED` : 'ALL PASSED'); process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(String(e.message || e).split('\n').slice(0, 6).join('\n')); process.exit(1); });
