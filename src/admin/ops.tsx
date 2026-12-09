// Admin: open one booking (notes, attendance, move to another date) and download spreadsheets (CSV).
import type { Hono } from 'hono';
import type { Env } from '../env';
import type { AdminUser } from '../lib/auth';
import { addMinutes, formatDate, formatTime, money, prettyPhone, todayIn } from '../lib/format';
import { eventDates, slotsFor } from '../booking/orders';
import { DATE_RE, TIME_RE } from '../booking/time';
import { audit } from './crud';
import { clientIp, rateLimited } from '../lib/security';
import { securityAlert } from '../lib/watch';
import { requirePassword } from './security';
import { Box, ICONS, Pill, Shell } from './shell';
import { BookingEmails, MAIL_FLASH, emailsFor } from './mail';

type Ctx = { Bindings: Env; Variables: { admin: AdminUser } };
const html = (c: any, node: any, status = 200) => c.html('<!doctype html>' + node, status);
const fd = (d: string) => formatDate(d, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });

type B = {
  id: number; date: string; start_time: string; end_time: string; seats: number; status: string; notes: string; imported: number; created_at: string;
  service_id: number | null; cohort_id: number | null; event_occurrence_id: number | null; customer_package_id: number | null;
  customer: string; email: string; phone: string | null; saved_name: string; saved_phone: string | null; customer_id: number; what: string; event_id: number | null; duration: number; weeks: number | null;
  order_public: string | null; total_cents: number | null; paid_cents: number | null; order_status: string | null; order_id: number | null;
};
const load = (env: Env, id: number) => env.DB.prepare(
  `SELECT b.id, b.order_id, b.date, b.start_time, b.end_time, b.seats, b.status, b.notes, b.imported, b.created_at, b.service_id, b.cohort_id, b.event_occurrence_id, b.customer_package_id,
          COALESCE(o.contact_name, cu.name) customer, cu.email, COALESCE(o.contact_phone, cu.phone) phone, cu.name saved_name, cu.phone saved_phone, cu.id customer_id, COALESCE(s.name, e.name, 'Booking') what, e.id event_id, COALESCE(s.duration_minutes, e.duration_minutes, 120) duration, c.weeks,
          o.public_id order_public, o.total_cents, o.paid_cents, o.status order_status
     FROM bookings b JOIN customers cu ON cu.id = b.customer_id LEFT JOIN services s ON s.id = b.service_id LEFT JOIN cohorts c ON c.id = b.cohort_id
     LEFT JOIN event_occurrences eo ON eo.id = b.event_occurrence_id LEFT JOIN events e ON e.id = eo.event_id LEFT JOIN orders o ON o.id = b.order_id WHERE b.id = ?`).bind(id).first<B>();

export function registerOps(admin: Hono<Ctx>) {
  // ================================================================ one booking
  async function bookingPage(c: any, id: number, error?: string, status = 200) {
    const env: Env = c.env;
    const b = await load(env, id);
    if (!b) return c.redirect('/admin/bookings');
    const today = todayIn(env.TIMEZONE);
    const movable = b.status === 'confirmed';
    const cohorts = movable && b.cohort_id ? (await env.DB.prepare(
      `SELECT c.id, s.name, c.start_date, c.start_time, c.capacity - COALESCE((SELECT SUM(seats) FROM bookings x WHERE x.cohort_id = c.id AND x.status IN ('held','confirmed','attended')), 0) AS "left"
         FROM cohorts c JOIN services s ON s.id = c.service_id WHERE c.status = 'open' AND c.start_date >= ? AND c.id <> ? ORDER BY c.start_date, c.start_time`).bind(today, b.cohort_id).all<{ id: number; name: string; start_date: string; start_time: string; left: number }>()).results : [];
    const dates = movable && b.event_id ? await eventDates(env, b.event_id) : [];
    const mails = await emailsFor(env, b.id, b.order_id);
    const codes = (await env.DB.prepare("SELECT COUNT(*) n FROM gift_cards WHERE kind = 'reward' AND reward_source_booking_id = ?").bind(b.id).first<{ n: number }>())?.n ?? 0;
    const tone = b.status === 'confirmed' || b.status === 'attended' ? 'green' : b.status === 'cancelled' || b.status === 'no_show' ? 'red' : 'amber';
    return html(c, (
      <Shell title={`Booking #${b.id}`} user={c.get('admin')} active="bookings" flash={c.req.query('done') ? 'Saved.' : MAIL_FLASH[c.req.query('mail') ?? '']}>
        <p class="wpa-back"><a href="/admin/bookings">← All bookings</a></p>
        {error && <div class="wpa-notice is-error"><p>{error}</p></div>}
        <Box title="Details">
          <table class="wpa-form-table"><tbody>
            <tr><th>Customer</th><td><strong>{b.customer}</strong><br /><a href={`mailto:${b.email}`}>{b.email}</a>{b.phone && <> · {prettyPhone(b.phone)}</>}
              {(b.customer.trim().toLowerCase() !== b.saved_name.trim().toLowerCase() || (b.phone ?? '') !== (b.saved_phone ?? '')) && <p class="wpa-muted wpa-booked-as">Booked under this name{b.phone !== b.saved_phone ? ' and phone' : ''}. The saved customer is <a href={`/admin/customers/${b.customer_id}`}>{b.saved_name}{b.saved_phone ? ` · ${prettyPhone(b.saved_phone)}` : ''}</a>.</p>}</td></tr>
            <tr><th>What</th><td>{b.what}{b.weeks && b.weeks > 1 ? ` — ${b.weeks} weeks` : ''}{b.customer_package_id ? ' (open studio package session)' : ''}</td></tr>
            <tr><th>When</th><td>{fd(b.date)}, {formatTime(b.start_time)} – {formatTime(b.end_time)}</td></tr>
            <tr><th>People</th><td>{b.seats}</td></tr>
            <tr><th>Status</th><td><Pill tone={tone}>{b.status.replace('_', ' ')}</Pill>{b.imported ? ' · brought over from the old website' : ''}</td></tr>
            {b.total_cents != null && <tr><th>Payment</th><td>Total {money(b.total_cents)} · paid {money(b.paid_cents ?? 0)}{(b.paid_cents ?? 0) < b.total_cents ? ` · ${money(b.total_cents - (b.paid_cents ?? 0))} still to pay` : ''}{c.get('admin').role === 'owner' && <> — <a href="/admin/payments">Payments</a></>}{b.order_public && <> · <a href={`/order/${b.order_public}`} target="_blank" rel="noopener">Customer’s booking page ↗</a></>}</td></tr>}
          </tbody></table>
        </Box>
        <form method="post" action={`/admin/bookings/${b.id}`} class="wpa-edit-main">
          <input type="hidden" name="do" value="notes" />
          <Box title="Notes and attendance">
            <table class="wpa-form-table"><tbody>
              <tr><th><label for="bn">Notes</label></th><td><textarea id="bn" name="notes" rows={3} maxlength={2000}>{b.notes}</textarea><p class="description">Only studio staff see this.</p></td></tr>
              {['confirmed', 'attended', 'no_show'].includes(b.status) && (
                <tr><th><label for="bs">Attendance</label></th><td><select id="bs" name="status">
                  <option value="confirmed" selected={b.status === 'confirmed'}>Booked</option><option value="attended" selected={b.status === 'attended'}>Came</option><option value="no_show" selected={b.status === 'no_show'}>Did not come</option>
                </select></td></tr>
              )}
            </tbody></table>
            <p><button class="wpa-btn-primary">Save</button></p>
          </Box>
        </form>
        {movable && (
          <form method="post" action={`/admin/bookings/${b.id}`} class="wpa-edit-main" data-confirm="Move this booking?">
            <input type="hidden" name="do" value="move" />
            <Box title="Move to another date">
              <table class="wpa-form-table"><tbody>
                {b.cohort_id ? (
                  <tr><th><label for="mc">New class</label></th><td><select id="mc" name="cohort"><option value="">— Choose —</option>
                    {cohorts.map((x) => <option value={String(x.id)} disabled={x.left < b.seats}>{x.name} — starts {fd(x.start_date)} {formatTime(x.start_time)} ({x.left > 0 ? `${x.left} left` : 'full'})</option>)}</select></td></tr>
                ) : b.event_id ? (
                  <tr><th><label for="me">New date</label></th><td><select id="me" name="when"><option value="">— Choose —</option>
                    {dates.map((x) => <option value={`${x.date} ${x.time}`} disabled={x.left < b.seats}>{fd(x.date)} {formatTime(x.time)} ({x.left > 0 ? `${x.left} left` : 'full'})</option>)}</select></td></tr>
                ) : (
                  <>
                    <tr><th><label for="md">New date</label></th><td><input type="date" id="md" name="date" min={today} /></td></tr>
                    <tr><th><label for="mt">New time</label></th><td><input type="time" id="mt" name="time" /><p class="description">Must be one of this service’s weekly times with space left.</p></td></tr>
                  </>
                )}
                <tr><th>Customer</th><td><label class="wpa-check"><input type="checkbox" name="notify" checked /> Email the customer the new date</label></td></tr>
              </tbody></table>
              <p><button class="wpa-btn-secondary">Move booking</button></p>
            </Box>
          </form>
        )}
        <BookingEmails rows={mails} bookingId={b.id} canConfirm={['confirmed', 'attended'].includes(b.status)} />
        {['confirmed', 'waitlist'].includes(b.status) && (codes > 0
          ? <p><a class="link-delete" href={`/admin/bookings/${b.id}/cancel`}>Cancel this booking</a></p>
          : <form method="post" action={`/admin/bookings/${b.id}/cancel`} data-confirm="Cancel this booking and free the seat? (Refunds are done separately in Finance → Payments.)"><p><button class="link-delete">Cancel this booking</button></p></form>
        )}
      </Shell>
    ), status);
  }
  admin.get('/bookings/:id{[0-9]+}', (c) => bookingPage(c, Number(c.req.param('id'))));
  admin.post('/bookings/:id{[0-9]+}', async (c) => {
    const env = c.env;
    const id = Number(c.req.param('id'));
    const b = await load(env, id);
    if (!b) return c.redirect('/admin/bookings');
    const f = await c.req.parseBody();
    const str = (k: string) => (typeof f[k] === 'string' ? (f[k] as string).trim() : '');
    if (str('do') === 'notes') {
      const status = ['confirmed', 'attended', 'no_show'].includes(str('status')) && ['confirmed', 'attended', 'no_show'].includes(b.status) ? str('status') : b.status;
      await env.DB.prepare('UPDATE bookings SET notes = ?, status = ? WHERE id = ?').bind(str('notes').slice(0, 2000), status, id).run();
      await audit(c, 'update', 'booking', id, { status });
      return c.redirect(`/admin/bookings/${id}?done=1`);
    }
    if (str('do') !== 'move' || b.status !== 'confirmed') return c.redirect(`/admin/bookings/${id}`);
    const today = todayIn(env.TIMEZONE);
    let moved: { date: string; time: string } | null = null;
    if (b.cohort_id) {
      const co = await env.DB.prepare(
        `SELECT c.id, c.service_id, c.start_date, c.start_time, s.duration_minutes d, c.capacity - COALESCE((SELECT SUM(seats) FROM bookings x WHERE x.cohort_id = c.id AND x.status IN ('held','confirmed','attended')), 0) AS "left"
           FROM cohorts c JOIN services s ON s.id = c.service_id WHERE c.id = ? AND c.status = 'open' AND c.start_date >= ?`).bind(Number(str('cohort')), today).first<{ id: number; service_id: number; start_date: string; start_time: string; d: number; left: number }>();
      if (!co) return bookingPage(c, id, 'Choose the class to move to.', 400);
      if (co.left < b.seats) return bookingPage(c, id, 'That class does not have enough space.', 400);
      // one statement, so two moves at once can never overfill the class
      const ok = await env.DB.prepare(
        `UPDATE bookings SET cohort_id = ?1, service_id = ?2, date = ?3, start_time = ?4, end_time = ?5 WHERE id = ?6 AND status = 'confirmed'
            AND (SELECT c.capacity - COALESCE((SELECT SUM(seats) FROM bookings x WHERE x.cohort_id = c.id AND x.status IN ('held','confirmed','attended')), 0) FROM cohorts c WHERE c.id = ?1) >= ?7 RETURNING id`)
        .bind(co.id, co.service_id, co.start_date, co.start_time, addMinutes(co.start_time, co.d), id, b.seats).first();
      if (!ok) return bookingPage(c, id, 'That class has just filled up.', 409);
      moved = { date: co.start_date, time: co.start_time };
    } else if (b.event_id) {
      const [date, time] = str('when').split(' ');
      const d = (await eventDates(env, b.event_id)).find((x) => x.date === date && x.time === time);
      if (!d) return bookingPage(c, id, 'Choose one of the listed dates.', 400);
      if (d.left < b.seats) return bookingPage(c, id, 'That date does not have enough space.', 400);
      const ev = await env.DB.prepare('SELECT capacity FROM events WHERE id = ?').bind(b.event_id).first<{ capacity: number }>();
      await env.DB.prepare('INSERT OR IGNORE INTO event_occurrences (event_id, date, start_time, capacity) VALUES (?, ?, ?, ?)').bind(b.event_id, date, time, ev!.capacity).run();
      await env.DB.prepare("UPDATE bookings SET event_occurrence_id = (SELECT id FROM event_occurrences WHERE event_id = ? AND date = ? AND start_time = ?), date = ?, start_time = ?, end_time = ? WHERE id = ? AND status = 'confirmed'")
        .bind(b.event_id, date, time, date, time, addMinutes(time, b.duration), id).run();
      moved = { date, time };
    } else if (b.service_id) {
      const date = str('date'); const time = str('time');
      if (!DATE_RE.test(date) || !TIME_RE.test(time) || date < today) return bookingPage(c, id, 'Enter the new date and time.', 400);
      const slots = await slotsFor(env, b.service_id, date);
      const slot = slots.find((x) => x.time === time);
      if (!slot) return bookingPage(c, id, slots.length ? `That is not one of this service’s times on ${fd(date)}. Times that day: ${slots.map((x) => formatTime(x.time)).join(', ')}.` : `Nothing can be booked for this service on ${fd(date)} (not a weekly day, or the studio is closed).`, 400);
      if (slot.left < b.seats) return bookingPage(c, id, 'That time is full.', 400);
      await env.DB.prepare("UPDATE bookings SET date = ?, start_time = ?, end_time = ? WHERE id = ? AND status = 'confirmed'").bind(date, time, slot.end, id).run();
      moved = { date, time };
    }
    if (!moved) return c.redirect(`/admin/bookings/${id}`);
    const stamp = Date.now();
    const stmts = [env.DB.prepare("INSERT OR IGNORE INTO outbox (kind, dedupe_key, payload) VALUES ('gcal_upsert', ?, ?)").bind(`gcal-move:${id}:${stamp}`, JSON.stringify({ bookingId: id }))];
    if (f.notify === 'on') stmts.push(env.DB.prepare("INSERT OR IGNORE INTO outbox (kind, dedupe_key, payload) VALUES ('email', ?, ?)").bind(`moved:${id}:${stamp}`, JSON.stringify({ template: 'booking.rescheduled', bookingId: id })));
    await env.DB.batch(stmts);
    await audit(c, 'move', 'booking', id, { from: `${b.date} ${b.start_time}`, to: `${moved.date} ${moved.time}` });
    return c.redirect(`/admin/bookings/${id}?done=1`);
  });

  // ================================================================ spreadsheets (CSV) — owner only
  const cell = (v: unknown) => {
    let s = v == null ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // never let a spreadsheet run a cell as a formula
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const EXPORTS: Record<string, { title: string; cols: string[]; sql: string; money?: string[] }> = {
    bookings: { title: 'Bookings', cols: ['id', 'date', 'start_time', 'end_time', 'what', 'type', 'people', 'status', 'customer', 'email', 'phone', 'order_total', 'order_paid', 'notes', 'booked_on'], money: ['order_total', 'order_paid'],
      sql: `SELECT b.id, b.date, b.start_time, b.end_time, COALESCE(s.name, e.name) what,
              CASE WHEN b.cohort_id IS NOT NULL THEN 'Class' WHEN b.event_occurrence_id IS NOT NULL THEN 'Event' WHEN b.customer_package_id IS NOT NULL THEN 'Package' ELSE 'Single' END type,
              b.seats people, b.status, cu.name customer, cu.email, cu.phone, o.total_cents order_total, o.paid_cents order_paid, b.notes, b.created_at booked_on
            FROM bookings b JOIN customers cu ON cu.id = b.customer_id LEFT JOIN services s ON s.id = b.service_id LEFT JOIN event_occurrences eo ON eo.id = b.event_occurrence_id
            LEFT JOIN events e ON e.id = eo.event_id LEFT JOIN orders o ON o.id = b.order_id WHERE b.status <> 'held' ORDER BY b.date DESC, b.start_time LIMIT 20000` },
    customers: { title: 'Customers', cols: ['id', 'name', 'email', 'phone', 'bookings', 'customer_since', 'notes'],
      sql: `SELECT cu.id, cu.name, cu.email, cu.phone, (SELECT COUNT(*) FROM bookings b WHERE b.customer_id = cu.id AND b.status IN ('confirmed','attended')) bookings, cu.created_at customer_since, cu.notes FROM customers cu ORDER BY cu.name LIMIT 20000` },
    payments: { title: 'Payments', cols: ['id', 'date', 'customer', 'email', 'for', 'method', 'amount', 'refunded', 'status', 'square_id'], money: ['amount', 'refunded'],
      sql: `SELECT p.id, p.created_at date, cu.name customer, cu.email, o.description 'for', p.provider method, p.amount_cents amount, p.refunded_cents refunded, p.status, p.provider_ref square_id
            FROM payments p JOIN orders o ON o.id = p.order_id JOIN customers cu ON cu.id = o.customer_id ORDER BY p.id DESC LIMIT 20000` },
    'gift-cards': { title: 'Gift cards', cols: ['code', 'type', 'original', 'balance', 'status', 'recipient', 'recipient_email', 'expires', 'created'], money: ['original', 'balance'],
      sql: `SELECT code, CASE kind WHEN 'reward' THEN 'free studio code (' || COALESCE(reward_time_of_day, '') || ')' ELSE 'gift card' END type, initial_cents original, balance_cents balance, status, recipient_name recipient, recipient_email, expires_at expires, created_at created FROM gift_cards ORDER BY id DESC LIMIT 20000` },
  };
  const EXPORT_ICON: Record<string, string> = { bookings: 'bookings', customers: 'customers', payments: 'money', 'gift-cards': 'gift' };
  const EXPORT_NOTE: Record<string, string> = {
    bookings: 'Every booking: date, time, class or event, people, customer and what they paid.',
    customers: 'Names, emails and phone numbers, and how many times each person booked.',
    payments: 'Every payment with its date, customer, method, amount and any refund. Handy for your accountant.',
    'gift-cards': 'All gift cards and free studio codes, with what is left on each and its status.',
  };
  admin.get('/export', async (c) => {
    if (c.get('admin').role !== 'owner') return html(c, <Shell title="Owner only" user={c.get('admin')} active="dashboard"><div class="wpa-notice is-error"><p>Only the studio owner can download spreadsheets.</p></div></Shell>, 403);
    const need = await requirePassword(c, '/admin/export'); if (need) return need;
    return html(c, (
      <Shell title="Download spreadsheets" user={c.get('admin')} active="export">
        <p class="wpa-intro">Download your data as a spreadsheet (CSV) — it opens in Excel, Numbers and Google Sheets. Useful for your accountant or for mailing lists. These files contain customers’ personal details: keep them safe.</p>
        <div class="wpa-dl">{Object.entries(EXPORTS).map(([k, e]) => (
          <a class="wpa-dl-card" href={`/admin/export/${k}`}>
            <span class="wpa-dl-ico" aria-hidden="true">{ICONS[EXPORT_ICON[k]]}</span>
            <span class="wpa-dl-txt"><strong>{e.title}</strong><span>{EXPORT_NOTE[k]}</span></span>
            <span class="wpa-dl-btn">{ICONS.down}<span>{k}.csv</span></span>
          </a>
        ))}</div>
      </Shell>
    ));
  });
  admin.get('/export/:kind{bookings|customers|payments|gift-cards}', async (c) => {
    if (c.get('admin').role !== 'owner') return c.text('Only the studio owner can download spreadsheets.', 403);
    const me = c.get('admin');
    const need = await requirePassword(c, `/admin/export/${c.req.param('kind')}`); if (need) return need;
    // a normal day needs a handful; many downloads in an hour look like someone copying the customer list
    if (await rateLimited(c.env, `export:${me.id}`, 20, 3600)) return c.text('Too many downloads in the last hour. Please wait a while.', 429);
    const e = EXPORTS[c.req.param('kind')];
    const { results } = await c.env.DB.prepare(e.sql).all<Record<string, unknown>>();
    const lines = [e.cols.join(','), ...results.map((r) => e.cols.map((k) => cell(e.money?.includes(k) && r[k] != null ? (Number(r[k]) / 100).toFixed(2) : r[k])).join(','))];
    await audit(c, 'export', c.req.param('kind'), '', { rows: results.length });
    await securityAlert(c.env, 'owners', `${e.title} spreadsheet downloaded`,
      `${me.name} (${me.email}) downloaded the ${e.title.toLowerCase()} spreadsheet (${results.length} rows) from internet address ${clientIp(c.req.raw)}. These files contain customers’ personal details. If this was not expected, check Settings → Activity log.`);
    return c.body('﻿' + lines.join('\r\n') + '\r\n', 200, {
      'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="pottery-${c.req.param('kind')}-${todayIn(c.env.TIMEZONE)}.csv"`, 'Cache-Control': 'no-store',
    });
  });
}
