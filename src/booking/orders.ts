// Creating orders with seat holds, applying codes, finalising after payment, expiring holds.
// Capacity is enforced by a single conditional INSERT per hold (D1/SQLite runs writes one at a time,
// so two customers cannot both take the last seat).
import type { Env } from '../env';
import { bookAheadDays, eventSlots, serviceSlots, slotsFor, type Slot } from './avail';
import { addDays, addMinutes, formatDate, formatTime, todayIn } from '../lib/format';

const when = (date: string, time?: string) => `${formatDate(date, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}${time ? `, ${formatTime(time)}` : ''}`;
import { priceOrder, type Discount, type Price } from './pricing';
import { isDate, isTime, isoIn } from './time';
import { giftConfig, printedOffered } from './printed';

export const HOLD_MINUTES = 15;

/** The details typed at checkout. `first` is the first-name box (emails say “Hi Ama”). */
export type Contact = { name: string; first?: string; email: string; phone: string };
export type ItemInput =
  | { kind: 'cohort'; cohortId: number; seats: number }
  | { kind: 'event'; eventSlug: string; date: string; seats: number }
  | { kind: 'service'; serviceSlug: string; date: string; time: string; seats: number }
  // all of the package's sessions are picked at checkout (`partial`: the admin may book only some, the rest later)
  | { kind: 'package'; packageSlug: string; slots: { date: string; time: string }[]; partial?: boolean }
  | { kind: 'gift_card'; amountCents: number; recipientName: string; recipientEmail: string; message: string; deliverOn: string | null; delivery?: 'email' | 'pickup' };

export class CheckoutError extends Error {
  constructor(public code: string, message: string, public status = 400) { super(message); }
}

const randomId = (bytes = 16) => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(bytes)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function settings(env: Env) {
  const { results } = await env.DB.prepare("SELECT key, value FROM settings WHERE key IN ('tax','booking_rules','reward_codes','gift_cards')").all<{ key: string; value: string }>();
  const s = Object.fromEntries(results.map((r) => [r.key, JSON.parse(r.value)]));
  return {
    taxPercent: Number(s.tax?.percent ?? 5),
    minHoursAhead: Number(s.booking_rules?.open_studio_min_hours_ahead ?? 48),
    reward: s.reward_codes ?? { morning_codes: 2, evening_codes: 1, expires_days_after_first_class: 16, six_week_service_ids: [] },
    giftMin: Number(s.gift_cards?.custom_min ?? 25), giftMax: Number(s.gift_cards?.custom_max ?? 1000),
  };
}

// ------------------------------------------------------------------ what can be booked (see avail.ts)
export { eventDates, slotsFor, type Slot } from './avail';

// ------------------------------------------------------------------ codes (coupon / gift card / reward)
export type AppliedCode =
  | { type: 'none' }
  | { type: 'coupon'; id: number; percent: number | null; amountCents: number | null; code: string }
  | { type: 'gift'; id: number; balance: number; code: string }
  | { type: 'reward'; id: number; code: string };

/** One message for unknown, used and expired codes, so guessing never reveals which codes exist. */
const BAD_CODE = 'That code isn’t valid, or it has already been used.';

export async function lookupCode(env: Env, raw: string, ctx: { kind: string; packageLine?: string; packageHours?: number; tod?: string }): Promise<AppliedCode> {
  const code = raw.trim().toUpperCase().replace(/\s+/g, '');
  if (!code) return { type: 'none' };
  if (!/^[A-Z0-9-]{3,32}$/.test(code)) throw new CheckoutError('code_invalid', BAD_CODE);
  const now = new Date().toISOString();
  const gc = await env.DB.prepare('SELECT id, kind, balance_cents b, reward_time_of_day tod, status, expires_at, needs_activation na, initial_cents ic FROM gift_cards WHERE code = ?').bind(code).first<{ id: number; kind: string; b: number; tod: string | null; status: string; expires_at: string | null; na: number; ic: number }>();
  if (gc) {
    if (gc.status !== 'active' || (gc.expires_at && gc.expires_at < now)) throw new CheckoutError('code_invalid', BAD_CODE);
    // A printed card that was never activated (only when Settings → Gift cards → activation is on): the customer gets the
    // usual message, and the studio is told (at most once an hour per card) so they can activate it if it was really sold.
    if (gc.na) {
      await env.DB.prepare("INSERT OR IGNORE INTO outbox (kind, dedupe_key, payload) VALUES ('email', ?, ?)").bind(`gc-activate:${code}:${now.slice(0, 13)}`,
        JSON.stringify({ template: 'admin.alert', subject: 'A printed gift card needs activating', text: `Someone just tried to use printed gift card ${code} ($${gc.ic / 100}) but it has not been activated yet. Open Finance → Printed gift cards, search for the code and tap Activate if it was sold.` })).run();
      throw new CheckoutError('code_invalid', BAD_CODE);
    }
    if (ctx.kind === 'gift_card') throw new CheckoutError('code_scope', 'Gift cards can’t be used to buy another gift card.');
    if (gc.kind === 'reward') {
      if (ctx.kind !== 'package' || ctx.packageLine !== 'practice' || ctx.packageHours !== 2) throw new CheckoutError('code_scope', 'This free open studio code works for a 2-hour Open Studio Practice session.');
      if (gc.tod && ctx.tod && gc.tod !== ctx.tod) throw new CheckoutError('code_scope', `This code is for a ${gc.tod} session.`);
      return { type: 'reward', id: gc.id, code };
    }
    if (gc.b <= 0) throw new CheckoutError('code_invalid', BAD_CODE);
    return { type: 'gift', id: gc.id, balance: gc.b, code };
  }
  const cp = await env.DB.prepare('SELECT id, percent_off p, amount_off_cents a, max_uses m, used u, starts_at s, expires_at e, active FROM coupons WHERE code = ?').bind(code).first<{ id: number; p: number | null; a: number | null; m: number | null; u: number; s: string | null; e: string | null; active: number }>();
  const today = todayIn(env.TIMEZONE);
  if (!cp || !cp.active || (cp.s && cp.s > today) || (cp.e && cp.e < today) || (cp.m != null && cp.u >= cp.m)) throw new CheckoutError('code_invalid', BAD_CODE);
  if (ctx.kind === 'gift_card') throw new CheckoutError('code_scope', 'Coupons can’t be used on gift cards.');
  return { type: 'coupon', id: cp.id, percent: cp.p, amountCents: cp.a, code };
}

// ------------------------------------------------------------------ create order + hold
type Resolved = {
  kind: ItemInput['kind']; description: string; unitCents: number; seats: number; depositPercent: number; taxable: boolean;
  item: Record<string, unknown>; hold: (orderId: number, customerId: number, publicId: string, expires: string) => Promise<boolean>;
  codeCtx: { kind: string; packageLine?: string; packageHours?: number; tod?: string };
};

const FULL = 'Sorry — those spots were just taken. Please choose another date or time.';

/**
 * Holds seats at one or more times of a service for an order — all of them or none. Each hold is one
 * "insert only if seats are left" statement; the statements run together in one transaction, and if any time
 * was already full the others are released again straight away.
 */
async function holdSlots(env: Env, serviceId: number, slots: Slot[], seats: number, orderId: number, customerId: number, expires: string): Promise<boolean> {
  const now = new Date().toISOString();
  const res = await env.DB.batch(slots.map((s) => env.DB.prepare(
    `INSERT INTO bookings (public_id, customer_id, order_id, service_id, date, start_time, end_time, seats, status, hold_expires_at)
     SELECT ?, ?, ?, s.id, ?, ?, ?, ?, 'held', ? FROM services s
      WHERE s.id = ? AND s.capacity >= ? + COALESCE((SELECT SUM(b.seats) FROM bookings b WHERE b.service_id = s.id AND b.date = ? AND b.start_time = ?
            AND b.cohort_id IS NULL AND (b.status IN ('confirmed','attended') OR (b.status = 'held' AND b.hold_expires_at > ?))), 0)
     RETURNING id`,
  ).bind(randomId(), customerId, orderId, s.date, s.time, s.end, seats, expires, serviceId, seats, s.date, s.time, now)));
  if (res.every((r) => (r.results ?? []).length > 0)) return true;
  await env.DB.prepare("DELETE FROM bookings WHERE order_id = ? AND status = 'held'").bind(orderId).run();
  return false;
}

async function resolve(env: Env, input: ItemInput, cfg: Awaited<ReturnType<typeof settings>>): Promise<Resolved> {
  const now = () => new Date().toISOString();
  const seatsOk = (n: number, max = 20) => Number.isInteger(n) && n >= 1 && n <= max;
  if (input.kind === 'cohort') {
    if (!seatsOk(input.seats, 7)) throw new CheckoutError('seats', 'Choose between 1 and 7 seats.');
    const c = await env.DB.prepare(
      `SELECT c.id, c.start_date, c.start_time, c.weeks, c.capacity, c.status, s.name, s.price_cents, s.deposit_percent, s.duration_minutes
         FROM cohorts c JOIN services s ON s.id = c.service_id WHERE c.id = ? AND s.live = 1`,
    ).bind(input.cohortId).first<{ id: number; start_date: string; start_time: string; weeks: number; capacity: number; status: string; name: string; price_cents: number; deposit_percent: number; duration_minutes: number }>();
    if (!c || c.status !== 'open' || c.start_date < todayIn(env.TIMEZONE)) throw new CheckoutError('not_available', 'This class is no longer open for booking.', 409);
    return {
      kind: 'cohort', description: `${c.name} — starts ${when(c.start_date, c.start_time)}`, unitCents: c.price_cents, seats: input.seats, depositPercent: c.deposit_percent, taxable: true,
      item: { cohortId: c.id, date: c.start_date, time: c.start_time, weeks: c.weeks }, codeCtx: { kind: 'cohort' },
      hold: async (orderId, customerId, publicId, expires) => !!(await env.DB.prepare(
        `INSERT INTO bookings (public_id, customer_id, order_id, service_id, cohort_id, staff_id, date, start_time, end_time, seats, status, hold_expires_at)
         SELECT ?, ?, ?, c.service_id, c.id, c.staff_id, c.start_date, c.start_time, ?, ?, 'held', ? FROM cohorts c
          WHERE c.id = ? AND c.status = 'open' AND c.capacity >= ? + COALESCE((SELECT SUM(b.seats) FROM bookings b WHERE b.cohort_id = c.id
                AND (b.status IN ('confirmed','attended') OR (b.status = 'held' AND b.hold_expires_at > ?))), 0)
         RETURNING id`,
      ).bind(publicId, customerId, orderId, addMinutes(c.start_time, c.duration_minutes), input.seats, expires, c.id, input.seats, now()).first()),
    };
  }
  if (input.kind === 'event') {
    if (!seatsOk(input.seats, 20)) throw new CheckoutError('seats', 'Choose between 1 and 20 guests.');
    const ev = await env.DB.prepare('SELECT id, name, price_cents, deposit_percent, capacity, duration_minutes, staff_id FROM events WHERE slug = ? AND live = 1').bind(input.eventSlug).first<{ id: number; name: string; price_cents: number; deposit_percent: number; capacity: number; duration_minutes: number; staff_id: number | null }>();
    if (!ev) throw new CheckoutError('not_available', 'This event isn’t available.', 404);
    if (!(await withinBookAhead(env, input.date))) throw new CheckoutError('date', 'Choose one of the listed dates.');
    const date = (await eventSlots(env, ev.id, input.date, input.date)).get(input.date)?.[0];
    if (!date) throw new CheckoutError('date', 'Choose one of the listed dates.');
    if (date.left < input.seats) throw new CheckoutError('full', date.left > 0 ? `Sorry — only ${date.left} spot${date.left > 1 ? 's are' : ' is'} left on that date.` : FULL, 409);
    return {
      kind: 'event', description: `${ev.name} — ${when(input.date, date.time)}`, unitCents: ev.price_cents, seats: input.seats, depositPercent: ev.deposit_percent, taxable: true,
      item: { eventId: ev.id, date: input.date, time: date.time }, codeCtx: { kind: 'event' },
      hold: async (orderId, customerId, publicId, expires) => {
        await env.DB.prepare('INSERT OR IGNORE INTO event_occurrences (event_id, date, start_time, capacity) VALUES (?, ?, ?, ?)').bind(ev.id, input.date, date.time, ev.capacity).run();
        return !!(await env.DB.prepare(
          `INSERT INTO bookings (public_id, customer_id, order_id, event_occurrence_id, staff_id, date, start_time, end_time, seats, status, hold_expires_at)
           SELECT ?, ?, ?, o.id, ?, o.date, o.start_time, ?, ?, 'held', ? FROM event_occurrences o
            WHERE o.event_id = ? AND o.date = ? AND o.start_time = ? AND o.status = 'open'
              AND o.capacity >= ? + COALESCE((SELECT SUM(b.seats) FROM bookings b WHERE b.event_occurrence_id = o.id
                  AND (b.status IN ('confirmed','attended') OR (b.status = 'held' AND b.hold_expires_at > ?))), 0)
           RETURNING id`,
        ).bind(publicId, customerId, orderId, ev.staff_id, addMinutes(date.time, ev.duration_minutes), input.seats, expires, ev.id, input.date, date.time, input.seats, now()).first());
      },
    };
  }
  if (input.kind === 'service') {
    if (!seatsOk(input.seats, 10)) throw new CheckoutError('seats', 'Choose between 1 and 10 people.');
    const sv = await env.DB.prepare("SELECT id, name, price_cents, deposit_percent, kind FROM services WHERE slug = ? AND live = 1 AND kind IN ('drop_in','private','pass')").bind(input.serviceSlug).first<{ id: number; name: string; price_cents: number; deposit_percent: number }>();
    if (!sv) throw new CheckoutError('not_available', 'This class isn’t available.', 404);
    if (!isDate(input.date) || !isTime(input.time)) throw new CheckoutError('date', 'Choose a date and time.');
    if (!(await withinBookAhead(env, input.date))) throw new CheckoutError('date', 'That time isn’t available. Please choose another.');
    const slot = (await serviceSlots(env, sv.id, input.date, input.date, 2)).get(input.date)?.find((x) => x.time === input.time);
    if (!slot) throw new CheckoutError('date', 'That time isn’t available. Please choose another.');
    if (slot.left < input.seats) throw new CheckoutError('full', slot.left > 0 ? `Sorry — only ${slot.left} spot${slot.left > 1 ? 's are' : ' is'} left at that time.` : FULL, 409);
    return {
      kind: 'service', description: `${sv.name} — ${when(input.date, input.time)}`, unitCents: sv.price_cents, seats: input.seats, depositPercent: sv.deposit_percent, taxable: true,
      item: { serviceId: sv.id, date: input.date, time: input.time }, codeCtx: { kind: 'service' },
      hold: (orderId, customerId, _publicId, expires) => holdSlots(env, sv.id, [slot], input.seats, orderId, customerId, expires),
    };
  }
  if (input.kind === 'package') {
    const p = await env.DB.prepare('SELECT id, name, price_cents, session_service_id, sessions, line, hours, time_of_day, sessions_within_days, expires_after_days FROM packages WHERE slug = ? AND live = 1')
      .bind(input.packageSlug).first<{ id: number; name: string; price_cents: number; session_service_id: number; sessions: number; line: string; hours: number; time_of_day: string; sessions_within_days: number | null; expires_after_days: number | null }>();
    if (!p) throw new CheckoutError('not_available', 'This package isn’t available.', 404);
    const want = (input.slots ?? []).slice(0, 20).filter((x) => x && isDate(x.date) && isTime(x.time)).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
    const word = p.line === 'access' ? 'day' : 'session';
    if (!want.length || want.length !== (input.slots ?? []).length) throw new CheckoutError('date', p.sessions > 1 ? `Choose your ${p.sessions} ${word}s.` : 'Choose a date and time.');
    if (want.length > p.sessions || (!input.partial && want.length < p.sessions)) throw new CheckoutError('date', `Choose ${p.sessions} ${word}s (you chose ${want.length}).`);
    if (new Set(want.map((x) => `${x.date} ${x.time}`)).size !== want.length) throw new CheckoutError('date', 'You picked the same time twice. Please choose another time.');
    if (p.line === 'access' && new Set(want.map((x) => x.date)).size !== want.length) throw new CheckoutError('date', 'Choose a different day for each studio day.');
    const first = want[0].date, last = want[want.length - 1].date;
    // only dates the calendar offers (today … the book-ahead limit): keeps every lookup to a short, bounded range
    if (!(await withinBookAhead(env, first)) || !(await withinBookAhead(env, last))) throw new CheckoutError('date', 'One of the times you picked isn’t available. Please choose another.');
    if (p.sessions_within_days != null && last > addDays(first, p.sessions_within_days)) {
      throw new CheckoutError('date', `All ${word}s must be within ${p.sessions_within_days} days of the first one (by ${when(addDays(first, p.sessions_within_days))}).`);
    }
    if (p.expires_after_days != null && last > addDays(todayIn(env.TIMEZONE), p.expires_after_days)) {
      throw new CheckoutError('date', `All ${word}s must be within ${p.expires_after_days} days (by ${when(addDays(todayIn(env.TIMEZONE), p.expires_after_days))}).`);
    }
    const days = await serviceSlots(env, p.session_service_id, first, last, cfg.minHoursAhead);
    const slots = want.map((x) => days.get(x.date)?.find((s) => s.time === x.time));
    if (slots.some((s) => !s)) throw new CheckoutError('date', `One of the times you picked isn’t available. Choose times at least ${cfg.minHoursAhead} hours ahead.`);
    if (slots.some((s) => s!.left < 1)) throw new CheckoutError('full', FULL, 409);
    const list = want.map((x) => when(x.date, x.time)).join(' & ');
    return {
      kind: 'package', description: `${p.name} — ${list}`, unitCents: p.price_cents, seats: 1, depositPercent: 0, taxable: true,
      item: { serviceId: p.session_service_id, date: want[0].date, time: want[0].time, slots: want, packageId: p.id, sessions: p.sessions },
      codeCtx: { kind: 'package', packageLine: p.line, packageHours: p.hours, tod: p.time_of_day },
      hold: (orderId, customerId, _publicId, expires) => holdSlots(env, p.session_service_id, slots as Slot[], 1, orderId, customerId, expires),
    };
  }
  // gift card
  const amt = input.amountCents;
  if (!Number.isInteger(amt) || amt < cfg.giftMin * 100 || amt > cfg.giftMax * 100) throw new CheckoutError('amount', `Choose an amount from $${cfg.giftMin} to $${cfg.giftMax}.`);
  const pickup = input.delivery === 'pickup';
  if (pickup && !printedOffered(await giftConfig(env), amt / 100)) throw new CheckoutError('delivery', 'A printed card isn’t available for this amount. Please choose the e-gift card.');
  if (!pickup && input.deliverOn && (!isDate(input.deliverOn) || input.deliverOn < todayIn(env.TIMEZONE) || input.deliverOn > addDays(todayIn(env.TIMEZONE), 365))) throw new CheckoutError('deliver_on', 'Choose a delivery date within the next year.');
  return {
    kind: 'gift_card', description: pickup ? `Printed gift card $${amt / 100} — collect at the studio` : `Gift card $${amt / 100}`, unitCents: amt, seats: 1, depositPercent: 0, taxable: false,
    item: pickup ? { delivery: 'pickup' } : { delivery: 'email', recipientName: input.recipientName, recipientEmail: input.recipientEmail, message: input.message, deliverOn: input.deliverOn }, codeCtx: { kind: 'gift_card' },
    hold: async () => true,
  };
}

/** Is this a real date from today up to the book-ahead limit (Settings → booking rules)? */
async function withinBookAhead(env: Env, date: string): Promise<boolean> {
  const today = todayIn(env.TIMEZONE);
  return isDate(date) && date >= today && date <= addDays(today, await bookAheadDays(env));
}

export type CreatedOrder = { publicId: string; price: Price };

/** What is being bought, the code, and the price, all checked exactly as for a real order. */
async function priced(env: Env, input: ItemInput, codeRaw: string) {
  const cfg = await settings(env);
  const r = await resolve(env, input, cfg);
  const code = await lookupCode(env, codeRaw, r.codeCtx);
  const discount: Discount = code.type === 'coupon' ? { type: 'coupon', percent: code.percent, amountCents: code.amountCents } : code.type === 'reward' ? { type: 'reward' } : { type: 'none' };
  const price = priceOrder({ unitCents: r.unitCents, seats: r.seats, taxPercent: cfg.taxPercent, taxable: r.taxable, depositPercent: r.depositPercent, discount, giftBalanceCents: code.type === 'gift' ? code.balance : 0 });
  return { cfg, r, code, price };
}

export type Quote = { description: string; unitCents: number; seats: number; taxPercent: number; depositPercent: number; price: Price; code: AppliedCode };

/** The price the checkout shows while the customer types. Nothing is held and nothing is used up. */
export async function quoteOrder(env: Env, input: ItemInput, codeRaw: string): Promise<Quote> {
  const { cfg, r, code, price } = await priced(env, input, codeRaw);
  return { description: r.description, unitCents: r.unitCents, seats: r.seats, taxPercent: cfg.taxPercent, depositPercent: r.depositPercent, price, code };
}

export async function createOrder(env: Env, input: ItemInput, contact: Contact, codeRaw: string): Promise<CreatedOrder> {
  const { r, code, price } = await priced(env, input, codeRaw);

  // one customer per email. A returning customer's saved name is not changed by what they type (anyone can type any
  // email); the order keeps its own name and phone, and the studio can update the customer from "Also booked as".
  // A missing phone is filled in, since that only adds a way to reach them.
  await env.DB.prepare('INSERT INTO customers (name, email, phone) VALUES (?, ?, ?) ON CONFLICT(email) DO NOTHING').bind(contact.name, contact.email, contact.phone || null).run();
  if (contact.phone) await env.DB.prepare("UPDATE customers SET phone = ? WHERE email = ? AND (phone IS NULL OR phone = '')").bind(contact.phone, contact.email).run();
  const cust = await env.DB.prepare('SELECT id FROM customers WHERE email = ?').bind(contact.email).first<{ id: number }>();
  const publicId = randomId();
  const expires = isoIn(HOLD_MINUTES);
  const order = await env.DB.prepare(
    `INSERT INTO orders (public_id, customer_id, status, subtotal_cents, discount_cents, tax_cents, total_cents, due_now_cents, idempotency_key,
       kind, description, item, seats, deposit_percent, coupon_id, gift_card_id, gift_applied_cents, hold_expires_at, contact_name, contact_first, contact_phone)
     VALUES (?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
  ).bind(publicId, cust!.id, price.subtotal, price.discount, price.tax, price.total, price.dueNow, randomId(),
    r.kind, r.description, JSON.stringify({ ...r.item, contact, code: code.type === 'none' ? null : { type: code.type, code: code.code } }), r.seats, r.depositPercent,
    code.type === 'coupon' ? code.id : null, code.type === 'gift' || code.type === 'reward' ? code.id : null, price.giftApplied, expires,
    contact.name, contact.first || contact.name.split(' ')[0] || null, contact.phone || null).first<{ id: number }>();
  const held = await r.hold(order!.id, cust!.id, randomId(), expires);
  if (!held) {
    await env.DB.prepare('DELETE FROM orders WHERE id = ?').bind(order!.id).run();
    throw new CheckoutError('full', FULL, 409);
  }
  return { publicId, price };
}

// ------------------------------------------------------------------ after payment
export type OrderRow = {
  id: number; public_id: string; customer_id: number; status: string; kind: string; description: string; item: string; seats: number;
  subtotal_cents: number; discount_cents: number; tax_cents: number; total_cents: number; due_now_cents: number; paid_cents: number;
  gift_applied_cents: number; gift_card_id: number | null; coupon_id: number | null; idempotency_key: string; hold_expires_at: string | null;
  pay_attempts: number; deposit_percent: number; created_at: string; paid_at: string | null;
};

export async function getOrder(env: Env, publicId: string) {
  if (!/^[A-Za-z0-9_-]{16,32}$/.test(publicId)) return null;
  return env.DB.prepare('SELECT * FROM orders WHERE public_id = ?').bind(publicId).first<OrderRow>();
}

const codeChars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const newCode = (prefix: string) => prefix + Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => codeChars[b % codeChars.length]).join('');

/**
 * Marks an order paid exactly once and creates everything that follows (confirmed bookings, package,
 * gift card, reward codes, emails). Safe to call again (e.g. from a webhook): only the first call does anything.
 */
export async function finalizeOrder(env: Env, orderId: number, payment: { provider: string; ref: string | null; amount: number }): Promise<boolean> {
  const o = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first<OrderRow>();
  if (!o || o.status !== 'pending') return false;
  // Normally the code (gift card money, coupon use, free code) was already taken when payment started.
  // If a payment is confirmed by any other route, take it now so a gift card balance can never be used twice.
  if ((o.gift_card_id || o.coupon_id) && !(o as OrderRow & { code_redeemed?: number }).code_redeemed && !(await redeemCode(env, o))) {
    console.log(JSON.stringify({ event: 'code_unavailable_at_payment', order: o.id }));
  }
  const paid = o.gift_applied_cents + payment.amount;
  const status = paid >= o.total_cents ? 'paid' : 'part_paid';
  const item = JSON.parse(o.item);
  // Everything below runs as ONE database transaction. Each statement only acts while the order is still
  // 'pending'; the last statement flips it. So either all of it happens exactly once, or none of it does.
  const G = "EXISTS (SELECT 1 FROM orders WHERE id = ? AND status = 'pending')";
  const stmts: D1PreparedStatement[] = [
    env.DB.prepare(`UPDATE bookings SET status = 'confirmed', hold_expires_at = NULL WHERE order_id = ? AND status = 'held' AND ${G}`).bind(orderId, orderId),
  ];
  if (payment.amount > 0) stmts.push(env.DB.prepare(`INSERT OR IGNORE INTO payments (order_id, provider, provider_ref, amount_cents, status) SELECT ?, ?, ?, ?, 'completed' WHERE ${G}`).bind(orderId, payment.provider, payment.ref, payment.amount, orderId));
  if (o.gift_applied_cents > 0) stmts.push(env.DB.prepare(`INSERT INTO payments (order_id, provider, amount_cents, status) SELECT ?, 'gift_card', ?, 'completed' WHERE ${G}`).bind(orderId, o.gift_applied_cents, orderId));
  // booked a class they were waiting for → leave the waiting list
  if (o.kind === 'cohort') stmts.push(env.DB.prepare(`UPDATE bookings SET status = 'cancelled' WHERE status = 'waitlist' AND customer_id = ? AND cohort_id = (SELECT cohort_id FROM bookings WHERE order_id = ? LIMIT 1) AND ${G}`).bind(o.customer_id, orderId, orderId));
  if (o.kind === 'package') {
    stmts.push(env.DB.prepare(
      `INSERT INTO customer_packages (customer_id, package_id, order_id, sessions_total, first_session_date, expires_at)
       SELECT ?, p.id, ?, p.sessions, ?, CASE WHEN p.sessions_within_days IS NOT NULL THEN date(?, '+' || p.sessions_within_days || ' days')
                                             WHEN p.expires_after_days IS NOT NULL THEN date('now', '+' || p.expires_after_days || ' days') END
         FROM packages p WHERE p.id = ? AND ${G} ON CONFLICT DO NOTHING`,
    ).bind(o.customer_id, orderId, item.date, item.date, item.packageId, orderId));
    stmts.push(env.DB.prepare(`UPDATE bookings SET customer_package_id = (SELECT id FROM customer_packages WHERE order_id = ?) WHERE order_id = ? AND ${G}`).bind(orderId, orderId, orderId));
  }
  // "Printed card — collect at the studio": no code now; the studio gives a printed card when the buyer comes in.
  if (o.kind === 'gift_card' && item.delivery !== 'pickup') {
    stmts.push(env.DB.prepare(
      `INSERT INTO gift_cards (code, kind, initial_cents, balance_cents, purchaser_customer_id, recipient_name, recipient_email, message, deliver_on, order_id)
       SELECT ?, 'purchased', ?, ?, ?, ?, ?, ?, ?, ? WHERE ${G} ON CONFLICT DO NOTHING`,
    ).bind(newCode('PBT-GIFT-'), o.subtotal_cents, o.subtotal_cents, o.customer_id, item.recipientName || null, item.recipientEmail || null, item.message || null, item.deliverOn || null, orderId, orderId));
  }
  if (o.kind === 'cohort') stmts.push(...(await rewardCodeStatements(env, o, G)));
  stmts.push(env.DB.prepare(`INSERT OR IGNORE INTO outbox (kind, dedupe_key, payload) SELECT 'email', ?, ? WHERE ${G}`).bind(`order-confirmed:${o.public_id}`, JSON.stringify({ template: `${o.kind}.confirmed`, orderId }), orderId));
  stmts.push(env.DB.prepare(`INSERT OR IGNORE INTO outbox (kind, dedupe_key, payload) SELECT 'gcal_upsert', ?, ? WHERE ${G}`).bind(`gcal:${o.public_id}`, JSON.stringify({ orderId }), orderId));
  stmts.push(env.DB.prepare(
    "UPDATE orders SET status = ?, paid_cents = ?, paid_at = strftime('%Y-%m-%dT%H:%M:%SZ','now'), pay_lock_until = NULL WHERE id = ? AND status = 'pending' RETURNING id",
  ).bind(status, paid, orderId));
  const res = await env.DB.batch(stmts);
  const won = (res[res.length - 1].results ?? []).length > 0;
  if (won) console.log(JSON.stringify({ event: 'order_paid', kind: o.kind, amount: payment.amount, status }));
  return won;
}

/** Free open-studio codes for 6-week classes: valid immediately, expire N days after the first class. */
async function rewardCodeStatements(env: Env, o: OrderRow, guard: string): Promise<D1PreparedStatement[]> {
  const cfg = (await settings(env)).reward;
  const b = await env.DB.prepare('SELECT b.id, b.service_id, b.date, b.seats FROM bookings b WHERE b.order_id = ? AND b.cohort_id IS NOT NULL').bind(o.id).first<{ id: number; service_id: number; date: string; seats: number }>();
  if (!b || !(cfg.six_week_service_ids ?? []).includes(b.service_id)) return [];
  const expires = `${addDays(b.date, Number(cfg.expires_days_after_first_class ?? 16))}T23:59:59Z`;
  const stmts: D1PreparedStatement[] = [];
  for (let s = 0; s < b.seats; s++) {
    for (const [tod, n] of [['morning', cfg.morning_codes], ['evening', cfg.evening_codes]] as const) {
      for (let i = 0; i < Number(n ?? 0); i++) {
        stmts.push(env.DB.prepare(`INSERT INTO gift_cards (code, kind, reward_time_of_day, reward_source_booking_id, purchaser_customer_id, expires_at) SELECT ?, 'reward', ?, ?, ?, ? WHERE ${guard}`)
          .bind(newCode('PBT-OS-'), tod, b.id, o.customer_id, expires, o.id));
      }
    }
  }
  return stmts;
}

// ------------------------------------------------------------------ taking and giving back codes
/**
 * Takes what the order's code is worth (one coupon use, the gift card amount, or the free studio code) — at most once
 * per order, and only if it is still available. False means someone else used it first.
 */
export async function redeemCode(env: Env, o: OrderRow): Promise<boolean> {
  if (!o.gift_card_id && !o.coupon_id) return true;
  const claim = await env.DB.prepare('UPDATE orders SET code_redeemed = 1 WHERE id = ? AND code_redeemed = 0 RETURNING id').bind(o.id).first();
  if (!claim) return true; // already taken for this order by an earlier attempt
  const now = new Date().toISOString();
  const item = JSON.parse(o.item);
  let ok = true;
  if (o.coupon_id) {
    ok = !!(await env.DB.prepare('UPDATE coupons SET used = used + 1 WHERE id = ? AND active = 1 AND (max_uses IS NULL OR used < max_uses) AND (expires_at IS NULL OR expires_at >= ?) RETURNING id')
      .bind(o.coupon_id, todayIn(env.TIMEZONE)).first());
  } else if (item.code?.type === 'reward') {
    ok = !!(await env.DB.prepare("UPDATE gift_cards SET status = 'used' WHERE id = ? AND status = 'active' AND kind = 'reward' AND (expires_at IS NULL OR expires_at > ?) RETURNING id").bind(o.gift_card_id, now).first());
    if (ok) await env.DB.prepare("INSERT INTO gift_card_ledger (gift_card_id, order_id, delta_cents, reason) VALUES (?, ?, 0, 'reward redeemed')").bind(o.gift_card_id, o.id).run();
  } else if (o.gift_applied_cents > 0) {
    ok = !!(await env.DB.prepare(
      `UPDATE gift_cards SET balance_cents = balance_cents - ?, status = CASE WHEN balance_cents - ? = 0 THEN 'used' ELSE status END
        WHERE id = ? AND status = 'active' AND needs_activation = 0 AND balance_cents >= ? AND (expires_at IS NULL OR expires_at > ?) RETURNING id`,
    ).bind(o.gift_applied_cents, o.gift_applied_cents, o.gift_card_id, o.gift_applied_cents, now).first());
    if (ok) await env.DB.prepare("INSERT INTO gift_card_ledger (gift_card_id, order_id, delta_cents, reason) VALUES (?, ?, ?, 'redeemed')").bind(o.gift_card_id, o.id, -o.gift_applied_cents).run();
  }
  if (!ok) await env.DB.prepare('UPDATE orders SET code_redeemed = 0 WHERE id = ?').bind(o.id).run();
  return ok;
}

/**
 * Gives the code back after a failed or abandoned payment — at most once per order, and never once the order is paid.
 * 'closed' (the default): only for an order that has already been expired or cancelled.
 * 'declined': a card was just declined while this request holds the order's payment lock, so it is still pending.
 */
export async function restoreCode(env: Env, o: OrderRow, why: 'closed' | 'declined' = 'closed') {
  if (!o.gift_card_id && !o.coupon_id) return;
  const claim = await (why === 'declined'
    ? env.DB.prepare("UPDATE orders SET code_redeemed = 0 WHERE id = ? AND code_redeemed = 1 AND status = 'pending' AND pay_lock_until > ? RETURNING id").bind(o.id, new Date().toISOString())
    : env.DB.prepare("UPDATE orders SET code_redeemed = 0 WHERE id = ? AND code_redeemed = 1 AND status IN ('expired','cancelled') RETURNING id").bind(o.id)
  ).first();
  if (!claim) return;
  const item = JSON.parse(o.item);
  if (o.coupon_id) { await env.DB.prepare('UPDATE coupons SET used = MAX(0, used - 1) WHERE id = ?').bind(o.coupon_id).run(); return; }
  if (item.code?.type === 'reward') { await env.DB.prepare("UPDATE gift_cards SET status = 'active' WHERE id = ? AND status = 'used'").bind(o.gift_card_id).run(); return; }
  if (o.gift_applied_cents <= 0) return;
  await env.DB.batch([
    env.DB.prepare("UPDATE gift_cards SET balance_cents = balance_cents + ?, status = 'active' WHERE id = ?").bind(o.gift_applied_cents, o.gift_card_id),
    env.DB.prepare("INSERT INTO gift_card_ledger (gift_card_id, order_id, delta_cents, reason) VALUES (?, ?, ?, 'payment failed — restored')").bind(o.gift_card_id, o.id, o.gift_applied_cents),
  ]);
}

/**
 * Drops an unpaid order straight away and frees its seats (used when a checkout cannot continue).
 * One atomic step decides it: only a pending order with no payment in progress can be dropped. If a payment
 * or a free confirmation is running at the same moment, nothing is touched and this returns false.
 */
export async function abandonOrder(env: Env, o: OrderRow): Promise<boolean> {
  const now = new Date().toISOString();
  const gone = await env.DB.prepare(
    "UPDATE orders SET status = 'expired' WHERE id = ? AND status = 'pending' AND (pay_lock_until IS NULL OR pay_lock_until < ?) RETURNING id",
  ).bind(o.id, now).first();
  if (!gone) return false;
  await env.DB.prepare("UPDATE bookings SET status = 'cancelled', cancelled_at = ? WHERE order_id = ? AND status = 'held'").bind(now, o.id).run();
  await restoreCode(env, o);
  return true;
}

/** Releases seats from checkouts that were never paid. Run by the scheduled job. */
export async function expireHolds(env: Env) {
  const now = new Date().toISOString();
  const res = await env.DB.batch([
    // only unpaid checkouts, and never while that order's payment is in progress
    env.DB.prepare(`UPDATE bookings SET status = 'cancelled', cancelled_at = ? WHERE status = 'held' AND hold_expires_at < ?
      AND order_id IN (SELECT id FROM orders WHERE status IN ('pending','expired') AND (pay_lock_until IS NULL OR pay_lock_until < ?))`).bind(now, now, now),
    env.DB.prepare("UPDATE orders SET status = 'expired' WHERE status = 'pending' AND hold_expires_at < ? AND (pay_lock_until IS NULL OR pay_lock_until < ?)").bind(now, now),
    env.DB.prepare('DELETE FROM rate_limits WHERE window < ?').bind(Math.floor(Date.now() / 60000) - 1440),
    env.DB.prepare('DELETE FROM login_attempts WHERE created_at < ?').bind(new Date(Date.now() - 30 * 86400_000).toISOString()),
    env.DB.prepare('DELETE FROM admin_sessions WHERE expires_at < ?').bind(now),
    env.DB.prepare('DELETE FROM admin_setup_tokens WHERE expires_at < ?').bind(new Date(Date.now() - 7 * 86400_000).toISOString()),
  ]);
  const n = res[0].meta.changes ?? 0;
  if (n) console.log(JSON.stringify({ event: 'holds_expired', bookings: n }));
  // give back gift card money / coupon uses / free codes taken by checkouts that were never paid
  const { results } = await env.DB.prepare("SELECT * FROM orders WHERE status = 'expired' AND code_redeemed = 1 LIMIT 50").all<OrderRow>();
  for (const o of results) await restoreCode(env, o);
}

// ------------------------------------------------------------------ open studio packages: remaining sessions
export type PackageState = {
  id: number; packageName: string; sessionsTotal: number; used: number; firstDate: string | null; deadline: string | null;
  serviceId: number; status: string; sessions: { date: string; start_time: string; end_time: string }[];
};

export async function packageState(env: Env, orderId: number): Promise<PackageState | null> {
  const cp = await env.DB.prepare(
    `SELECT cp.id, p.name, cp.sessions_total, cp.first_session_date, cp.expires_at, cp.status, p.session_service_id
       FROM customer_packages cp JOIN packages p ON p.id = cp.package_id WHERE cp.order_id = ?`,
  ).bind(orderId).first<{ id: number; name: string; sessions_total: number; first_session_date: string | null; expires_at: string | null; status: string; session_service_id: number }>();
  if (!cp) return null;
  const { results } = await env.DB.prepare("SELECT date, start_time, end_time FROM bookings WHERE customer_package_id = ? AND status IN ('confirmed','attended') ORDER BY date, start_time").bind(cp.id).all<{ date: string; start_time: string; end_time: string }>();
  return { id: cp.id, packageName: cp.name, sessionsTotal: cp.sessions_total, used: results.length, firstDate: cp.first_session_date, deadline: cp.expires_at, serviceId: cp.session_service_id, status: cp.status, sessions: results };
}

/** Books one more session of a package. Enforces: sessions left, the 7/9-day window (or expiry), 48h notice, slot capacity. */
export async function bookPackageSession(env: Env, o: OrderRow, date: string, time: string): Promise<void> {
  if (!isDate(date) || !isTime(time) || !(await withinBookAhead(env, date))) throw new CheckoutError('date', 'Choose one of the listed times.');
  const st = await packageState(env, o.id);
  if (!st || st.status !== 'active') throw new CheckoutError('package', 'This package has no sessions left.', 409);
  if (st.used >= st.sessionsTotal) throw new CheckoutError('package', 'All sessions in this package are booked.', 409);
  if (st.deadline && date > st.deadline) throw new CheckoutError('package', `Sessions must be used by ${when(st.deadline)}.`);
  if (st.sessions.some((s) => s.date === date && s.start_time === time)) throw new CheckoutError('package', 'You already have that session.');
  const cfg = await settings(env);
  const slot = (await slotsFor(env, st.serviceId, date, cfg.minHoursAhead)).find((s) => s.time === time && s.left > 0);
  if (!slot) throw new CheckoutError('date', `That time isn’t available. Choose a time at least ${cfg.minHoursAhead} hours ahead.`);
  const now = new Date().toISOString();
  // One statement: still sessions left + seat free + within the window. Concurrent clicks can't overbook.
  const bookingCode = randomId();
  const row = await env.DB.prepare(
    `INSERT INTO bookings (public_id, customer_id, order_id, service_id, customer_package_id, date, start_time, end_time, seats, status)
     SELECT ?, cp.customer_id, ?, s.id, cp.id, ?, ?, ?, 1, 'confirmed' FROM customer_packages cp, services s
      WHERE cp.id = ? AND s.id = ? AND cp.status = 'active' AND (cp.expires_at IS NULL OR ? <= cp.expires_at)
        AND cp.sessions_total > (SELECT COUNT(*) FROM bookings WHERE customer_package_id = cp.id AND status IN ('confirmed','attended'))
        AND s.capacity >= 1 + COALESCE((SELECT SUM(b.seats) FROM bookings b WHERE b.service_id = s.id AND b.date = ? AND b.start_time = ? AND b.cohort_id IS NULL
              AND (b.status IN ('confirmed','attended') OR (b.status = 'held' AND b.hold_expires_at > ?))), 0)
     RETURNING id`,
  ).bind(bookingCode, o.id, date, time, slot.end, st.id, st.serviceId, date, date, time, now).first();
  if (!row) throw new CheckoutError('full', 'That session was just taken, or your package is fully booked.', 409);
  if (st.used + 1 >= st.sessionsTotal) await env.DB.prepare("UPDATE customer_packages SET status = 'used' WHERE id = ?").bind(st.id).run();
  await env.DB.prepare("INSERT OR IGNORE INTO outbox (kind, dedupe_key, payload) VALUES ('email', ?, ?), ('gcal_upsert', ?, ?)")
    .bind(`pkg-session:${bookingCode}`, JSON.stringify({ template: 'booking.confirmed', bookingId: row.id }), `gcal-b:${bookingCode}`, JSON.stringify({ bookingId: row.id })).run();
}
