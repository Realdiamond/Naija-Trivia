// The COMPLETE history from the old site, for the "nothing missing" copy: every customer, every booking (past and
// upcoming, any status), every payment, every open studio package purchase, every gift card / free code / printed card,
// and the WooCommerce gift card orders. Input comes from 5-pull-all.cjs (read-only on the old site).
//
// Safe to run again (e.g. once more on launch day): every row has a stable key. On a re-run, upcoming bookings and
// gift card balances follow the old site; past records and anything changed on the new site are left alone.
// Imported orders get random public ids (order pages are opened by id, so they must not be guessable) and are never
// left 'pending', so no payment, email or calendar step can ever run for them.
//
// Usage: node build-full.mjs <folder> <today YYYY-MM-DD>
//   folder: amelia_all.json, woo_orders.json, giftcards_all.json (from 5-pull-all.cjs) and, from the TARGET database,
//   new_services.json, new_events.json, new_avail.json, new_cohorts.json (see README.md). Writes <folder>/import-full.sql.
import { readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

const [dir, today] = process.argv.slice(2);
if (!dir || !/^\d{4}-\d{2}-\d{2}$/.test(today ?? '')) { console.error('usage: node build-full.mjs <folder> <YYYY-MM-DD>'); process.exit(1); }
const load = (f) => JSON.parse(readFileSync(`${dir}/${f}`, 'utf8'));
const A = load('amelia_all.json'), W = load('woo_orders.json'), G = load('giftcards_all.json');
const svcs = load('new_services.json'), evs = load('new_events.json'), avail = load('new_avail.json'), cohortsNow = load('new_cohorts.json');

// ------------------------------------------------------------------ helpers
const q = (v) => (v == null || v === '' ? 'NULL' : `'${String(v).replace(/'/g, "''")}'`);
const cents = (x) => Math.round(Number(x || 0) * 100);
const isEmail = (e) => /^[^\s@<>",;:\\()[\]]+@[^\s@<>",;:\\()[\]]+\.[^\s@<>",;:\\()[\]]{2,}$/.test(e ?? '');
const low = (e) => String(e ?? '').trim().toLowerCase();
const publicId = () => randomBytes(16).toString('base64url');
const addMin = (t, m) => { const [h, mi] = t.split(':').map(Number); const x = h * 60 + mi + m; return `${String(Math.floor(x / 60) % 24).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };
const addDays = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const weekday = (date) => new Date(`${date}T12:00:00Z`).getUTCDay();
const nice = (date) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
// the old site stores local studio time; the new site stores UTC
const TZ = 'America/Winnipeg';
const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
const toUtc = (local) => {
  let s = String(local ?? '').replace(' ', 'T').slice(0, 19);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) s += 'T12:00:00'; // a date alone: midday
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s)) return null;
  const guess = Date.parse(s.length === 16 ? s + ':00Z' : s + 'Z');
  const g = Object.fromEntries(fmt.formatToParts(new Date(guess)).map((p) => [p.type, p.value]));
  const offset = Date.parse(`${g.year}-${g.month}-${g.day}T${g.hour}:${g.minute}:${g.second}Z`) - guess;
  return new Date(guess - offset).toISOString().slice(0, 19) + 'Z';
};
const SVC = (l) => `(SELECT id FROM services WHERE legacy_amelia_id = ${Number(l)})`;
const STAFF = (l) => (l ? `(SELECT s.id FROM staff s, json_each(s.legacy_amelia_ids) j WHERE j.value = ${Number(l)} LIMIT 1)` : 'NULL');
const CUST = (email) => `(SELECT id FROM customers WHERE email = ${q(email)})`;
const ORDER = (key) => `(SELECT id FROM orders WHERE idempotency_key = ${q(key)})`;

const out = [];
const R = { customers: 0, customersNoEmail: [], hiddenServices: [], cohorts: { past: 0, upcoming: 0 }, bookings: { past: 0, upcoming: 0, byStatus: {} }, eventBookings: 0,
  packagePurchases: 0, orders: { booking: 0, package: 0, giftCard: 0 }, payments: { count: 0, total: 0 }, giftCards: {}, ledger: 0, timeFixes: [], skipped: [], notes: [] };
const bump = (o, k) => { o[k] = (o[k] || 0) + 1; };

// ------------------------------------------------------------------ customers (everyone who ever booked, bought or is on file)
const custById = new Map(); const custRows = new Map(); // email -> row
const seen = (email, when) => { const r = custRows.get(email); if (r && when && (!r.created || when < r.created)) r.created = when; };
const addCustomer = (email, name, phone, note, when) => {
  email = low(email); if (!isEmail(email)) return false;
  const r = custRows.get(email) ?? { email, name: '', phone: '', note: '', created: null };
  if (!r.name && name) r.name = String(name).replace(/\s+/g, ' ').trim().slice(0, 120);
  if (!r.phone && phone) r.phone = String(phone).slice(0, 40);
  if (!r.note && note) r.note = String(note).slice(0, 2000);
  custRows.set(email, r); seen(email, when); return true;
};
for (const c of A.customers) {
  const email = low(c.email); const name = `${c.firstName ?? ''} ${c.lastName ?? ''}`;
  // no email on the old site: a placeholder that can never receive mail (".invalid" is reserved), so their bookings are kept
  const usable = isEmail(email) ? email : `old-site-customer-${c.id}@no-email.invalid`;
  if (usable !== email) R.customersNoEmail.push(`customer #${c.id}`);
  custById.set(c.id, usable);
  addCustomer(usable, name, c.phone, [usable !== email ? 'No email address on the old website.' : '', c.note ? `Old website note: ${c.note}` : ''].filter(Boolean).join(' '), null);
}
const payments = A.payments;
for (const p of payments) {
  if (!custById.get(p.customerId) && isEmail(low(p.customerEmail))) custById.set(p.customerId, low(p.customerEmail));
  addCustomer(p.customerEmail, `${p.customerFirstName ?? ''} ${p.customerLastName ?? ''}`, '', '', toUtc(p.created));
}
for (const b of A.eventBookings) addCustomer(b.customer?.email, `${b.customer?.firstName ?? ''} ${b.customer?.lastName ?? ''}`, b.customer?.phone, '', toUtc(b.created));
for (const o of W) addCustomer(o.billing?.email, `${o.billing?.first_name ?? ''} ${o.billing?.last_name ?? ''}`, o.billing?.phone, '', o.date_created_gmt ? o.date_created_gmt + 'Z' : null);
for (const c of G.cards) if (!['amelia_reward', 'printed'].includes(c.send_type)) addCustomer(c.sender_email, c.sender_name, '', '', toUtc(c.created_at));
const emailOf = (customerId, fallback) => custById.get(customerId) ?? (isEmail(low(fallback)) ? low(fallback) : null);
// first activity date per customer (so "customer since" is right)
for (const a of Object.values(A.appointmentDetails)) for (const b of a.bookings ?? []) { const e = emailOf(b.customerId, b.customer?.email); if (e) seen(e, toUtc(b.created)); }
for (const p of A.packageBookings) { const e = emailOf(p.customer?.id); if (e) seen(e, toUtc(p.date)); }
for (const r of custRows.values()) {
  if (!r.name) r.name = r.email.split('@')[0];
  out.push(`INSERT INTO customers (name, email, phone, notes, created_at) VALUES (${q(r.name)}, ${q(r.email)}, ${q(r.phone)}, ${r.note ? q(r.note) : "''"}, COALESCE(${q(r.created)}, strftime('%Y-%m-%dT%H:%M:%SZ','now')))
  ON CONFLICT(email) DO UPDATE SET phone = CASE WHEN COALESCE(customers.phone, '') = '' THEN excluded.phone ELSE customers.phone END,
    notes = CASE WHEN customers.notes = '' THEN excluded.notes ELSE customers.notes END, created_at = MIN(customers.created_at, excluded.created_at);`);
  R.customers++;
}

// ------------------------------------------------------------------ orders + payments (one order per old payment record)
const payByBooking = new Map(payments.filter((p) => p.type !== 'package').map((p) => [`${p.type}:${p.customerBookingId}`, p]));
const payByPackage = new Map(payments.filter((p) => p.type === 'package').map((p) => [p.packageCustomerId, p]));
const GATEWAY = { square: 'card (Square)', onSite: 'at the studio', wc: 'online', stripe: 'card (Stripe)', paypal: 'PayPal' };
const paidNote = (p) => (p ? ` Old-site payment: ${GATEWAY[p.gateway] ?? p.gateway} $${Number(p.amount).toFixed(2)} (${p.status}).` : '');
// Never 'pending' (that would let the checkout finish it again): fully paid → paid, otherwise part_paid (balance due),
// the same way the admin "add a booking" screen records unpaid bookings.
function orderFromPayment(p, { key, kind, description, item, seats, email }) {
  const sum = p.summary ?? {};
  const subtotal = cents(sum.subtotal ?? p.bookedPrice), tax = cents(sum.tax), discount = cents(sum.discount);
  const total = Math.max(0, subtotal + tax - discount);
  const paid = ['paid', 'partiallyPaid'].includes(p.status) ? Math.min(cents(p.amount), total || cents(p.amount)) : 0;
  const status = paid >= total ? 'paid' : 'part_paid';
  const when = toUtc(p.created ?? p.dateTime);
  out.push(`INSERT INTO orders (public_id, customer_id, kind, description, item, seats, status, subtotal_cents, discount_cents, tax_cents, total_cents, due_now_cents, paid_cents, idempotency_key, created_at, paid_at)
  SELECT ${q(publicId())}, cu.id, ${q(kind)}, ${q(description)}, ${q(JSON.stringify(item))}, ${Math.max(1, seats || 1)}, ${q(status)}, ${subtotal}, ${discount}, ${tax}, ${total}, ${total}, ${paid}, ${q(key)}, ${q(when)}, ${paid ? q(when) : 'NULL'}
  FROM customers cu WHERE cu.email = ${q(email)}
  ON CONFLICT(idempotency_key) DO UPDATE SET status = excluded.status, paid_cents = excluded.paid_cents, total_cents = excluded.total_cents, subtotal_cents = excluded.subtotal_cents,
    tax_cents = excluded.tax_cents, discount_cents = excluded.discount_cents, due_now_cents = excluded.due_now_cents
    WHERE orders.refunded_cents = 0 AND orders.status IN ('paid','part_paid');`);
  if (paid > 0) {
    const square = p.gateway === 'square' && p.transactionId;
    // a real Square payment id lets the studio refund an old payment from the new admin, like any other card payment
    out.push(`INSERT INTO payments (order_id, provider, provider_ref, amount_cents, status, created_at)
  SELECT id, ${q(square ? 'square' : p.gateway === 'onSite' ? 'cash' : 'other')}, ${q(square ? p.transactionId : `amelia-pay-${p.id}`)}, ${paid}, 'completed', ${q(when)} FROM orders WHERE idempotency_key = ${q(key)}
  ON CONFLICT(provider_ref) DO UPDATE SET amount_cents = excluded.amount_cents WHERE payments.refunded_cents = 0;`);
    R.payments.count++; R.payments.total += paid;
  }
  return key;
}

// ------------------------------------------------------------------ open studio package purchases
const pkgBookings = new Map(); // packageCustomer id -> dates of sessions booked with it
for (const a of Object.values(A.appointmentDetails)) for (const b of a.bookings ?? []) {
  const pc = b.packageCustomerService?.packageCustomer?.id; if (pc) (pkgBookings.get(pc) ?? pkgBookings.set(pc, []).get(pc)).push(a.bookingStart.slice(0, 10));
}
for (const pk of A.packageBookings) {
  const p = payByPackage.get(pk.id); const email = emailOf(pk.customer?.id, p?.customerEmail);
  if (!email) { R.skipped.push(`package purchase #${pk.id}: customer has no usable email`); continue; }
  const key = `amelia-pk${pk.id}`; const L = Number(pk.package?.id);
  const pay = p ?? { id: `pk${pk.id}`, status: pk.payment?.status, amount: pk.payment?.total ?? 0, summary: { subtotal: pk.payment?.total ?? 0 }, created: pk.date, gateway: 'onSite' };
  orderFromPayment(pay, { key, kind: 'package', description: `${pk.package?.name ?? 'Open studio package'} (old website)`, seats: 1, email,
    item: { legacy: 'amelia', packageCustomerId: pk.id, packageLegacyId: L } });
  R.orders.package++;
  const dates = (pkgBookings.get(pk.id) ?? []).sort();
  const total = Number(pk.package?.total) || null;
  const status = pk.status === 'expired' ? 'expired' : pk.status === 'canceled' ? 'cancelled' : total && dates.length >= total ? 'used' : 'active';
  const expires = pk.expirationDate ? String(pk.expirationDate).slice(0, 10) : null;
  out.push(`INSERT INTO customer_packages (customer_id, package_id, order_id, sessions_total, first_session_date, expires_at, status, created_at)
  SELECT o.customer_id, p.id, o.id, ${total ? total : 'p.sessions'}, ${q(dates[0])}, ${q(expires)}, ${q(status)}, ${q(toUtc(pk.date))}
  FROM orders o, packages p WHERE o.idempotency_key = ${q(key)} AND p.legacy_amelia_id = ${L} AND NOT EXISTS (SELECT 1 FROM customer_packages WHERE order_id = o.id);`);
  out.push(`UPDATE customer_packages SET status = ${q(status)}, expires_at = ${q(expires)}, first_session_date = COALESCE(first_session_date, ${q(dates[0])}) WHERE order_id = ${ORDER(key)} AND status <> 'cancelled';`);
  R.packagePurchases++;
}
const unknownPkgs = [...new Set(A.packageBookings.map((p) => p.package?.id))].filter((id) => !id);
if (unknownPkgs.length) R.skipped.push('package purchases with no package');

// ------------------------------------------------------------------ services that are no longer offered (kept hidden, for the history)
const svcByL = new Map(svcs.map((s) => [s.l, s]));
const apptSvcIds = [...new Set(Object.values(A.appointmentDetails).map((a) => a.serviceId))];
for (const L of apptSvcIds) {
  if (svcByL.has(L)) continue;
  const a = Object.values(A.appointmentDetails).find((x) => x.serviceId === L);
  const name = a?.service?.name ?? payments.find((p) => p.serviceId === L)?.bookableName ?? `Old service #${L}`;
  const tpl = /drop-?in/i.test(name) ? 'drop-in-class' : /open studio/i.test(name) ? 'open-studio-evening' : /wheel/i.test(name) ? 'wheel-throwing-friday-beginner' : 'drop-in-class';
  const slug = `old-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`.slice(0, 60);
  out.push(`INSERT INTO services (slug, name, kind, category, level, price_cents, deposit_percent, duration_minutes, capacity, description, page_slug, image_id, live, sort, legacy_amelia_id)
  SELECT ${q(slug)}, ${q(name)}, kind, category, level, ${cents(a?.service?.price)}, deposit_percent, duration_minutes, capacity, '', page_slug, image_id, 0, 999, ${L}
  FROM services WHERE slug = ${q(tpl)} AND NOT EXISTS (SELECT 1 FROM services WHERE legacy_amelia_id = ${L});`);
  const t = svcs.find((s) => s.slug === tpl);
  svcByL.set(L, { ...t, id: null, slug, name, l: L, hidden: true });
  R.hiddenServices.push(`${name} (not on sale, kept for its ${Object.values(A.appointmentDetails).filter((x) => x.serviceId === L).length} old booking/s)`);
}

// ------------------------------------------------------------------ appointments → class start dates + bookings
const STATUS = { approved: 'confirmed', pending: 'confirmed', canceled: 'cancelled', rejected: 'cancelled', 'no-show': 'no_show', waiting: 'waitlist' };
const keepIds = [];
const appts = Object.values(A.appointmentDetails).sort((a, b) => a.bookingStart.localeCompare(b.bookingStart));
for (const a of appts) {
  const L = a.serviceId; const svc = svcByL.get(L);
  const date = a.bookingStart.slice(0, 10); let time = a.bookingStart.slice(11, 16);
  // The kids class was a drop-in until the 6-week class that starts Jan 23 2027.
  const isClass = ['six_week', 'class'].includes(svc.kind) && !(svc.slug === 'kids-drop-in' && date < '2027-01-23');
  const weeks = !isClass ? 1 : svc.kind === 'six_week' ? 6 : svc.slug === 'hand-building-class' ? 4 : 1;
  // The old system shows some times one hour late (made before the clocks changed on Nov 1 for dates after it).
  if (date >= '2026-11-01') {
    let fixed = time;
    if (isClass) {
      const known = cohortsNow.filter((c) => c.l === L && c.start_date === date).map((c) => c.start_time);
      fixed = known.includes(time) ? time : known.includes(addMin(time, -60)) ? addMin(time, -60)
        : ['wheel-throwing-monday', 'wheel-throwing-tuesday-beginner', 'wheel-throwing-tuesday-intermediate', 'wheel-throwing-thursday-intermediate', 'wheel-throwing-thursday-intermediate-2', 'wheel-throwing-friday-beginner', 'hand-building-class'].includes(svc.slug) && time === '19:00' ? '18:00'
        : svc.slug === 'wheel-throwing-wednesday' && time === '11:00' ? '10:00' : time;
    } else {
      const starts = avail.filter((w) => w.service_id === svc.id && w.weekday === weekday(date)).flatMap((w) => { const r = []; for (let t = w.start_time; addMin(t, svc.d) <= w.end_time && t < w.end_time; t = addMin(t, svc.d)) r.push(t); return r; });
      if (starts.length && !starts.includes(time) && starts.includes(addMin(time, -60))) fixed = addMin(time, -60);
    }
    if (fixed !== time) { R.timeFixes.push(`${svc.name} ${date}: old system says ${time}, copied as ${fixed}`); time = fixed; }
  }
  const end = addMin(time, svc.d);
  const lastDay = addDays(date, (weeks - 1) * 7);
  const upcoming = (isClass ? lastDay : date) >= today;
  const staff = STAFF(a.providerId);
  if (isClass) {
    out.push(`INSERT OR IGNORE INTO cohorts (service_id, start_date, start_time, weeks, capacity, staff_id, status) VALUES (${SVC(L)}, ${q(date)}, ${q(time)}, ${weeks}, ${Number(a.service?.maxCapacity) || svc.c || 7}, ${staff}, ${q(upcoming ? 'open' : 'closed')});`);
    R.cohorts[upcoming ? 'upcoming' : 'past']++;
  }
  const cohortSel = isClass ? `(SELECT id FROM cohorts WHERE service_id = ${SVC(L)} AND start_date = ${q(date)} AND start_time = ${q(time)})` : 'NULL';
  for (const b of a.bookings ?? []) {
    const email = emailOf(b.customerId, b.customer?.email);
    if (!email) { R.skipped.push(`booking #${b.id} (${svc.name} ${date}): customer has no usable email`); continue; }
    const pid = `amelia-b${b.id}`; keepIds.push(pid);
    const status = STATUS[b.status] ?? 'confirmed'; bump(R.bookings.byStatus, status);
    const p = payByBooking.get(`appointment:${b.id}`);
    const pc = b.packageCustomerService?.packageCustomer?.id;
    const orderKey = p ? orderFromPayment(p, { key: `amelia-pay-${p.id}`, kind: isClass ? 'cohort' : 'service', description: `${svc.name} — ${nice(date)} (old website)`,
      item: { legacy: 'amelia', bookingId: b.id }, seats: b.persons, email }) : pc ? `amelia-pk${pc}` : null;
    if (p) R.orders.booking++;
    const notes = `Brought over from the old website (booking #${b.id}).${paidNote(p)}${b.status === 'pending' ? ' It was waiting for approval on the old site.' : ''}${pc ? ' Open studio package session.' : ''}`;
    const created = toUtc(b.created) ?? toUtc(a.bookingStart);
    out.push(`INSERT INTO bookings (public_id, customer_id, order_id, service_id, cohort_id, customer_package_id, staff_id, date, start_time, end_time, seats, status, imported, notes, created_at, cancelled_at)
  SELECT ${q(pid)}, cu.id, ${orderKey ? ORDER(orderKey) : 'NULL'}, ${SVC(L)}, ${cohortSel}, ${pc ? `(SELECT id FROM customer_packages WHERE order_id = ${ORDER(`amelia-pk${pc}`)})` : 'NULL'}, ${staff},
    ${q(date)}, ${q(time)}, ${q(end)}, ${Math.max(1, b.persons || 1)}, ${q(status)}, 1, ${q(notes)}, ${q(created)}, ${status === 'cancelled' ? q(created) : 'NULL'}
  FROM customers cu WHERE cu.email = ${q(email)}
  ON CONFLICT(public_id) DO UPDATE SET order_id = COALESCE(bookings.order_id, excluded.order_id), staff_id = COALESCE(bookings.staff_id, excluded.staff_id),
    customer_package_id = COALESCE(bookings.customer_package_id, excluded.customer_package_id),
    date = CASE WHEN bookings.imported = 1 AND excluded.date >= ${q(today)} AND bookings.status IN ('confirmed','waitlist') THEN excluded.date ELSE bookings.date END,
    start_time = CASE WHEN bookings.imported = 1 AND excluded.date >= ${q(today)} AND bookings.status IN ('confirmed','waitlist') THEN excluded.start_time ELSE bookings.start_time END,
    end_time = CASE WHEN bookings.imported = 1 AND excluded.date >= ${q(today)} AND bookings.status IN ('confirmed','waitlist') THEN excluded.end_time ELSE bookings.end_time END,
    cohort_id = CASE WHEN bookings.imported = 1 AND excluded.date >= ${q(today)} AND bookings.status IN ('confirmed','waitlist') THEN excluded.cohort_id ELSE bookings.cohort_id END,
    seats = CASE WHEN bookings.imported = 1 AND bookings.status IN ('confirmed','waitlist') THEN excluded.seats ELSE bookings.seats END,
    status = CASE WHEN bookings.imported = 1 AND bookings.status IN ('confirmed','waitlist') THEN excluded.status ELSE bookings.status END;`);
    R.bookings[upcoming ? 'upcoming' : 'past']++;
  }
}

// ------------------------------------------------------------------ event bookings (birthday parties, workshops)
const evBy = (slug) => evs.find((e) => e.slug === slug) ?? null;
const evFor = (name) => {
  const n = String(name).toLowerCase();
  const slug = n.includes('christmas') ? 'christmas-pottery-workshop' : n.includes('sunday') ? 'birthday-party-sunday-afternoon' : n.includes('evening') ? 'birthday-party-saturday-evening'
    : n.includes('birthday') ? 'birthday-party-saturday-afternoon' : n.includes('nerikomi') ? 'nerikomi-workshop' : n.includes('advanced') ? 'advanced-throwing-workshop'
    : n.includes('glaze') ? 'glaze-project-season-1' : n.includes('hand building') ? 'hand-building-workshop' : null;
  return slug ? evBy(slug) : null;
};
for (const b of A.eventBookings) {
  const ev = evFor(b.event?.name); const date = String(b.event?.startDate ?? '').slice(0, 10); const email = low(b.customer?.email);
  if (!ev || !date || !isEmail(email)) { R.skipped.push(`event booking #${b.id} (${b.event?.name}) could not be matched`); continue; }
  // after the clocks changed (Nov 1) the old system shows some times an hour off; before that its time is right
  const oldTime = String(b.event?.startTime ?? '').slice(0, 5); const time = date >= '2026-11-01' ? ev.t ?? oldTime : oldTime || ev.t;
  if (oldTime && oldTime !== time) R.timeFixes.push(`${b.event.name} ${date}: old system says ${oldTime}, the website says ${time} — copied as ${time}`);
  const pid = `amelia-e${b.id}`; keepIds.push(pid);
  const status = STATUS[b.status] ?? 'confirmed'; bump(R.bookings.byStatus, status);
  const p = payByBooking.get(`event:${b.id}`);
  const orderKey = p ? orderFromPayment(p, { key: `amelia-pay-${p.id}`, kind: 'event', description: `${b.event.name} — ${nice(date)} (old website)`, item: { legacy: 'amelia', eventBookingId: b.id }, seats: b.persons, email }) : null;
  if (p) R.orders.booking++;
  out.push(`INSERT OR IGNORE INTO event_occurrences (event_id, date, start_time, capacity, status) VALUES (${ev.id}, ${q(date)}, ${q(time)}, ${ev.c}, ${q(date >= today ? 'open' : 'closed')});`);
  const created = toUtc(b.created);
  out.push(`INSERT INTO bookings (public_id, customer_id, order_id, event_occurrence_id, date, start_time, end_time, seats, status, imported, notes, created_at)
  SELECT ${q(pid)}, cu.id, ${orderKey ? ORDER(orderKey) : 'NULL'}, o.id, ${q(date)}, ${q(time)}, ${q(addMin(time, ev.d))}, ${Math.max(1, b.persons || 1)}, ${q(status)}, 1,
    ${q(`Brought over from the old website (event booking #${b.id}).${paidNote(p)}`)}, ${q(created)}
  FROM customers cu, event_occurrences o WHERE cu.email = ${q(email)} AND o.event_id = ${ev.id} AND o.date = ${q(date)} AND o.start_time = ${q(time)}
  ON CONFLICT(public_id) DO UPDATE SET order_id = COALESCE(bookings.order_id, excluded.order_id),
    seats = CASE WHEN bookings.imported = 1 AND bookings.status IN ('confirmed','waitlist') THEN excluded.seats ELSE bookings.seats END,
    status = CASE WHEN bookings.imported = 1 AND bookings.status IN ('confirmed','waitlist') THEN excluded.status ELSE bookings.status END;`);
  R.eventBookings++; R.bookings[date >= today ? 'upcoming' : 'past']++;
}
// workshop dates scheduled on the old site (birthday parties repeat weekly on the new site, so only the one-off ones)
for (const e of A.events ?? []) {
  const start = String(e.periods?.[0]?.periodStart ?? ''); const date = start.slice(0, 10);
  const ev = evFor(e.name); if (!ev || ev.r === 'weekly' || !date || date < today) continue;
  out.push(`INSERT OR IGNORE INTO event_occurrences (event_id, date, start_time, capacity) VALUES (${ev.id}, ${q(date)}, ${q(ev.t ?? start.slice(11, 16))}, ${Number(e.maxCapacity) || ev.c});`);
}
// upcoming bookings copied earlier that are gone from the old site now (cancelled or moved there)
if (keepIds.length) out.push(`UPDATE bookings SET status = 'cancelled', cancelled_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE imported = 1 AND public_id LIKE 'amelia-%' AND status = 'confirmed' AND date >= ${q(today)} AND public_id NOT IN (${keepIds.map(q).join(',')});`);

// ------------------------------------------------------------------ WooCommerce gift card orders
const wooCode = new Map();
for (const o of W) {
  const email = low(o.billing?.email); if (!isEmail(email)) { R.skipped.push(`gift card order #${o.id}: no usable email`); continue; }
  const li = o.line_items?.[0] ?? {}; const meta = Object.fromEntries((li.meta_data ?? []).map((m) => [m.key, m.value]));
  const code = meta['Gift Card Code'] || meta._pbt_generated_gift_card_code || null; if (code) wooCode.set(String(code).toUpperCase(), o);
  const total = cents(o.total); const done = o.status === 'completed';
  const key = `woo-${o.id}`; const when = o.date_created_gmt ? o.date_created_gmt + 'Z' : toUtc(o.date_created); const paidAt = o.date_paid_gmt ? o.date_paid_gmt + 'Z' : when;
  const self = /myself/i.test(meta['Send Type'] ?? '');
  const item = { legacy: 'woocommerce', wooOrderId: o.id, delivery: 'email', recipientName: self ? '' : meta['Recipient Name'] ?? '', recipientEmail: self ? '' : low(meta['Recipient Email']), message: meta['Gift Message'] ?? '' };
  const desc = `Gift card $${Number(o.total).toFixed(2)} (old website order #${o.id})${done ? '' : ` — ${o.status} on the old site, no code was made yet`}`;
  out.push(`INSERT INTO orders (public_id, customer_id, kind, description, item, seats, status, subtotal_cents, total_cents, due_now_cents, paid_cents, idempotency_key, created_at, paid_at)
  SELECT ${q(publicId())}, cu.id, 'gift_card', ${q(desc)}, ${q(JSON.stringify(item))}, 1, ${q(done ? 'paid' : 'part_paid')}, ${total}, ${total}, ${total}, ${done ? total : 0}, ${q(key)}, ${q(when)}, ${done ? q(paidAt) : 'NULL'}
  FROM customers cu WHERE cu.email = ${q(email)}
  ON CONFLICT(idempotency_key) DO UPDATE SET status = excluded.status, paid_cents = excluded.paid_cents, description = excluded.description, paid_at = excluded.paid_at
    WHERE orders.refunded_cents = 0 AND orders.status IN ('paid','part_paid');`);
  if (done && total > 0) {
    const square = /square/i.test(o.payment_method ?? '') && o.transaction_id;
    out.push(`INSERT INTO payments (order_id, provider, provider_ref, amount_cents, status, created_at)
  SELECT id, ${q(square ? 'square' : o.payment_method === 'cod' ? 'cash' : 'other')}, ${q(square ? o.transaction_id : `woo-${o.id}`)}, ${total}, 'completed', ${q(paidAt)} FROM orders WHERE idempotency_key = ${q(key)}
  ON CONFLICT(provider_ref) DO NOTHING;`);
    R.payments.count++; R.payments.total += total;
  }
  if (!done) R.notes.push(`Gift card order #${o.id} ($${o.total}, ${o.status_title ?? o.status}) has no code on the old site — check with the buyer.`);
  R.orders.giftCard++;
}

// ------------------------------------------------------------------ gift cards, free codes and printed cards (every one, any status)
const coupon = new Map(A.coupons.map((c) => [String(c.code).toUpperCase(), c]));
const pkName = new Map((A.entities?.packages ?? []).map((p) => [p.id, p.name]));
const todOfPkgs = (ids) => { const names = ids.map((id) => pkName.get(Number(id)) ?? ''); return names.length && names.every((n) => /\bDay\b/i.test(n)) ? 'morning' : names.length ? 'evening' : null; };
const printedLog = new Map(); for (const [when, , code, note] of G.printed_log ?? []) if (/hand|given|order/i.test(note ?? '')) printedLog.set(String(code).toUpperCase(), { when, note });
const cardCodes = new Set();
const giftSql = (g) => `INSERT INTO gift_cards (code, kind, initial_cents, balance_cents, reward_time_of_day, purchaser_customer_id, recipient_name, recipient_email, message, order_id, expires_at, status, created_at, printed, printed_at, handed_at, handed_to, legacy_ref)
  VALUES (${q(g.code)}, ${q(g.kind)}, ${g.initial}, ${g.balance}, ${q(g.tod)}, ${g.buyer ? CUST(g.buyer) : 'NULL'}, ${q(g.rname)}, ${q(g.remail)}, ${q(g.message)}, ${g.order ? ORDER(g.order) : 'NULL'}, ${q(g.expires)}, ${q(g.status)},
    COALESCE(${q(g.created)}, strftime('%Y-%m-%dT%H:%M:%SZ','now')), ${g.printed ? 1 : 0}, ${q(g.printedAt)}, ${q(g.handedAt)}, ${q(g.handedTo)}, ${q(g.ref)})
  ON CONFLICT(code) DO UPDATE SET balance_cents = excluded.balance_cents, status = excluded.status, initial_cents = MAX(gift_cards.initial_cents, excluded.initial_cents),
    expires_at = CASE WHEN gift_cards.kind = 'reward' THEN excluded.expires_at ELSE NULL END,
    order_id = COALESCE(gift_cards.order_id, excluded.order_id), purchaser_customer_id = COALESCE(gift_cards.purchaser_customer_id, excluded.purchaser_customer_id),
    reward_time_of_day = COALESCE(gift_cards.reward_time_of_day, excluded.reward_time_of_day), printed = MAX(gift_cards.printed, excluded.printed),
    printed_at = COALESCE(gift_cards.printed_at, excluded.printed_at), handed_at = COALESCE(gift_cards.handed_at, excluded.handed_at),
    handed_to = COALESCE(gift_cards.handed_to, excluded.handed_to), legacy_ref = COALESCE(gift_cards.legacy_ref, excluded.legacy_ref)
  WHERE NOT EXISTS (SELECT 1 FROM gift_card_ledger l WHERE l.gift_card_id = gift_cards.id AND l.order_id IS NOT NULL) AND gift_cards.status <> 'void';`;
for (const c of G.cards) {
  const code = String(c.code).toUpperCase(); cardCodes.add(code);
  const cp = coupon.get(code); const reward = c.send_type === 'amelia_reward', printed = c.send_type === 'printed';
  const initial = cents(c.original_amount), balance = cents(c.balance);
  const exp = c.expires_at ? String(c.expires_at).slice(0, 10) : null;
  let status;
  if (reward) status = c.status === 'used' || (cp && Number(cp.used) >= Number(cp.limit)) ? 'used' : exp && exp < today ? 'expired' : 'active';
  else status = ['used', 'expired', 'void'].includes(c.status) ? c.status : balance <= 0 ? 'used' : 'active'; // bought cards never expire
  const woo = Number(c.order_id) > 0 ? W.find((o) => o.id === Number(c.order_id)) : wooCode.get(code);
  const log = printedLog.get(code);
  const g = { code, kind: reward ? 'reward' : printed ? 'manual' : 'purchased', initial: reward ? 0 : initial, balance: reward ? 0 : balance,
    tod: reward ? (c.amelia_packages ? todOfPkgs(String(c.amelia_packages).split(',')) : todOfPkgs((cp?.packageList ?? []).map((p) => p.id))) : null,
    buyer: !reward && !printed && isEmail(low(c.sender_email)) ? low(c.sender_email) : woo && isEmail(low(woo.billing?.email)) ? low(woo.billing.email) : null,
    rname: reward || printed ? null : c.recipient_name, remail: reward || printed ? (isEmail(low(c.recipient_email)) ? low(c.recipient_email) : null) : (isEmail(low(c.recipient_email)) ? low(c.recipient_email) : null),
    message: reward || printed ? null : c.gift_message, order: woo ? `woo-${woo.id}` : null,
    expires: reward && exp ? `${exp}T23:59:59Z` : null, status, created: toUtc(c.created_at),
    printed, printedAt: printed ? toUtc(c.created_at) : null, handedAt: log ? toUtc(log.when) : null, handedTo: log ? `${log.note} (old website)` : null, ref: `old-site-card-${c.id}` };
  out.push(giftSql(g));
  bump(R.giftCards, `${g.kind}${printed ? ' (printed)' : ''} ${status}`);
  if (!reward && balance < initial) {
    out.push(`DELETE FROM gift_card_ledger WHERE reason = 'used on the old website' AND gift_card_id = (SELECT id FROM gift_cards WHERE code = ${q(code)});`);
    out.push(`INSERT INTO gift_card_ledger (gift_card_id, delta_cents, reason, created_at) SELECT id, ${balance - initial}, 'used on the old website', ${q(toUtc(c.updated_at))} FROM gift_cards WHERE code = ${q(code)};`);
    R.ledger++;
  }
  if (reward && status === 'active' && !g.tod) R.notes.push(`Free code ${code.slice(0, 9)}…: can't tell morning from evening — set it in the admin.`);
}
// gift cards sold through WooCommerce whose code is not in the gift card table (the earliest orders)
for (const [code, o] of wooCode) {
  if (cardCodes.has(code)) continue;
  const cp = coupon.get(code); const amount = cents(o.total);
  const left = cp ? (Number(cp.used) >= Number(cp.limit) ? 0 : Math.round(Number(cp.deduction) * 100)) : amount;
  out.push(giftSql({ code, kind: 'purchased', initial: amount, balance: Math.min(left, amount), buyer: low(o.billing?.email), order: `woo-${o.id}`, status: left > 0 ? 'active' : 'used',
    created: o.date_created_gmt ? o.date_created_gmt + 'Z' : null, ref: `old-site-woo-${o.id}` }));
  cardCodes.add(code); bump(R.giftCards, `purchased ${left > 0 ? 'active' : 'used'} (from order only)`);
}
// older free codes that only exist in the booking system (PBT-GBT-…); the "testing…" codes are test codes and are NOT copied
for (const c of A.coupons) {
  const code = String(c.code).toUpperCase(); if (cardCodes.has(code)) continue;
  if (!/^PBT-/.test(code)) { R.notes.push(`Booking-system code "${c.code.slice(0, 8)}…" (${c.discount}% off) is a test code — not copied.`); continue; }
  const exp = c.expirationDate ? String(c.expirationDate).slice(0, 10) : null;
  const status = Number(c.used) >= Number(c.limit) ? 'used' : c.status !== 'visible' ? 'void' : exp && exp < today ? 'expired' : 'active';
  out.push(giftSql({ code, kind: 'reward', initial: 0, balance: 0, tod: todOfPkgs((c.packageList ?? []).map((p) => p.id)), expires: exp ? `${exp}T23:59:59Z` : null, status,
    created: c.startDate ? `${String(c.startDate).slice(0, 10)}T12:00:00Z` : null, ref: `old-site-coupon-${c.id}` }));
  cardCodes.add(code); bump(R.giftCards, `reward ${status} (booking-system code)`);
}

writeFileSync(`${dir}/import-full.sql`, out.join('\n') + '\n');
console.log(JSON.stringify({ ...R, payments: { ...R.payments, total: R.payments.total / 100 }, timeFixes: R.timeFixes.length, timeFixList: R.timeFixes, statements: out.length }, null, 1));
