// Delivers queued emails and calendar updates (outbox rows written in the same step as the booking).
// Each row is "leased" before work starts so overlapping runs never send twice; failures retry with backoff.
import type { Env } from '../env';
import { addDays, classWeeks, formatDate, formatTime, money, todayIn } from '../lib/format';
import { loadDaysOff, shiftClassWeeks } from '../lib/daysoff';
import { zonedToUtc } from '../booking/time';
import { buildIcs, buildMime, isEmail, type Mail } from './mime';
import { Disconnected, connections, deleteEvent as gDelete, oauthReady, upsertEvent as gUpsert, type Connection } from './gconnect';
import { smtpSend } from './smtp';
import { deleteEvent, gcalReady, upsertEvent } from './gcal';
import { emailReady, mailLogin, smtpServer } from './mailbox';
import { siteLog } from '../lib/sitelog';

export { emailReady };

type Studio = { name: string; short_name: string; email: string; phone: string; address: { line1: string; city: string; region: string } };
async function studioSettings(env: Env) {
  const { results } = await env.DB.prepare("SELECT key, value FROM settings WHERE key IN ('studio','email')").all<{ key: string; value: string }>();
  const s = Object.fromEntries(results.map((r) => [r.key, JSON.parse(r.value)]));
  return { studio: s.studio as Studio, email: (s.email ?? {}) as { from_name?: string; from_address?: string; smtp_host?: string; smtp_port?: number; bcc?: string } };
}

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]!));
const site = (env: Env) => env.PUBLIC_URL || env.SITE_URL;

// ------------------------------------------------------------------ booking context
type BookingCtx = {
  bookingId: number; orderPublic: string | null; customer: { name: string; first: string; email: string }; what: string; isEvent: boolean; serviceId: number | null; staffId: number | null;
  date: string; start: string; end: string; weeks: number; seats: number; staff: string | null; total: number | null; paid: number | null;
  codes: { code: string; tod: string; expires_at: string }[]; packageName: string | null; cohortId: number | null;
  /** every session of the order (a 4-hour or Access package books several at once); one entry otherwise */
  sessions: { date: string; start: string }[];
};
async function bookingCtx(env: Env, by: { orderId?: number; bookingId?: number }): Promise<BookingCtx | null> {
  const b = await env.DB.prepare(
    `SELECT b.id, b.date, b.start_time, b.end_time, b.seats, b.service_id, b.staff_id, b.order_id, b.cohort_id, c.weeks, COALESCE(o.contact_name, cu.name) name, o.contact_first first_name, cu.email, st.name staff,
            COALESCE(s.name, e.name) what, e.id event_id, o.public_id, o.total_cents, o.paid_cents, p.name package_name
       FROM bookings b JOIN customers cu ON cu.id = b.customer_id LEFT JOIN services s ON s.id = b.service_id LEFT JOIN cohorts c ON c.id = b.cohort_id
       LEFT JOIN event_occurrences eo ON eo.id = b.event_occurrence_id LEFT JOIN events e ON e.id = eo.event_id LEFT JOIN staff st ON st.id = b.staff_id
       LEFT JOIN orders o ON o.id = b.order_id LEFT JOIN customer_packages cp ON cp.id = b.customer_package_id LEFT JOIN packages p ON p.id = cp.package_id
      WHERE ${by.bookingId ? 'b.id = ?' : 'b.order_id = ?'} ORDER BY b.id LIMIT 1`,
  ).bind(by.bookingId ?? by.orderId).first<any>();
  if (!b) return null;
  // a package order books all its sessions together: list them all (one booking looked up alone: just that one)
  const sessions = by.orderId && b.package_name
    ? (await env.DB.prepare("SELECT date, start_time start FROM bookings WHERE order_id = ? AND status IN ('confirmed','held','attended') ORDER BY date, start_time").bind(by.orderId).all<{ date: string; start: string }>()).results
    : [];
  const codes = (await env.DB.prepare("SELECT code, reward_time_of_day tod, expires_at FROM gift_cards WHERE kind = 'reward' AND reward_source_booking_id = ? AND status <> 'void'").bind(b.id).all<{ code: string; tod: string; expires_at: string }>()).results;
  return {
    bookingId: b.id, orderPublic: b.public_id, customer: { name: b.name, first: b.first_name || b.name.split(' ')[0], email: b.email }, what: b.package_name ? `${b.package_name} — session` : b.what, isEvent: !!b.event_id,
    serviceId: b.service_id, staffId: b.staff_id ?? null, date: b.date, start: b.start_time, end: b.end_time, weeks: b.weeks ?? 1, seats: b.seats, staff: b.staff,
    total: b.total_cents, paid: b.paid_cents, codes, packageName: b.package_name, cohortId: b.cohort_id,
    sessions: sessions.length ? sessions : [{ date: b.date, start: b.start_time }],
  };
}

/** Class dates with days off applied (a week on a day off moves a week later); plain dates when not given. */
async function shiftedWeeks(env: Env, ctx: BookingCtx): Promise<{ week: number; date: string }[] | undefined> {
  if (ctx.weeks <= 1 || !ctx.cohortId) return undefined;
  return shiftClassWeeks(ctx.date, ctx.weeks, await loadDaysOff(env), ctx.start, ctx.end,
    { serviceId: ctx.serviceId, staffIds: ctx.staffId != null ? [ctx.staffId] : [] }).weeks;
}

function placeholders(ctx: BookingCtx, st: Studio, env: Env, shifted?: { week: number; date: string }[]): Record<string, string> {
  const d = formatDate(ctx.date, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  const list = (tod: string) => ctx.codes.filter((x) => x.tod === tod).map((x) => `<strong>${esc(x.code)}</strong>`).join('<br>') || '—';
  const expires = ctx.codes[0] ? formatDate(ctx.codes[0].expires_at.slice(0, 10), { month: 'long', day: 'numeric' }) : '';
  const addr = `${st.address.line1}, ${st.address.city}, ${st.address.region}`;
  const when = (x: { date: string; start: string }) => `${formatDate(x.date, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}, ${formatTime(x.start)}`;
  const dateTime = ctx.sessions.length > 1 ? ctx.sessions.map(when).join(' and ') : `${d}, ${formatTime(ctx.start)}`;
  return {
    customer_full_name: esc(ctx.customer.name), customer_first_name: esc(ctx.customer.first), customer_email: esc(ctx.customer.email),
    service_name: esc(ctx.what), event_name: esc(ctx.what), package_name: esc(ctx.packageName ?? ctx.what), company_name: esc(st.name), company_phone: esc(st.phone), company_email: esc(st.email),
    location_address: esc(addr), event_location: esc(addr), employee_full_name: esc(ctx.staff ?? 'Tolu'),
    appointment_date: esc(d), appointment_start_time: esc(formatTime(ctx.start)), appointment_end_time: esc(formatTime(ctx.end)), appointment_date_time: esc(dateTime),
    event_start_date: esc(d), event_start_time: esc(formatTime(ctx.start)), event_end_time: esc(formatTime(ctx.end)), event_period_date: esc(d), event_period_date_time: esc(`${d}, ${formatTime(ctx.start)}`),
    booked_persons: String(ctx.seats), appointment_price: ctx.total != null ? esc(money(ctx.total)) : '', booking_price: ctx.total != null ? esc(money(ctx.total)) : '',
    giftcodes_morning: list('morning'), giftcodes_evening: list('evening'), giftcodes_expiry: esc(expires),
    booking_link: ctx.orderPublic ? `${site(env)}/order/${ctx.orderPublic}` : site(env),
    class_dates: ctx.weeks > 1 ? (shifted ?? classWeeks(ctx.date, ctx.weeks)).map((w) => `Week ${w.week}: <strong>${esc(formatDate(w.date, { month: 'short', day: 'numeric' }))}</strong>`).join('<br>') : '',
    location_name: esc(st.name), event_start_date_time: esc(`${d}, ${formatTime(ctx.start)}`),
    appointment_approve_url: ctx.cohortId ? `${site(env)}/book/cohort/${ctx.cohortId}` : `${site(env)}/classes`,
    package_appointments_details: ctx.sessions.map((x, i) => `${ctx.sessions.length > 1 ? `Session ${i + 1}: ` : ''}<strong>${esc(when(x))}</strong>`).join('<br>'),
  };
}
/** Subjects are plain text: fill, strip tags, then turn the HTML escapes back into characters. */
const subjectOf = (tpl: string, vars: Record<string, string>) => fill(tpl, vars).replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const fill = (tpl: string, vars: Record<string, string>) => tpl.replace(/%([a-z_]+)%/g, (m, k) => (k in vars ? vars[k] : ''));

async function template(env: Env, trigger: string, audience: 'customer' | 'staff', serviceId: number | null) {
  const { results } = await env.DB.prepare('SELECT subject, html, service_ids FROM email_templates WHERE trigger = ? AND audience = ? AND enabled = 1').bind(trigger, audience).all<{ subject: string; html: string; service_ids: string }>();
  const specific = results.find((t) => serviceId != null && (JSON.parse(t.service_ids) as number[]).includes(serviceId));
  return specific ?? results.find((t) => JSON.parse(t.service_ids).length === 0) ?? null;
}

const FOOTER = (st: Studio, env: Env) => `<hr style="border:0;border-top:1px solid #e6d7cb;margin:24px 0"><p style="color:#6b5b52;font-size:13px">${esc(st.name)} · ${esc(st.address.line1)}, ${esc(st.address.city)} · <a href="${site(env)}">${site(env).replace(/^https?:\/\//, '')}</a> · ${esc(st.phone)}</p>`;
const wrap = (inner: string, st: Studio, env: Env) => `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#2c2520;max-width:560px">${inner}${FOOTER(st, env)}</div>`;

/** The studio's copy of every email sent to a customer (Settings → Email), never of emails already going to the studio. */
const copyTo = (bcc: string | undefined, to: string, studioEmail: string) => {
  const b = (bcc ?? '').trim().toLowerCase();
  return b && isEmail(b) && b !== to.toLowerCase() && to.toLowerCase() !== (studioEmail ?? '').toLowerCase() ? b : undefined;
};

// ------------------------------------------------------------------ build the emails for a payload
type Built = { mails: Mail[]; then?: { dedupe: string; payload: object; at: string }[] };
async function build(env: Env, payload: any): Promise<Built> {
  const { studio: st, email } = await studioSettings(env);
  const from = { name: email.from_name || st.short_name, address: email.from_address || st.email };
  const T = String(payload.template ?? '');
  // Printed gift card to collect at the studio: no code by email, just "ready to collect" (+ a note to the studio).
  if (T === 'gift_card.confirmed') {
    const po = await env.DB.prepare('SELECT o.public_id, o.subtotal_cents, o.item, COALESCE(o.contact_name, cu.name) name, COALESCE(o.contact_first, cu.name) first_name, cu.email FROM orders o JOIN customers cu ON cu.id = o.customer_id WHERE o.id = ?')
      .bind(payload.orderId).first<{ public_id: string; subtotal_cents: number; item: string; name: string; first_name: string; email: string }>();
    if (po && JSON.parse(po.item).delivery === 'pickup') {
      const addr = `${st.address.line1}, ${st.address.city}, ${st.address.region}`;
      const vars: Record<string, string> = {
        customer_full_name: esc(po.name), customer_first_name: esc(po.first_name.split(' ')[0]), customer_email: esc(po.email),
        gift_card_amount: esc(money(po.subtotal_cents)), order_number: esc(po.public_id.slice(0, 8).toUpperCase()), location_address: esc(addr),
        company_name: esc(st.name), company_phone: esc(st.phone), company_email: esc(st.email),
        booking_link: `${site(env)}/order/${po.public_id}`, printed_cards_link: `${site(env)}/admin/printed-cards`,
      };
      const mails: Mail[] = [];
      const cust = await template(env, 'gift_card.pickup_ready', 'customer', null);
      const body = cust ? fill(cust.html, vars) : `<p>Hi ${vars.customer_first_name},</p><p>Thank you! Your ${vars.gift_card_amount} printed gift card is ready to collect at the studio: ${vars.location_address}. Please bring this email or order ${vars.order_number}.</p>`;
      mails.push({ from, to: po.email, replyTo: st.email, subject: subjectOf(cust?.subject ?? 'Your gift card is ready to collect', vars), html: wrap(`${body}<p><a href="${vars.booking_link}">View your order</a></p>`, st, env) });
      const staff = await template(env, 'gift_card.pickup_ready', 'staff', null);
      if (staff && st.email) mails.push({ from, to: st.email, subject: subjectOf(staff.subject, vars), html: wrap(fill(staff.html, vars), st, env) });
      return { mails };
    }
  }
  // Gift cards: receipt to the buyer now; the card itself to the recipient on the chosen day.
  if (T === 'gift_card.confirmed' || T === 'gift_card.deliver') {
    const g = await env.DB.prepare(
      `SELECT g.code, g.initial_cents, g.recipient_name, g.recipient_email, g.message, g.deliver_on, COALESCE(o.contact_name, cu.name) buyer, cu.email buyer_email
         FROM gift_cards g JOIN orders o ON o.id = g.order_id JOIN customers cu ON cu.id = o.customer_id WHERE g.order_id = ? AND g.kind = 'purchased'`,
    ).bind(payload.orderId).first<any>();
    if (!g) return { mails: [] };
    const card = `<div style="background:#c1714f;color:#fff;border-radius:16px;padding:24px;margin:16px 0"><div style="font-size:13px;letter-spacing:2px;text-transform:uppercase">Experience gift card</div><div style="font-size:40px;margin:8px 0">${esc(money(g.initial_cents))}</div><div style="font-size:18px;letter-spacing:1px;font-weight:bold">${esc(g.code)}</div></div>`;
    // Bought for themselves: one email with the code, nothing to "deliver".
    const self = String(g.recipient_email ?? '').toLowerCase() === String(g.buyer_email ?? '').toLowerCase();
    if (self) {
      if (T === 'gift_card.deliver') return { mails: [] };
      return { mails: [{ from, to: g.buyer_email, replyTo: st.email, subject: 'Your pottery gift card', html: wrap(
        `<p>Hi ${esc(g.buyer.split(' ')[0])},</p><p>Thank you! Here is your ${esc(money(g.initial_cents))} gift card for ${esc(st.name)}.</p>${card}<p>Type the code in the gift card box when you book any class, workshop or open studio session at <a href="${site(env)}">${site(env).replace(/^https?:\/\//, '')}</a>. Any amount left stays on the card, and it never expires.</p>`, st, env) }] };
    }
    if (T === 'gift_card.deliver') {
      return { mails: [{ from, to: g.recipient_email, replyTo: st.email, subject: `${g.buyer} sent you a pottery gift card`, html: wrap(
        `<p>Hi ${esc(g.recipient_name)},</p><p><strong>${esc(g.buyer)}</strong> has given you a gift card for ${esc(st.name)}.</p>${g.message ? `<blockquote style="border-left:3px solid #c1714f;margin:0;padding-left:12px;color:#6b5b52">${esc(g.message)}</blockquote>` : ''}${card}<p>Use the code when you book any class, workshop or open studio session at <a href="${site(env)}">${site(env).replace(/^https?:\/\//, '')}</a>. It never expires.</p>`, st, env) }] };
    }
    const at = g.deliver_on ? zonedToUtc(g.deliver_on, '09:00', env.TIMEZONE).toISOString() : new Date().toISOString();
    return {
      mails: [{ from, to: g.buyer_email, replyTo: st.email, subject: 'Your gift card receipt', html: wrap(
        `<p>Hi ${esc(g.buyer.split(' ')[0])},</p><p>Thank you! Your ${esc(money(g.initial_cents))} gift card for <strong>${esc(g.recipient_name)}</strong> ${g.deliver_on ? `will be emailed to them on ${esc(formatDate(g.deliver_on, { month: 'long', day: 'numeric' }))}` : 'is on its way to them now'}.</p>${card}`, st, env) }],
      then: [{ dedupe: `gift-deliver:${payload.orderId}:${g.code}`, payload: { template: 'gift_card.deliver', orderId: payload.orderId }, at }],
    };
  }
  // "Send me a test" in Settings → Notifications: the text being edited, filled with sample details, to the admin who asked
  if (T === 'template.test') {
    const to = typeof payload.to === 'string' && /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(payload.to) ? payload.to : null;
    if (!to) return { mails: [] };
    const vars = sampleVars(String(payload.trigger ?? ''), st, env);
    return { mails: [{ from, to, subject: `[Test] ${subjectOf(String(payload.subject ?? ''), vars)}`.slice(0, 200), html: wrap(
      `<p style="background:#fdf3e7;border:1px solid #e6d7cb;border-radius:8px;padding:8px 12px;font-size:13px;color:#6b5b52">This is a test, filled in with sample details.</p>${fill(String(payload.html ?? ''), vars)}`, st, env) }] };
  }
  if (T === 'admin.alert') {
    // security alerts name one admin address (src/lib/watch.ts); everything else goes to the studio
    const to = typeof payload.to === 'string' && /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(payload.to) ? payload.to : st.email;
    if (!to) return { mails: [] };
    return { mails: [{ from, to, subject: String(payload.subject ?? 'Website notice').slice(0, 150), html: wrap(`<p>${esc(payload.text)}</p><p><a href="${site(env)}/admin">Open the admin</a></p>`, st, env) }] };
  }
  if (T === 'message.received') {
    const m = await env.DB.prepare('SELECT form, name, email, phone, body FROM messages WHERE id = ?').bind(payload.messageId).first<{ form: string; name: string | null; email: string | null; phone: string | null; body: string }>();
    if (!m || !st.email) return { mails: [] };
    const label = ({ contact: 'Contact form', feedback: 'Anonymous feedback', glaze_lab: 'Glaze Lab sign-up' } as Record<string, string>)[m.form] ?? 'Website form';
    const okReply = m.email && /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(m.email) ? m.email : undefined;
    return { mails: [{ from, to: st.email, replyTo: okReply, subject: `${label}${m.name ? ` — ${m.name}` : ''}`, html: wrap(
      `<p><strong>${esc(label)}</strong> from the website.</p>${m.name ? `<p>Name: ${esc(m.name)}</p>` : ''}${m.email ? `<p>Email: ${esc(m.email)}</p>` : ''}${m.phone ? `<p>Phone: ${esc(m.phone)}</p>` : ''}<p style="white-space:pre-wrap">${esc(m.body)}</p><p><a href="${site(env)}/admin/messages">Open in the admin</a></p>`, st, env) }] };
  }
  const ctx = await bookingCtx(env, payload.bookingId ? { bookingId: payload.bookingId } : { orderId: payload.orderId });
  if (!ctx) return { mails: [] };
  // a spot-opened email is pointless if the person already left the list or the class filled again
  if (T === 'booking.waitlist_spot_open') {
    const still = await env.DB.prepare(
      `SELECT 1 FROM bookings w JOIN cohorts c ON c.id = w.cohort_id WHERE w.id = ? AND w.status = 'waitlist' AND c.status = 'open'
          AND c.capacity > COALESCE((SELECT SUM(seats) FROM bookings b WHERE b.cohort_id = c.id AND b.status IN ('held','confirmed','attended')), 0)`).bind(ctx.bookingId).first();
    if (!still) return { mails: [] };
  }
  if (typeof payload.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(payload.date)) { ctx.date = payload.date; ctx.weeks = 1; } // reminder for week 2–6
  // An email that waited too long (mail was down, or switched on late) is dropped rather than sent out of date.
  const todayNow = todayIn(env.TIMEZONE);
  if (T === 'booking.reminder' && ctx.date < todayNow) return { mails: [] };
  if (T === 'booking.follow_up' && addDays(ctx.date, 7 * (ctx.weeks - 1) + 4) < todayNow) return { mails: [] };
  const vars = placeholders(ctx, st, env, await shiftedWeeks(env, ctx));
  const trigger = ({ 'cohort.confirmed': 'booking.confirmed', 'service.confirmed': 'booking.confirmed', 'event.confirmed': 'event.confirmed', 'package.confirmed': 'package.purchased' } as Record<string, string>)[T] ?? T;
  const mails: Mail[] = [];
  const cust = await template(env, ctx.isEvent && trigger.startsWith('booking.') ? trigger.replace('booking.', 'event.') : trigger, 'customer', ctx.serviceId);
  const ics = trigger.endsWith('.confirmed') || trigger.endsWith('.rescheduled') || trigger === 'package.purchased' || trigger === 'booking.reminder'
    ? { filename: 'pottery-booking.ics', content: buildIcs({ uid: `booking-${ctx.bookingId}@potterybytolu`, title: `${ctx.what} — ${st.short_name}`, date: ctx.date, start: ctx.start, end: ctx.end, tz: env.TIMEZONE, location: `${st.address.line1}, ${st.address.city}, ${st.address.region}`, description: `Booking details: ${vars.booking_link}`, weeks: ctx.weeks }) }
    : undefined;
  let html = cust ? fill(cust.html, vars) : `<p>Dear ${vars.customer_full_name},</p><p>${esc(trigger.includes('cancel') ? 'Your booking has been cancelled' : 'Your booking is confirmed')}: <strong>${vars.service_name}</strong>, ${vars.appointment_date_time}.</p>`;
  // An admin-edited draft (booking page → Move → review the email first): the admin's own words, plain text,
  // replace the template for the customer only. The studio copy below still uses its own template.
  const customBody = typeof payload.customBody === 'string' && payload.customBody.trim() ? payload.customBody.trim().slice(0, 5000) : null;
  const customSubject = typeof payload.customSubject === 'string' && payload.customSubject.trim() ? payload.customSubject.trim().slice(0, 200) : null;
  const customTo = typeof payload.to === 'string' && isEmail(payload.to.trim()) ? payload.to.trim() : null;
  if (customBody) html = esc(customBody).replace(/\r\n?/g, '\n').replace(/\n/g, '<br>');
  if (vars.class_dates && trigger === 'booking.confirmed' && !/class_dates/.test(cust?.html ?? '')) {
    html += `<p><strong>${ctx.weeks}-Week Program</strong> (${esc(formatTime(ctx.start))} each week)<br>${vars.class_dates}</p>`;
  }
  if (ctx.codes.length && !/giftcodes_/.test(cust?.html ?? '') && trigger === 'booking.confirmed') {
    html += `<p><strong>Your free open studio codes</strong> (2-hour Practice sessions, valid until ${vars.giftcodes_expiry}):<br>Morning: ${vars.giftcodes_morning}<br>Evening: ${vars.giftcodes_evening}</p>`;
  }
  if (ctx.orderPublic && !trigger.includes('waitlist') && !trigger.includes('follow_up')) html += `<p><a href="${vars.booking_link}">View your booking</a></p>`;
  // only confirmations and cancellations have a built-in fallback text; other emails need their template switched on
  // (an admin-edited draft also counts: the admin's words are the text)
  if (cust || customBody || /\.(confirmed|cancelled|purchased)$/.test(trigger)) mails.push({ from, to: customTo ?? ctx.customer.email, replyTo: st.email, subject: customSubject ?? subjectOf(cust?.subject ?? `%service_name% — ${trigger.includes('cancel') ? 'cancelled' : 'confirmed'}`, vars), html: wrap(html, st, env), ics });
  const staff = payload.customerOnly ? null : await template(env, trigger, 'staff', ctx.serviceId); // "Resend confirmation" goes to the customer only
  if (staff && st.email) mails.push({ from, to: st.email, subject: subjectOf(staff.subject, vars), html: wrap(fill(staff.html, vars), st, env) });
  return { mails };
}

// ------------------------------------------------------------------ calendar
/** Calendars a booking belongs in: the studio's, and the calendar of its instructor (or of the service's instructors). */
async function calendarsFor(env: Env, bookingId: number): Promise<Connection[]> {
  if (!oauthReady(env)) return [];
  const { results } = await env.DB.prepare(
    `SELECT cc.* FROM calendar_connections cc WHERE cc.status = 'ok' AND (cc.staff_id IS NULL OR cc.staff_id IN (SELECT id FROM staff WHERE active = 1)) AND (cc.owner = 'studio'
        OR cc.staff_id = (SELECT b.staff_id FROM bookings b WHERE b.id = ?1)
        OR ((SELECT b.staff_id FROM bookings b WHERE b.id = ?1) IS NULL
            AND cc.staff_id IN (SELECT ss.staff_id FROM service_staff ss JOIN bookings b ON b.service_id = ss.service_id WHERE b.id = ?1)))`,
  ).bind(bookingId).all<Connection>();
  return results;
}

async function calendar(env: Env, kind: string, payload: any) {
  const { studio: st } = await studioSettings(env);
  const ids = payload.bookingId ? [payload.bookingId] : (await env.DB.prepare("SELECT id FROM bookings WHERE order_id = ? AND status = 'confirmed'").bind(payload.orderId).all<{ id: number }>()).results.map((r) => r.id);
  const all = oauthReady(env) ? await connections(env) : [];
  const legacy = gcalReady(env) && !all.some((x) => x.owner === 'studio'); // the older robot-account calendar, until the studio connects with Google
  let firstError: unknown = null;
  for (const id of ids) {
    const b = await env.DB.prepare('SELECT gcal_event_id, status FROM bookings WHERE id = ?').bind(id).first<{ gcal_event_id: string | null; status: string }>();
    if (!b) continue;
    const { results: have } = await env.DB.prepare('SELECT connection_id, event_id FROM calendar_events WHERE booking_id = ?').bind(id).all<{ connection_id: number; event_id: string }>();
    const remove = kind === 'gcal_delete' || b.status === 'cancelled';
    const ctx = remove ? null : await bookingCtx(env, { bookingId: id });
    const want = ctx ? await calendarsFor(env, id) : [];
    // 1. calendars this booking should no longer be in (cancelled, or moved to another instructor)
    for (const h of have.filter((x) => !want.some((w) => w.id === x.connection_id))) {
      const conn = all.find((x) => x.id === h.connection_id);
      try {
        if (conn && conn.status === 'ok') await gDelete(env, conn, h.event_id);
        await env.DB.prepare('DELETE FROM calendar_events WHERE booking_id = ? AND connection_id = ?').bind(id, h.connection_id).run();
      } catch (e) { if (!(e instanceof Disconnected)) firstError ??= e; }
    }
    if (remove) {
      if (b.gcal_event_id && gcalReady(env)) { await deleteEvent(env, b.gcal_event_id); await env.DB.prepare('UPDATE bookings SET gcal_event_id = NULL WHERE id = ?').bind(id).run(); }
      continue;
    }
    if (!ctx) continue;
    const ev = {
      summary: `${ctx.what} — ${ctx.customer.name}${ctx.seats > 1 ? ` (+${ctx.seats - 1})` : ''}`,
      description: `${ctx.customer.name} · ${ctx.customer.email}\nPeople: ${ctx.seats}${ctx.total != null ? `\nTotal ${money(ctx.total)} · paid ${money(ctx.paid ?? 0)}` : ''}\n${ctx.orderPublic ? `${site(env)}/order/${ctx.orderPublic}` : ''}`,
      location: `${st.address.line1}, ${st.address.city}`, date: ctx.date, start: ctx.start, end: ctx.end, tz: env.TIMEZONE, weeks: ctx.weeks, privateKey: `b${id}`,
    };
    // An instructor's calendar gets only what they need (what, when, first name): no email, payment or booking link,
    // because a personal calendar may be shared with other people.
    const lean = { ...ev, summary: `${ctx.what} — ${ctx.customer.name.split(' ')[0]}${ctx.seats > 1 ? ` (+${ctx.seats - 1})` : ''}`, description: `People: ${ctx.seats}\nPottery by Tolu booking` };
    // 2. every calendar it belongs in; one failing calendar never stops the others
    for (const conn of want) {
      try {
        const gid = await gUpsert(env, conn, conn.owner === 'studio' ? ev : lean, have.find((x) => x.connection_id === conn.id)?.event_id ?? null);
        await env.DB.prepare('INSERT INTO calendar_events (booking_id, connection_id, event_id) VALUES (?, ?, ?) ON CONFLICT(booking_id, connection_id) DO UPDATE SET event_id = excluded.event_id').bind(id, conn.id, gid).run();
      } catch (e) { if (!(e instanceof Disconnected)) firstError ??= e; } // a disconnected calendar is reported to the owner and caught up on reconnect
    }
    if (legacy) {
      const gid = await upsertEvent(env, ev, b.gcal_event_id);
      await env.DB.prepare('UPDATE bookings SET gcal_event_id = ? WHERE id = ?').bind(gid, id).run();
    }
  }
  if (firstError) throw firstError; // retried later by the outbox
}

// ------------------------------------------------------------------ the worker loop
/** Addresses that can never receive email (customers copied from the old website without one). */
const undeliverable = (to: string) => /\.invalid$/i.test(to.trim());

/**
 * Sends what is due. `ids` = only these rows (the admin's "Resend" / "Try again" / "Send now", sent straight away).
 * Each row is locked (lease_until) while it is worked on, so the timer and a button press never send the same email twice.
 */
export async function processOutbox(env: Env, opts: { limit?: number; ids?: number[]; emailOnly?: boolean } = {}) {
  const limit = opts.limit ?? 15;
  // same format as the database default (no milliseconds): '…:55Z' must count as due at '…:55.4Z'
  const now = new Date().toISOString().slice(0, 19) + 'Z';
  const login = await mailLogin(env);
  const kinds = [...(login.pass ? ['email'] : []), ...(!opts.emailOnly && (gcalReady(env) || oauthReady(env)) ? ['gcal_upsert', 'gcal_delete'] : [])];
  if (!kinds.length) return;
  const only = opts.ids?.length ? ` AND id IN (${opts.ids.map(() => '?').join(',')})` : '';
  const { results } = await env.DB.prepare(`SELECT id, kind, payload, attempts FROM outbox WHERE status = 'pending' AND next_attempt_at <= ? AND (lease_until IS NULL OR lease_until <= ?)
      AND kind IN (${kinds.map(() => '?').join(',')})${only} ORDER BY id LIMIT ?`)
    .bind(now, now, ...kinds, ...(opts.ids ?? []), limit).all<{ id: number; kind: string; payload: string; attempts: number }>();
  const { email, studio } = await studioSettings(env);
  for (const row of results) {
    // lock: only one run may work on this row for 10 minutes
    const leased = await env.DB.prepare("UPDATE outbox SET lease_until = ? WHERE id = ? AND status = 'pending' AND (lease_until IS NULL OR lease_until <= ?) RETURNING id")
      .bind(new Date(Date.now() + 600_000).toISOString(), row.id, now).first();
    if (!leased) continue;
    try {
      const payload = JSON.parse(row.payload);
      let info: { to: string; subject: string; skipped?: string }[] | null = null;
      if (row.kind === 'email') {
        const built = await build(env, payload);
        info = [];
        for (const m of built.mails) {
          if (undeliverable(m.to)) { info.push({ to: m.to, subject: m.subject, skipped: 'no email address' }); continue; }
          const mime = buildMime(m, { messageId: `${row.id}.${crypto.randomUUID()}@potterybytolu.com` });
          await smtpSend({ ...smtpServer(env, email), user: login.user || m.from.address, pass: login.pass!, heloName: 'potterybytolu.com' }, m.from.address, m.to, mime, copyTo(email.bcc, m.to, studio.email));
          info.push({ to: m.to, subject: m.subject });
        }
        for (const t of built.then ?? []) await env.DB.prepare("INSERT OR IGNORE INTO outbox (kind, dedupe_key, payload, next_attempt_at) VALUES ('email', ?, ?, ?)").bind(t.dedupe, JSON.stringify(t.payload), t.at).run();
      } else {
        await calendar(env, row.kind, payload);
      }
      await env.DB.prepare("UPDATE outbox SET status = 'sent', attempts = attempts + 1, last_error = NULL, lease_until = NULL, sent_at = ?, sent_info = ? WHERE id = ?")
        .bind(new Date().toISOString(), info ? JSON.stringify(info) : null, row.id).run();
      const ref = await jobRef(env, row.payload);
      if (info) for (const m of info) await siteLog(env, { level: m.skipped ? 'warn' : 'info', area: 'email', event: m.skipped ? 'email_skipped' : 'email_sent', message: m.skipped ? `Email not sent (${m.skipped}): “${m.subject}”` : `Email sent: “${m.subject}”`, email: m.to, order: ref.order });
      else await siteLog(env, { level: 'info', area: 'calendar', event: row.kind === 'gcal_delete' ? 'calendar_removed' : 'calendar_saved', message: row.kind === 'gcal_delete' ? 'Removed from Google Calendar' : 'Saved to Google Calendar', email: ref.email, order: ref.order });
    } catch (e) {
      const attempts = row.attempts + 1;
      const msg = String((e as Error)?.message ?? e).slice(0, 300);
      const wait = Math.min(360, 2 ** attempts) * 60_000; // 2, 4, 8 … up to 6 hours (about 8 hours of tries in all)
      await env.DB.prepare('UPDATE outbox SET attempts = ?, last_error = ?, status = ?, next_attempt_at = ?, lease_until = NULL WHERE id = ?')
        .bind(attempts, msg, attempts >= 8 ? 'failed' : 'pending', new Date(Date.now() + wait).toISOString(), row.id).run();
      console.log(JSON.stringify({ event: 'outbox_failed', id: row.id, kind: row.kind, attempts, error: msg }));
      const ref = await jobRef(env, row.payload).catch(() => ({ order: null, email: null }));
      const what = row.kind === 'email' ? 'An email' : 'A Google Calendar update';
      await siteLog(env, { level: attempts >= 8 ? 'error' : 'warn', area: row.kind === 'email' ? 'email' : 'calendar', event: attempts >= 8 ? `${row.kind === 'email' ? 'email' : 'calendar'}_gave_up` : `${row.kind === 'email' ? 'email' : 'calendar'}_retry`,
        message: attempts >= 8 ? `${what} failed 8 times and was given up: ${msg}` : `${what} failed (try ${attempts} of 8), trying again later: ${msg}`, email: ref.email, order: ref.order, detail: { job: row.id } });
    }
  }
}

/**
 * Reminders, follow-ups and waiting-list emails are sent automatically by the timer. Before launch day the new site
 * already holds the bookings copied from the old site — which still sends its own reminders — so these stay off
 * until AUTO_EMAILS is set to "on" (see docs/GO-LIVE.md). Emails for bookings made on the new site are never held back.
 */
const autoEmails = (env: Env) => env.AUTO_EMAILS !== 'off';

/** Waiting list: when a full class gets a free seat, email everyone waiting (once per opening). */
export async function notifyWaitlist(env: Env) {
  if (!autoEmails(env)) return;
  const today = todayIn(env.TIMEZONE);
  const FREE = `c.capacity - COALESCE((SELECT SUM(seats) FROM bookings b WHERE b.cohort_id = c.id AND b.status IN ('held','confirmed','attended')), 0)`;
  // class is full again → the next opening sends a fresh email
  await env.DB.prepare(`UPDATE bookings SET waitlist_notified_at = NULL WHERE status = 'waitlist' AND waitlist_notified_at IS NOT NULL
      AND cohort_id IN (SELECT c.id FROM cohorts c WHERE ${FREE} <= 0)`).run();
  const { results } = await env.DB.prepare(
    `SELECT w.id FROM bookings w JOIN cohorts c ON c.id = w.cohort_id
      WHERE w.status = 'waitlist' AND w.waitlist_notified_at IS NULL AND c.status = 'open' AND c.start_date >= ? AND ${FREE} > 0 ORDER BY w.id LIMIT 50`).bind(today).all<{ id: number }>();
  for (const r of results) {
    const now = new Date().toISOString();
    const claimed = await env.DB.prepare("UPDATE bookings SET waitlist_notified_at = ? WHERE id = ? AND status = 'waitlist' AND waitlist_notified_at IS NULL RETURNING id").bind(now, r.id).first();
    if (claimed) await env.DB.prepare("INSERT OR IGNORE INTO outbox (kind, dedupe_key, payload) VALUES ('email', ?, ?)").bind(`waitlist-open:${r.id}:${now}`, JSON.stringify({ template: 'booking.waitlist_spot_open', bookingId: r.id })).run();
  }
}

/** Thank-you email the morning after the last session (10–10:30 am studio time, once per booking). */
export async function enqueueFollowUps(env: Env) {
  if (!autoEmails(env)) return;
  const hm = new Intl.DateTimeFormat('en-CA', { timeZone: env.TIMEZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
  if (hm < '10:00' || hm > '10:30') return;
  const yesterday = addDays(todayIn(env.TIMEZONE), -1);
  const { results } = await env.DB.prepare(
    `SELECT b.id, b.public_id FROM bookings b LEFT JOIN cohorts c ON c.id = b.cohort_id
      WHERE b.status IN ('confirmed','attended') AND date(b.date, '+' || (7 * (COALESCE(c.weeks, 1) - 1)) || ' days') = ?`).bind(yesterday).all<{ id: number; public_id: string }>();
  for (const r of results) {
    await env.DB.prepare("INSERT OR IGNORE INTO outbox (kind, dedupe_key, payload) SELECT 'email', ?, ? WHERE NOT EXISTS (SELECT 1 FROM outbox WHERE dedupe_key = ?)")
      .bind(`follow-up:${r.public_id}`, JSON.stringify({ template: 'booking.follow_up', bookingId: r.id }), `follow-up:${r.id}`).run();
  }
}

/** The "Send at" time of the day-before reminders (Settings → Notifications), 5 pm unless changed. One time for all reminders. */
export async function reminderTime(env: Env) {
  const t = (await env.DB.prepare("SELECT send_time FROM email_templates WHERE trigger = 'booking.reminder' AND audience = 'customer' ORDER BY id LIMIT 1").first<{ send_time: string | null }>())?.send_time ?? '';
  return /^(0[7-9]|1\d|2[01]):[03]0$/.test(t) ? t : '17:00';
}
const plus30 = (hm: string) => { const m = Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3)) + 30; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };

/** Day-before reminders at the "Send at" time, studio time (once per booking, thanks to the dedupe key). */
export async function enqueueReminders(env: Env) {
  if (!autoEmails(env)) return;
  const hm = new Intl.DateTimeFormat('en-CA', { timeZone: env.TIMEZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
  const from = await reminderTime(env);
  if (hm < from || hm > plus30(from)) return;
  const tomorrow = addDays(todayIn(env.TIMEZONE), 1);
  const { results } = await env.DB.prepare(
    `SELECT b.id, b.public_id FROM bookings b LEFT JOIN cohorts c ON c.id = b.cohort_id
      WHERE b.status = 'confirmed' AND (b.date = ? OR (c.id IS NOT NULL AND c.weeks > 1 AND julianday(?) > julianday(c.start_date)
            AND (julianday(?) - julianday(c.start_date)) % 7 = 0 AND (julianday(?) - julianday(c.start_date)) / 7 < c.weeks))`,
  ).bind(tomorrow, tomorrow, tomorrow, tomorrow).all<{ id: number; public_id: string }>();
  for (const r of results) {
    await env.DB.prepare("INSERT OR IGNORE INTO outbox (kind, dedupe_key, payload) SELECT 'email', ?, ? WHERE NOT EXISTS (SELECT 1 FROM outbox WHERE dedupe_key = ?)")
      .bind(`reminder:${r.public_id}:${tomorrow}`, JSON.stringify({ template: 'booking.reminder', bookingId: r.id, date: tomorrow }), `reminder:${r.id}:${tomorrow}`).run();
  }
}

// ------------------------------------------------------------------ sample details (admin preview and test emails)
const inDays = (n: number) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);
/** The placeholders of an email, filled with made-up details that look like a real booking of that kind. */
export function sampleVars(trigger: string, st: Studio, env: Env): Record<string, string> {
  const kind = trigger.split('.')[0];
  if (kind === 'gift_card') {
    return {
      customer_full_name: 'Ana Sample', customer_first_name: 'Ana', customer_email: 'ana@example.com', gift_card_amount: esc(money(10000)), order_number: 'A1B2C3D4',
      location_address: esc(`${st.address.line1}, ${st.address.city}, ${st.address.region}`), company_name: esc(st.name), company_phone: esc(st.phone), company_email: esc(st.email),
      booking_link: `${site(env)}/order/sample`, printed_cards_link: `${site(env)}/admin/printed-cards`,
    };
  }
  const day = inDays(14);
  const codes = [{ code: 'PBT-OS-AB12CD', tod: 'morning', expires_at: `${addDays(day, 51)}T23:59:59Z` }, { code: 'PBT-OS-EF34GH', tod: 'morning', expires_at: `${addDays(day, 51)}T23:59:59Z` }, { code: 'PBT-OS-JK56LM', tod: 'evening', expires_at: `${addDays(day, 51)}T23:59:59Z` }];
  const base = { bookingId: 0, orderPublic: 'sample', customer: { name: 'Ana Sample', first: 'Ana', email: 'ana@example.com' }, serviceId: null, staffId: null, cohortId: 1, seats: 1, staff: 'Tolu', codes: [] as typeof codes };
  const ctx: BookingCtx = kind === 'event'
    ? { ...base, what: 'Christmas Ornament Workshop', isEvent: true, date: day, start: '13:00', end: '16:00', weeks: 1, total: 8500, paid: 8500, packageName: null, sessions: [{ date: day, start: '13:00' }] }
    : kind === 'package'
      ? { ...base, what: 'Open Studio — 4 hours', isEvent: false, date: day, start: '10:00', end: '12:00', weeks: 1, total: 6000, paid: 6000, packageName: 'Open Studio — 4 hours', sessions: [{ date: day, start: '10:00' }, { date: addDays(day, 3), start: '18:00' }] }
      : { ...base, what: 'Wheel Throwing – Monday (Beginner/Intermediate)', isEvent: false, date: day, start: '18:00', end: '20:30', weeks: 6, total: 36750, paid: 36750, packageName: null, sessions: [{ date: day, start: '18:00' }], codes };
  return placeholders(ctx, st, env);
}
/** What the admin preview needs: the studio's email frame (top and bottom around the text). */
export async function previewFrame(env: Env) {
  const { studio } = await studioSettings(env);
  const [top, bottom] = wrap('\u0000', studio, env).split('\u0000');
  return { studio, top, bottom };
}

/** Plain text from a filled template: line breaks stay, tags and escapes go. */
const htmlToText = (h: string) => h
  .replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n\n').replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/\n{3,}/g, '\n\n').trim();

/**
 * The draft for a booking that was just moved: the class, the customer, the old date and the new date are
 * already filled in, so the admin only has to change the words. Nothing is sent here — the draft is shown
 * first and sent only when the admin presses Send.
 */
export async function renderRescheduledDraft(env: Env, bookingId: number, prev: { date: string; time: string }) {
  const ctx = await bookingCtx(env, { bookingId });
  if (!ctx) return null;
  const { studio: st } = await studioSettings(env);
  const vars = placeholders(ctx, st, env, await shiftedWeeks(env, ctx));
  const trigger = ctx.isEvent ? 'event.rescheduled' : 'booking.rescheduled';
  const tpl = await template(env, trigger, 'customer', ctx.serviceId);
  const when = (d: string, t: string) => `${formatDate(d, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}, ${formatTime(t)}`;
  const subject = tpl ? subjectOf(tpl.subject, vars) : `${ctx.what} — moved to a new date`;
  const body = [
    `Hi ${ctx.customer.first},`,
    '',
    `Your ${ctx.what} booking on ${when(prev.date, prev.time)} has moved to ${when(ctx.date, ctx.start)}.`,
    '',
    tpl ? htmlToText(fill(tpl.html, vars)) : `The appointment is now set for ${when(ctx.date, ctx.start)}.`,
  ].join('\n');
  return { to: ctx.customer.email, customer: ctx.customer.name, what: ctx.what, subject, body, from: prev, toDate: { date: ctx.date, time: ctx.start } };
}

export const _test = { fill, placeholders };

/** The order code and customer email a queued job is about, so its log lines can be found by either. */
async function jobRef(env: Env, payloadText: string): Promise<{ order: string | null; email: string | null }> {
  let p: { orderId?: unknown; bookingId?: unknown; to?: unknown };
  try { p = JSON.parse(payloadText); } catch { return { order: null, email: null }; }
  const row = typeof p.orderId === 'number'
    ? await env.DB.prepare('SELECT o.public_id code, cu.email FROM orders o JOIN customers cu ON cu.id = o.customer_id WHERE o.id = ?').bind(p.orderId).first<{ code: string | null; email: string }>()
    : typeof p.bookingId === 'number'
      ? await env.DB.prepare('SELECT o.public_id code, cu.email FROM bookings b JOIN customers cu ON cu.id = b.customer_id LEFT JOIN orders o ON o.id = b.order_id WHERE b.id = ?').bind(p.bookingId).first<{ code: string | null; email: string }>()
      : null;
  return { order: row?.code ?? null, email: row?.email ?? (typeof p.to === 'string' ? p.to : null) };
}
