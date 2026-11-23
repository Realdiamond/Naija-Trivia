// Turns the data read from the old site (see README.md) into SQL for the new site's database.
// Safe to run again: every row has a stable key, existing rows are left alone, and bookings that have
// disappeared from the old site since the last run are marked cancelled.
// Usage: node build-sql.mjs <folder with amelia.json, amelia_full.json, giftcards.json, new_*.json> <today YYYY-MM-DD>
import { readFileSync, writeFileSync } from 'node:fs';
const [dir, today] = process.argv.slice(2);
const load = (f) => JSON.parse(readFileSync(`${dir}/${f}`, 'utf8'));
const d = load('amelia.json'), full = load('amelia_full.json'), gift = load('giftcards.json');
const svcs = load('new_services.json'), evs = load('new_events.json'), avail = load('new_avail.json');
const q = (v) => (v == null || v === '' ? 'NULL' : `'${String(v).replace(/'/g, "''")}'`);
const out = []; const report = { customers: 0, skippedCustomers: 0, cohorts: [], cohortBookings: 0, serviceBookings: 0, eventBookings: 0, giftCards: 0, giftTotal: 0, freeCodes: 0, timeFixes: [], skipped: [] };
const svcByLegacy = new Map(svcs.map((s) => [s.l, s]));
const addMin = (t, m) => { const [h, mi] = t.split(':').map(Number); const x = h * 60 + mi + m; return `${String(Math.floor(x / 60) % 24).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };
const weekday = (date) => new Date(`${date}T12:00:00Z`).getUTCDay();
const isEmail = (e) => /^[^\s@<>",;:\\()[\]]+@[^\s@<>",;:\\()[\]]+\.[^\s@<>",;:\\()[\]]{2,}$/.test(e ?? '');

// ---- customers
const custById = new Map();
for (const c of d.customers) {
  const email = String(c.email ?? '').trim().toLowerCase(); const name = `${c.firstName ?? ''} ${c.lastName ?? ''}`.replace(/\s+/g, ' ').trim();
  custById.set(c.id, { email, name });
  if (!isEmail(email) || !name) { report.skippedCustomers++; continue; }
  out.push(`INSERT INTO customers (name, email, phone) VALUES (${q(name.slice(0, 120))}, ${q(email)}, ${q(String(c.phone ?? '').slice(0, 40))}) ON CONFLICT(email) DO NOTHING;`);
  report.customers++;
}

// ---- appointments → class start dates + bookings
const CLASS_KINDS = new Set(['six_week', 'class']);
const keep = []; // every old booking id that still exists (for the "disappeared since last run" check)
const appts = Object.values(full.appointments).sort((a, b) => a.bookingStart.localeCompare(b.bookingStart));
const paidNote = (b) => { const p = (b.payments ?? [])[0]; return p ? ` Old-site payment: ${p.gateway} $${Number(p.amount).toFixed(2)} (${p.status}).` : ''; };
for (const a of appts) {
  const svc = svcByLegacy.get(a.serviceId);
  const date = a.bookingStart.slice(0, 10); let time = a.bookingStart.slice(11, 16);
  const ok = a.bookings.filter((b) => b.status === 'approved' || b.status === 'pending');
  if (!ok.length) continue;
  if (!svc) { if (date >= today) report.skipped.push(`service #${a.serviceId} on ${date} is not on the new site (${ok.length} booking/s)`); continue; }
  const isClass = CLASS_KINDS.has(svc.kind);
  const weeks = svc.kind === 'six_week' ? 6 : svc.slug === 'hand-building-class' ? 4 : 1;
  const lastDay = new Date(Date.parse(`${date}T12:00:00Z`) + (weeks - 1) * 7 * 86400000).toISOString().slice(0, 10);
  if ((isClass ? lastDay : date) < today) continue; // finished
  // The old system shows some times one hour late (bookings made before the clocks changed on Nov 1).
  // Classes use the time printed on the website's class card; other services use the nearest real weekly time.
  const starts = avail.filter((w) => w.service_id === svc.id && w.weekday === weekday(date)).flatMap((w) => { const r = []; for (let t = w.start_time; addMin(t, svc.d) <= w.end_time && t < w.end_time; t = addMin(t, svc.d)) r.push(t); return r; });
  const fixed = isClass ? (svc.slug === 'wheel-throwing-wednesday' ? '10:00' : '18:00') : (starts.length && !starts.includes(time) && starts.includes(addMin(time, -60)) ? addMin(time, -60) : time);
  if (fixed !== time) { report.timeFixes.push(`${svc.name} ${date}: old system says ${time}, imported as ${fixed}`); time = fixed; }
  const end = addMin(time, svc.d);
  if (isClass) {
    out.push(`INSERT OR IGNORE INTO cohorts (service_id, start_date, start_time, weeks, capacity, staff_id, status) VALUES (${svc.id}, ${q(date)}, ${q(time)}, ${weeks}, ${Number(a.service?.maxCapacity ?? svc.c)}, (SELECT staff_id FROM service_staff WHERE service_id = ${svc.id} LIMIT 1), ${q(date >= today ? 'open' : 'closed')});`);
    report.cohorts.push(`${svc.name} — starts ${date} ${time}, ${weeks} weeks: ${ok.reduce((n, b) => n + (b.persons || 1), 0)} people booked`);
  }
  for (const b of ok) {
    const cu = custById.get(b.customerId) ?? { email: String(b.customer?.email ?? '').toLowerCase() };
    if (!isEmail(cu.email)) { report.skipped.push(`booking #${b.id} (${svc.name} ${date}): customer has no usable email`); continue; }
    const pid = `amelia-b${b.id}`; keep.push(pid);
    const notes = `Brought over from the old website (booking #${b.id}).${paidNote(b)}${b.packageCustomerService ? ' Open studio package session.' : ''}`;
    out.push(`INSERT OR IGNORE INTO bookings (public_id, customer_id, service_id, cohort_id, date, start_time, end_time, seats, status, imported, notes, created_at)
  SELECT ${q(pid)}, cu.id, ${svc.id}, ${isClass ? `(SELECT id FROM cohorts WHERE service_id = ${svc.id} AND start_date = ${q(date)} AND start_time = ${q(time)})` : 'NULL'}, ${q(date)}, ${q(time)}, ${q(end)}, ${Math.max(1, b.persons || 1)}, 'confirmed', 1, ${q(notes)}, ${q(String(b.created ?? '').replace(' ', 'T') + 'Z')} FROM customers cu WHERE cu.email = ${q(cu.email)};`);
    if (isClass) report.cohortBookings++; else report.serviceBookings++;
  }
}
// a start date shown on the website that nobody has booked yet
for (const extra of load('extra_cohorts.json')) {
  const svc = svcs.find((s) => s.slug === extra.slug);
  out.push(`INSERT OR IGNORE INTO cohorts (service_id, start_date, start_time, weeks, capacity, staff_id, status) VALUES (${svc.id}, ${q(extra.date)}, ${q(extra.time)}, ${extra.weeks}, ${svc.c}, (SELECT staff_id FROM service_staff WHERE service_id = ${svc.id} LIMIT 1), 'open');`);
  report.cohorts.push(`${svc.name} — starts ${extra.date} ${extra.time}: no bookings yet (from the website's class card)`);
}

// ---- event bookings
const evFor = (name, date) => { const n = name.toLowerCase(); const slug = n.includes('sunday') ? 'birthday-party-sunday-afternoon' : n.includes('evening') ? 'birthday-party-saturday-evening' : n.includes('birthday') ? 'birthday-party-saturday-afternoon' : n.includes('nerikomi') ? 'nerikomi-workshop' : n.includes('advanced') ? 'advanced-throwing-workshop' : n.includes('hand building') ? 'hand-building-workshop' : null; return evs.find((e) => e.slug === slug) ?? null; };
for (const b of d.eventBookings) {
  if (b.status !== 'approved' && b.status !== 'pending') continue;
  const ev = evFor(b.event.name); const date = String(b.event.startDate ?? '').slice(0, 10); const email = String(b.customer?.email ?? '').toLowerCase();
  if (!ev || !date || !isEmail(email)) { report.skipped.push(`event booking #${b.id} (${b.event.name}) could not be matched`); continue; }
  const time = ev.t ?? String(b.event.startTime ?? '').slice(0, 5);
  const oldTime = String(b.event.startTime ?? '').slice(0, 5);
  if (oldTime && oldTime !== time) report.timeFixes.push(`${b.event.name} ${date}: old system says ${oldTime}, the website says ${time} — imported as ${time}`);
  const pid = `amelia-e${b.id}`; keep.push(pid);
  out.push(`INSERT OR IGNORE INTO event_occurrences (event_id, date, start_time, capacity) VALUES (${ev.id}, ${q(date)}, ${q(time)}, ${ev.c});`);
  out.push(`INSERT OR IGNORE INTO bookings (public_id, customer_id, event_occurrence_id, date, start_time, end_time, seats, status, imported, notes, created_at)
  SELECT ${q(pid)}, cu.id, o.id, ${q(date)}, ${q(time)}, ${q(addMin(time, ev.d))}, ${Math.max(1, b.persons || 1)}, 'confirmed', 1, ${q(`Brought over from the old website (event booking #${b.id}).${paidNote(b)}`)}, ${q(String(b.created ?? '').replace(' ', 'T') + 'Z')}
  FROM customers cu, event_occurrences o WHERE cu.email = ${q(email)} AND o.event_id = ${ev.id} AND o.date = ${q(date)} AND o.start_time = ${q(time)};`);
  report.eventBookings++;
}
// scheduled workshop dates on the old site (birthday parties repeat weekly on the new site, so only the one-off workshops)
for (const e of d.events ?? []) {
  const start = String(e.periods?.[0]?.periodStart ?? ''); const date = start.slice(0, 10);
  const ev = evFor(e.name); if (!ev || ev.r === 'weekly' || !date || date < today) continue;
  const oldTime = start.slice(11, 16); const time = ev.t ?? oldTime;
  if (oldTime && oldTime !== time) report.timeFixes.push(`${e.name} ${date}: old system says ${oldTime}, the website says ${time} — added as ${time}`);
  out.push(`INSERT OR IGNORE INTO event_occurrences (event_id, date, start_time, capacity) VALUES (${ev.id}, ${q(date)}, ${q(time)}, ${Number(e.maxCapacity) || ev.c});`);
  (report.eventDates ??= []).push(`${e.name} — ${date} ${time}`);
}
// bookings brought over earlier that no longer exist on the old site (cancelled or moved there since)
if (keep.length) out.push(`UPDATE bookings SET status = 'cancelled', cancelled_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE imported = 1 AND public_id LIKE 'amelia-%' AND status = 'confirmed' AND date >= ${q(today)} AND public_id NOT IN (${keep.map(q).join(',')});`);

// ---- gift cards with money left, and unused free studio codes
const coupon = new Map(d.coupons.map((c) => [c.code, c]));
const pkName = new Map((d.entities.packages ?? []).map((p) => [p.id, p.name]));
const money = (s) => (String(s).match(/\$\s*([\d,]+\.\d\d)/g) ?? []).map((x) => Math.round(Number(x.replace(/[^\d.]/g, '')) * 100));
const todOf = (c) => { const names = (c?.packageList ?? []).map((p) => pkName.get(p.id) ?? ''); return names.length && names.every((n) => /\bDay\b/i.test(n)) ? 'morning' : names.length ? 'evening' : null; };
for (const g of gift) {
  const [bal, orig] = money(g.balance); const c = coupon.get(g._code);
  const mail = (String(g.recipient).match(/[^\s@]+@[^\s@]+\.[^\s@]+/) ?? [])[0]?.toLowerCase(); const name = String(g.recipient).replace(mail ?? '', '').trim();
  if (bal > 0) {
    out.push(`INSERT OR IGNORE INTO gift_cards (code, kind, initial_cents, balance_cents, recipient_name, recipient_email, created_at) VALUES (${q(g._code)}, 'purchased', ${Math.max(orig ?? bal, bal)}, ${bal}, ${q(name.slice(0, 80))}, ${q(isEmail(mail) ? mail : null)}, ${q(g.date + 'T00:00:00Z')});`);
    report.giftCards++; report.giftTotal += bal;
  } else if (c && Number(c.discount) === 100 && Number(c.used) < Number(c.limit) && g.expires >= today) {
    const tod = todOf(c); if (!tod) { report.skipped.push(`free code ${g._code.slice(0, 12)}…: can't tell morning from evening`); continue; }
    out.push(`INSERT OR IGNORE INTO gift_cards (code, kind, reward_time_of_day, recipient_email, expires_at, created_at) VALUES (${q(g._code)}, 'reward', ${q(tod)}, ${q(isEmail(mail) ? mail : null)}, ${q(g.expires + 'T23:59:59Z')}, ${q(g.date + 'T00:00:00Z')});`);
    report.freeCodes++;
  }
}
// older-style free codes that only exist as coupons in the booking system
for (const c of d.coupons) {
  if (!/^PBT-GBT-/.test(c.code) || c.status !== 'visible' || Number(c.used) >= Number(c.limit) || !c.expirationDate || String(c.expirationDate).slice(0, 10) < today) continue;
  const tod = todOf(c); if (!tod) continue;
  out.push(`INSERT OR IGNORE INTO gift_cards (code, kind, reward_time_of_day, expires_at) VALUES (${q(c.code)}, 'reward', ${q(tod)}, ${q(String(c.expirationDate).slice(0, 10) + 'T23:59:59Z')});`);
  report.freeCodes++;
}
writeFileSync(`${dir}/import.sql`, out.join('\n') + '\n');
// open studio packages with sessions still to book (the owner books these by hand)
const pkLeft = d.packageBookings.filter((p) => p.status === 'active').length;
console.log(JSON.stringify({ ...report, giftTotal: report.giftTotal / 100, statements: out.length, activePackagePurchases: pkLeft }, null, 1));
