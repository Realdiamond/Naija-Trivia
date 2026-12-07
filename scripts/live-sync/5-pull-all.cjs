// READ ONLY: the complete history from the old site, for the "nothing missing" copy.
// GET requests only (Amelia API + WooCommerce REST + the admin-only gift card export of snippet 47).
// Writes amelia_all.json, woo_orders.json, giftcards_all.json next to this file (git-ignored; delete after use).
const {open} = require('./api.cjs');
const {request} = require('playwright');
const fs = require('fs');
const FROM = '2025-01-01', TO = '2028-12-31';

(async () => {
  const a = await open();
  const out = {};
  const pages = async (call, key, limit = 100) => {
    const all = []; let total = null;
    for (let p = 1; p <= 200; p++) {
      const r = await a.get(`${call}&page=${p}&limit=${limit}`);
      if (r.status !== 200 || !r.data) { console.log('  stop', call, p, r.status, r.message); break; }
      const rows = r.data[key] || [];
      total = r.data.filteredCount ?? r.data.totalCount ?? r.data.count ?? total;
      all.push(...rows);
      if (!rows.length || (total != null && all.length >= total) || rows.length < Math.min(limit, 10)) break;
    }
    return {rows: all, total};
  };
  let r = await pages(`/bookings/appointments&dates=${FROM},${TO}`, 'appointments'); out.appointments = r.rows; console.log('appointments', r.rows.length, 'of', r.total);
  r = await pages(`/bookings/events&dates=${FROM},${TO}`, 'bookings'); out.eventBookings = r.rows; console.log('event bookings', r.rows.length, 'of', r.total);
  r = await pages(`/bookings/packages`, 'packageBookings'); out.packageBookings = r.rows; console.log('package purchases', r.rows.length, 'of', r.total);
  r = await pages(`/users/customers`, 'users'); out.customers = r.rows; console.log('customers', r.rows.length, 'of', r.total);
  r = await pages(`/coupons`, 'coupons'); out.coupons = r.rows; console.log('coupons', r.rows.length, 'of', r.total);
  r = await pages(`/events&dates=${FROM},${TO}`, 'events'); out.events = r.rows; console.log('events', r.rows.length, 'of', r.total);
  r = await pages(`/payments&dates=${FROM},${TO}`, 'payments'); out.payments = r.rows; console.log('payments', r.rows.length, 'of', r.total);
  const e = await a.get('/entities&types=services,packages,employees,categories,locations'); out.entities = e.data;

  // Full details of every appointment (people count, every payment).
  out.appointmentDetails = {}; let n = 0;
  for (const ap of out.appointments) {
    const d = await a.get('/appointments/' + ap.id);
    if (d.status === 200 && d.data && d.data.appointment) { out.appointmentDetails[ap.id] = d.data.appointment; n++; }
    else console.log('  detail fail', ap.id, d.status);
  }
  console.log('appointment details', n, 'of', out.appointments.length);
  out.eventDetails = {};
  for (const ev of out.events) {
    const d = await a.get('/events/' + ev.id);
    if (d.status === 200 && d.data && d.data.event) out.eventDetails[ev.id] = d.data.event;
  }
  console.log('event details', Object.keys(out.eventDetails).length);
  fs.writeFileSync(__dirname + '/amelia_all.json', JSON.stringify(out));
  await a.close();

  // WooCommerce orders (gift card purchases) + gift card table export, signed in as the admin session.
  const c = await request.newContext({storageState: __dirname + '/state.json'});
  const page = await (await c.get('https://potterybytolu.com/wp-admin/admin.php?page=pbt-printed-cards')).text();
  const restNonce = (page.match(/wpApiSettings\s*=\s*\{[^}]*"nonce":"([a-f0-9]+)"/) || page.match(/"nonce":"([a-f0-9]{10})"/) || [])[1];
  const orders = [];
  for (let p = 1; p <= 100; p++) {
    const res = await c.get(`https://potterybytolu.com/wp-json/wc/v3/orders?per_page=100&page=${p}&status=any&orderby=id&order=asc`, {headers: {'X-WP-Nonce': restNonce || ''}});
    if (res.status() !== 200) { console.log('  orders stop', p, res.status()); break; }
    const rows = await res.json(); orders.push(...rows); if (rows.length < 100) break;
  }
  fs.writeFileSync(__dirname + '/woo_orders.json', JSON.stringify(orders));
  console.log('woo orders', orders.length);
  const exp = (page.match(/data-pbt-pgc-export="([^"]+)"/) || [])[1];
  if (exp) {
    const res = await c.get(exp.replace(/&amp;/g, '&'));
    const j = await res.json();
    fs.writeFileSync(__dirname + '/giftcards_all.json', JSON.stringify(j));
    console.log('gift cards (all statuses)', (j.cards || []).length, '| redemptions', (j.redemptions || []).length);
  } else console.log('gift card export link not found');
  await c.dispose();

  const by = (rows, f) => rows.reduce((m, x) => { const k = f(x); m[k] = (m[k] || 0) + 1; return m; }, {});
  console.log('appointment statuses', by(out.appointments, x => x.status));
  const starts = out.appointments.map(x => x.bookingStart || x.bookingStartDateTime).filter(Boolean).sort();
  console.log('first/last appointment', starts[0], starts[starts.length - 1]);
})().catch(e => { console.error(e); process.exit(1); });
