// Public checkout: /book/... (choose → details → hold), /order/:id (pay or confirmation), /api/orders/:id/pay, Square webhook.
import { isEmail } from '../notify/mime';
import { Hono, type Context } from 'hono';
import type { Child } from 'hono/jsx';
import type { Env } from '../env';
import { getSettings } from '../db/content';
import { Layout } from '../views/layout';
import { Arrow } from '../views/home';
import { addDays, classWeeks, formatDate, formatTime, money, todayIn } from '../lib/format';
import { clientIp, overLimit, rateLimited, sameOrigin as sameOriginReq, turnstileOk, turnstileOn } from '../lib/security';
import {
  CheckoutError, bookPackageSession, createOrder, finalizeOrder, getOrder, packageState, redeemCode, restoreCode, type Contact, type ItemInput, type OrderRow,
} from './orders';
import { createPayment, refundPayment, sdkUrl, squareReady, verifyWebhook } from './square';
import { giftConfig, giftWords, printedOffered, type CheckoutWords } from './printed';
import { Calendar, firstMonth, monthData, type CalCfg, type Pick } from './calendar';
import { serviceSlots } from './avail';
import { isDate, isTime } from './time';

type C = Context<{ Bindings: Env }>;
const book = new Hono<{ Bindings: Env }>();

const sameOrigin = (c: C) => sameOriginReq(c.req.raw);
const EMAIL = { test: isEmail };
const fd = (d: string) => formatDate(d, { weekday: 'short', month: 'short', day: 'numeric' });

async function page(c: C, title: string, body: Child, status = 200, extraHead?: Child) {
  const settings = await getSettings(c.env);
  c.header('Cache-Control', 'no-store');
  c.header('X-Robots-Tag', 'noindex');
  return c.html('<!doctype html>' + (
    <Layout settings={settings} title={`${title} — ${settings.studio.short_name}`} path={new URL(c.req.url).pathname} siteUrl={c.env.PUBLIC_URL || new URL(c.req.url).origin} noindex>
      {extraHead}
      <section class="co"><div class="wrap co-wrap">{body}</div></section>
    </Layout>
  ), status as any);
}

// ------------------------------------------------------------------ what is being booked (title, price, choices)
type Ctx = { weeks?: { week: number; date: string }[]; kind: ItemInput['kind']; title: string; sub: string; unit: number; unitLabel: string; deposit: number; maxSeats: number; back: string;
  pick?: { label: string; options: { value: string; label: string; sub?: string; disabled?: boolean; href: string; on: boolean }[] };
  pick2?: { label: string; options: { value: string; label: string; sub?: string; disabled?: boolean; href: string; on: boolean }[] };
  hidden: Record<string, string>; ready: boolean; full?: boolean;
  /** month calendar (drop-in style classes, events, Open Studio) and, for packages, the sessions picked */
  cal?: CalCfg; slots?: string[];
  /** gift cards: this amount can also be a printed card collected at the studio */
  printed?: { words: CheckoutWords } };

/** The month calendar for a booking page, with the choices from the address (or from a form sent back). */
async function calFor(c: C, o: Omit<CalCfg, 'month' | 'picked' | 'date'> & { what: { event?: number; service?: number; minHours: number } }, pre?: Pre): Promise<CalCfg | null> {
  const q = (k: string) => c.req.query(k) ?? '';
  let picked: Pick[] = pre?.picked ?? (o.kind === 'package' ? (c.req.queries('s') ?? []).map(parsePick).filter((x): x is Pick => !!x) : []);
  let date = pre?.date !== undefined ? pre.date : isDate(q('date')) ? q('date') : null;
  if (!pre?.picked && o.kind !== 'package' && date && isTime(q('time'))) picked = [{ date, time: q('time') }];
  if (!pre?.picked && o.kind === 'package' && o.need === 1 && date && isTime(q('time'))) picked = [{ date, time: q('time') }];
  picked = picked.slice(0, o.need);
  const month = await firstMonth(c.env, o.what, pre ? '' : q('m'), date ?? picked[0]?.date ?? null);
  if (!month) return null;
  const free = (p: Pick) => (month.days[p.date] ?? []).some((t) => t[0] === p.time && t[2] > 0);
  // a pick in the month shown must still be free; picks in other months are checked again at "Continue"
  picked = picked.filter((p) => p.date.slice(0, 7) !== month.m || free(p));
  if (date && date.slice(0, 7) !== month.m) date = null;
  // one time only that day (most events): choosing the day chooses the time — but never after a refused booking,
  // so a customer whose time just filled up is not silently given a different one
  if (o.need === 1 && date && !picked.length && !pre) { const ts = (month.days[date] ?? []).filter((t) => t[2] > 0); if (ts.length === 1) picked = [{ date, time: ts[0][0] }]; }
  return { ...o, month, picked, date };
}

/** Choices that come back with the form after a mistake (instead of from the address). */
type Pre = { date?: string | null; picked?: Pick[] };
const parsePick = (v: string): Pick | null => { const [date, time] = v.split('_'); return isDate(date) && isTime(time) ? { date, time } : null; };
const minHoursFor = async (env: Env) => {
  const rules = await env.DB.prepare("SELECT value FROM settings WHERE key = 'booking_rules'").first<{ value: string }>();
  return Number(rules ? JSON.parse(rules.value).open_studio_min_hours_ahead : 48);
};
const pickText = (ps: Pick[]) => ps.map((p) => `${fd(p.date)} · ${formatTime(p.time)}`).join(' & ');

async function context(c: C, kind: string, ref: string, pre?: Pre): Promise<Ctx | null> {
  const env = c.env;
  const q = (k: string) => c.req.query(k) ?? '';
  const today = todayIn(env.TIMEZONE);
  if (kind === 'cohort') {
    const co = await env.DB.prepare(
      `SELECT c.id, c.start_date, c.start_time, c.weeks, c.capacity, c.status, s.name, s.level, s.price_cents, s.deposit_percent, s.page_slug,
              COALESCE((SELECT SUM(seats) FROM bookings b WHERE b.cohort_id = c.id AND (b.status IN ('confirmed','attended') OR (b.status='held' AND b.hold_expires_at > ?))),0) taken
         FROM cohorts c JOIN services s ON s.id = c.service_id WHERE c.id = ? AND s.live = 1`,
    ).bind(new Date().toISOString(), Number(ref)).first<{ id: number; start_date: string; start_time: string; weeks: number; capacity: number; status: string; name: string; level: string; price_cents: number; deposit_percent: number; page_slug: string; taken: number }>();
    if (!co || co.start_date < today) return null;
    const left = co.capacity - co.taken;
    return { kind: 'cohort', title: co.name, sub: `${co.weeks > 1 ? `${co.weeks} weeks from ` : ''}${fd(co.start_date)} · ${formatTime(co.start_time)}`, unit: co.price_cents, unitLabel: 'per person',
      weeks: co.weeks > 1 ? classWeeks(co.start_date, co.weeks) : undefined,
      deposit: co.deposit_percent, maxSeats: Math.max(1, Math.min(7, left)), back: `/${co.page_slug}`, hidden: { cohortId: String(co.id) }, ready: left > 0 && co.status === 'open', full: left <= 0 || co.status !== 'open' };
  }
  if (kind === 'event') {
    const ev = await env.DB.prepare('SELECT id, slug, name, price_cents, deposit_percent, page_slug, capacity FROM events WHERE slug = ? AND live = 1').bind(ref).first<{ id: number; slug: string; name: string; price_cents: number; deposit_percent: number; page_slug: string; capacity: number }>();
    if (!ev) return null;
    const cal = await calFor(c, { kind: 'event', what: { event: ev.id, minHours: 0 }, src: `/book/event/${encodeURIComponent(ev.slug)}/month`, need: 1, word: 'time', within: null, by: null, distinct: false }, pre);
    const sel = cal?.picked[0] ? cal.month.days[cal.picked[0].date]?.find((t) => t[0] === cal.picked[0].time) : undefined;
    return { kind: 'event', title: ev.name, sub: cal?.picked.length ? pickText(cal.picked) : 'Choose a date', unit: ev.price_cents, unitLabel: 'per guest', deposit: ev.deposit_percent,
      maxSeats: Math.max(1, Math.min(20, sel?.[2] ?? ev.capacity)), back: `/${ev.page_slug}`,
      hidden: { eventSlug: ev.slug, date: cal?.picked[0]?.date ?? '', time: cal?.picked[0]?.time ?? '' }, ready: !!cal?.picked.length, cal: cal ?? undefined };
  }
  if (kind === 'service') {
    const sv = await env.DB.prepare("SELECT id, name, price_cents, deposit_percent, capacity, page_slug FROM services WHERE slug = ? AND live = 1 AND kind IN ('drop_in','private','pass')").bind(ref).first<{ id: number; name: string; price_cents: number; deposit_percent: number; capacity: number; page_slug: string }>();
    if (!sv) return null;
    const cal = await calFor(c, { kind: 'service', what: { service: sv.id, minHours: 2 }, src: `/book/service/${encodeURIComponent(ref)}/month`, need: 1, word: 'time', within: null, by: null, distinct: false }, pre);
    const sel = cal?.picked[0] ? cal.month.days[cal.picked[0].date]?.find((t) => t[0] === cal.picked[0].time) : undefined;
    return { kind: 'service', title: sv.name, sub: cal?.picked.length ? pickText(cal.picked) : 'Choose a date and time', unit: sv.price_cents, unitLabel: sv.capacity === 1 ? 'per booking' : 'per person',
      deposit: sv.deposit_percent, maxSeats: Math.max(1, Math.min(10, sel?.[2] ?? sv.capacity)), back: `/${sv.page_slug}`,
      hidden: { serviceSlug: ref, date: cal?.picked[0]?.date ?? '', time: cal?.picked[0]?.time ?? '' }, ready: !!cal?.picked.length, cal: cal ?? undefined };
  }
  if (kind === 'package') {
    const p = await env.DB.prepare('SELECT name, price_cents, session_service_id, sessions, line, sessions_within_days, expires_after_days FROM packages WHERE slug = ? AND live = 1').bind(ref)
      .first<{ name: string; price_cents: number; session_service_id: number; sessions: number; line: string; sessions_within_days: number | null; expires_after_days: number | null }>();
    if (!p) return null;
    const word = p.line === 'access' ? 'day' : 'session';
    const cal = await calFor(c, { kind: 'package', what: { service: p.session_service_id, minHours: await minHoursFor(env) }, src: `/book/package/${encodeURIComponent(ref)}/month`, need: p.sessions, word,
      within: p.sessions_within_days, by: p.expires_after_days != null ? addDays(today, p.expires_after_days) : null, distinct: p.line === 'access' }, pre);
    const picked = cal?.picked ?? [];
    return { kind: 'package', title: p.name, sub: picked.length ? pickText(picked) : p.sessions > 1 ? `Choose your ${p.sessions} ${word}s` : 'Choose your session', unit: p.price_cents, unitLabel: 'package',
      deposit: 0, maxSeats: 1, back: '/open-studio', hidden: { packageSlug: ref }, slots: picked.map((x) => `${x.date}_${x.time}`), ready: picked.length === p.sessions, cal: cal ?? undefined };
  }
  if (kind === 'gift-card') {
    const raw = q('amount');
    const amt = /^\d{2,4}$/.test(raw) ? Number(raw) : /^\d{2,4}$/.test(q('custom')) ? Number(q('custom')) : 100;
    const printed = printedOffered(await giftConfig(c.env), amt) ? { words: (await giftWords(c.env)).checkout } : undefined;
    return { kind: 'gift_card', title: 'Experience gift card', sub: printed ? `$${amt} · by email or printed` : `$${amt} · sent by email`, unit: amt * 100, unitLabel: 'no GST', deposit: 0, maxSeats: 1, back: '/gift-cards', hidden: { amount: String(amt) }, ready: true, printed };
  }
  return null;
}

function Pills({ p }: { p: NonNullable<Ctx['pick']> }) {
  return (
    <div class="co-pick">
      <p class="bk-label">{p.label}</p>
      <div class="bk-pills co-pills">
        {p.options.length === 0 && <p class="co-empty">No times are open in the next few weeks. <a href="/contact">Ask the studio</a>.</p>}
        {p.options.map((o) => o.disabled
          ? <span class="bk-pill is-full"><span class="bk-pill-big">{o.label}</span>{o.sub && <span class="bk-pill-bottom">{o.sub}</span>}</span>
          : <a class={`bk-pill${o.on ? ' is-on' : ''}`} href={o.href}><span class="bk-pill-big">{o.label}</span>{o.sub && <span class="bk-pill-bottom">{o.sub}</span>}</a>)}
      </div>
    </div>
  );
}

function CheckoutForm({ ctx, action, values, errors, settings, siteKey }: { ctx: Ctx; action: string; values: Record<string, string>; errors: Record<string, string>; settings: { tax: { name: string } }; siteKey?: string }) {
  const err = (k: string) => errors[k] && <span class="field-error">{errors[k]}</span>;
  const gift = ctx.kind === 'gift_card';
  return (
    <form class="site-form co-form" method="post" action={action} novalidate>
      {errors._ && <p class="form-error" role="alert">{errors._}</p>}
      {errors.delivery && !ctx.printed && <p class="form-error" role="alert">{errors.delivery}</p>}
      {Object.entries(ctx.hidden).map(([k, v]) => <input type="hidden" name={k} value={v} data-h={k} />)}
      {ctx.cal && <div data-slots>{(ctx.slots ?? []).map((v) => <input type="hidden" name="slot" value={v} />)}</div>}
      {gift && ctx.printed && <>
        <p class="co-step">{ctx.printed.words.heading}</p>
        <div class="co-how" role="radiogroup" aria-label={ctx.printed.words.heading}>
          <label class="co-for-opt"><input type="radio" name="delivery" value="email" checked={values.delivery !== 'pickup'} /><span><b>{ctx.printed.words.email_title}</b><small>{ctx.printed.words.email_text}</small></span></label>
          <label class="co-for-opt"><input type="radio" name="delivery" value="pickup" checked={values.delivery === 'pickup'} /><span><b>{ctx.printed.words.printed_title}</b><small>{ctx.printed.words.printed_text}</small></span></label>
        </div>
        {err('delivery')}
      </>}
      <div class="co-gift-email">
      <p class="co-step">{gift ? '1 · Who is it for?' : '2 · Your details'}</p>
      {gift && <>
        <div class="co-for" role="radiogroup" aria-label="Who is the gift card for?">
          <label class="co-for-opt"><input type="radio" name="giftFor" value="someone" checked={values.giftFor !== 'me'} /><span><b>Someone else</b><small>We email it to them</small></span></label>
          <label class="co-for-opt"><input type="radio" name="giftFor" value="me" checked={values.giftFor === 'me'} /><span><b>Myself</b><small>We email it to you</small></span></label>
        </div>
        <div class="co-recipient">
          <label><span>Recipient’s name *</span><input name="recipientName" value={values.recipientName ?? ''} maxlength={80} autocomplete="off" />{err('recipientName')}</label>
          <label><span>Recipient’s email *</span><input type="email" name="recipientEmail" value={values.recipientEmail ?? ''} maxlength={200} autocomplete="off" />{err('recipientEmail')}</label>
          <label><span>Message <span class="opt">(optional)</span></span><textarea name="message" rows={3} maxlength={400}>{values.message ?? ''}</textarea></label>
          <label><span>Send on <span class="opt">(leave empty to send now)</span></span><input type="date" name="deliverOn" value={values.deliverOn ?? ''} />{err('deliverOn')}</label>
        </div>
        <p class="co-note co-self-note">Your gift card code is shown as soon as you pay, and emailed to you. Use it yourself whenever you book.</p>
      </>}
      </div>
      {gift && ctx.printed && <p class="co-note co-pickup-note">{ctx.printed.words.ready_text}</p>}
      {gift && <p class="co-step">2 · Your details</p>}
      <label><span>Your name *</span><input name="name" value={values.name ?? ''} maxlength={120} autocomplete="name" required />{err('name')}</label>
      <label><span>Email *</span><input type="email" name="email" value={values.email ?? ''} maxlength={200} autocomplete="email" required />{err('email')}</label>
      <label><span>Phone {gift ? <span class="opt">(optional)</span> : '*'}</span><input type="tel" name="phone" value={values.phone ?? ''} maxlength={40} autocomplete="tel" />{err('phone')}</label>
      {ctx.maxSeats > 1 && (
        <label><span>{ctx.kind === 'event' ? 'Number of guests' : 'Number of people'}</span>
          <select name="seats">{Array.from({ length: ctx.maxSeats }, (_, i) => i + 1).map((n) => <option value={String(n)} selected={String(n) === (values.seats ?? '1')}>{n}</option>)}</select>{err('seats')}</label>
      )}
      <label><span>Gift card, coupon or free studio code <span class="opt">(optional)</span></span><input name="code" value={values.code ?? ''} maxlength={32} autocomplete="off" />{err('code')}</label>
      <label class="co-check"><input type="checkbox" name="agree" checked={values.agree === 'on'} /> <span>I agree to the <a href="/refund-policy" target="_blank" rel="noopener">refund policy</a> and <a href="/privacy" target="_blank" rel="noopener">privacy policy</a>.</span></label>{err('agree')}
      {siteKey && <><div class="cf-turnstile" data-sitekey={siteKey} data-theme="light"></div><script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script></>}
      <div class="hp" aria-hidden="true"><label>Leave this empty<input type="text" name="website" tabindex={-1} autocomplete="off" /></label></div>
      {ctx.cal && <p class="co-picked" data-picked aria-live="polite">{ctx.ready ? <>You picked: <b>{ctx.sub}</b></> : <>{ctx.cal.need > 1 ? `Pick all ${ctx.cal.need} ${ctx.cal.word}s above to continue.` : 'Pick a date and time above to continue.'}</>}</p>}
      <button class="bk-cta" type="submit"><span>Continue to payment</span><Arrow /></button>
      <p class="co-note">Your spot is held for 15 minutes while you pay. Prices before {settings.tax.name}; {settings.tax.name} is added on the next step{gift ? ' (gift cards have no GST)' : ''}.</p>
    </form>
  );
}

/** Week 1 … Week 6 with the date of each class. */
function ClassDates({ weeks }: { weeks: { week: number; date: string }[] }) {
  return (
    <div class="bk-weeks co-weeks">
      <p class="bk-weeks-h">{weeks.length}-Week Program</p>
      <ol aria-label="Class dates">{weeks.map((w) => <li>Week {w.week}: <b>{formatDate(w.date, { month: 'short', day: 'numeric' })}</b></li>)}</ol>
    </div>
  );
}

function Summary({ ctx, settings }: { ctx: Ctx; settings: { tax: { name: string } } }) {
  return (
    <aside class="co-sum">
      <p class="co-sum-label">You’re booking</p>
      <h1>{ctx.title}</h1>
      <p class="co-sum-sub">{ctx.sub}</p>
      <p class="co-sum-price"><b>{money(ctx.unit)}</b> <small>{ctx.unitLabel}{ctx.kind !== 'gift_card' ? ` +${settings.tax.name}` : ''}</small></p>
      {ctx.weeks && <ClassDates weeks={ctx.weeks} />}
      {ctx.deposit > 0 && <p class="co-sum-dep">Pay a {ctx.deposit}% deposit today, the rest before your session.</p>}
      <a class="co-back" href={ctx.back}>← Back</a>
    </aside>
  );
}

// ------------------------------------------------------------------ GET /book/:kind/:ref
const KINDS = ['cohort', 'event', 'service', 'package'];
async function bookPage(c: C, kind: string, ref: string, values: Record<string, string> = {}, errors: Record<string, string> = {}, status = 200, pre?: Pre) {
  const ctx = await context(c, kind, ref, pre);
  if (!ctx) return page(c, 'Not available', <div class="co-msg"><h1>This isn’t available any more</h1><p>It may be full or no longer scheduled.</p><a class="bk-cta" href="/classes"><span>See all classes</span><Arrow /></a></div>, 404);
  const settings = await getSettings(c.env);
  if (kind === 'cohort' && (ctx.full || c.req.query('waitlist') === '1')) return waitlistPage(c, ctx, ref, values, errors, status);
  // The amount travels in the address too, so the form keeps it when it comes back with a mistake to fix.
  const action = kind === 'gift-card' ? `/book/gift-card?amount=${encodeURIComponent(ctx.hidden.amount ?? '')}` : `/book/${kind}/${encodeURIComponent(ref)}`;
  const siteKey = turnstileOn(c.env) ? c.env.TURNSTILE_SITE_KEY : undefined;
  return page(c, `Book — ${ctx.title}`, (
    <>
      <Summary ctx={ctx} settings={settings} />
      <div class="co-main">
        {ctx.cal ? <>
          {/* the calendar, then the details form (kept when a time fills up, so nobody types it all again) */}
          <Calendar cal={ctx.cal} />
          <CheckoutForm siteKey={siteKey} ctx={ctx} action={action} values={values} errors={errors} settings={settings} />
          <script src="/js/book.js" defer />
        </> : <>
          {/* the time filled up while they were filling in the form: the form is gone, so say why above the dates */}
          {!ctx.ready && errors._ && <p class="form-error" role="alert">{errors._}</p>}
          {ctx.ready ? <CheckoutForm siteKey={siteKey} ctx={ctx} action={action} values={values} errors={errors} settings={settings} /> : null}
        </>}
      </div>
    </>
  ), status);
}

function waitlistPage(c: C, ctx: Ctx, ref: string, values: Record<string, string>, errors: Record<string, string>, status: number) {
  const err = (k: string) => errors[k] && <span class="field-error">{errors[k]}</span>;
  return getSettings(c.env).then((settings) => page(c, 'Join the waiting list', (
    <>
      <Summary ctx={{ ...ctx, sub: `${ctx.sub} · class full` }} settings={settings} />
      <div class="co-main">
        <form class="site-form co-form" method="post" action={`/book/cohort/${encodeURIComponent(ref)}/waitlist`} novalidate>
          <p class="co-step">Join the waiting list</p>
          <p class="co-note">If a spot opens we’ll email you straight away. Nothing is charged now.</p>
          {errors._ && <p class="form-error">{errors._}</p>}
          <label><span>Your name *</span><input name="name" value={values.name ?? ''} maxlength={120} autocomplete="name" />{err('name')}</label>
          <label><span>Email *</span><input type="email" name="email" value={values.email ?? ''} maxlength={200} autocomplete="email" />{err('email')}</label>
          <label><span>Phone *</span><input type="tel" name="phone" value={values.phone ?? ''} maxlength={40} autocomplete="tel" />{err('phone')}</label>
          <div class="hp" aria-hidden="true"><label>Leave this empty<input type="text" name="website" tabindex={-1} autocomplete="off" /></label></div>
          <button class="bk-cta" type="submit"><span>Join the waiting list</span><Arrow /></button>
        </form>
      </div>
    </>
  ), status));
}

for (const k of KINDS) book.get(`/book/${k}/:ref{[A-Za-z0-9-]{1,80}}`, (c) => bookPage(c, k, c.req.param('ref')));
book.get('/book/gift-card', (c) => bookPage(c, 'gift-card', 'gift'));

// ------------------------------------------------------------------ POST /book/... → create order + hold
function readContact(b: Record<string, unknown>, requirePhone: boolean) {
  const s = (k: string, max: number) => (typeof b[k] === 'string' ? (b[k] as string).trim().slice(0, max) : '');
  const v = { name: s('name', 120), email: s('email', 200).toLowerCase(), phone: s('phone', 40), code: s('code', 32), seats: s('seats', 3) || '1', agree: b.agree === 'on' ? 'on' : '',
    recipientName: s('recipientName', 80), recipientEmail: s('recipientEmail', 200).toLowerCase(), message: s('message', 400), deliverOn: s('deliverOn', 10),
    giftFor: b.giftFor === 'me' ? 'me' : 'someone', delivery: b.delivery === 'pickup' ? 'pickup' : 'email' };
  const e: Record<string, string> = {};
  if (!v.name) e.name = 'Please enter your name.';
  if (!EMAIL.test(v.email)) e.email = 'Please enter a valid email.';
  if (requirePhone && !/^[+\d][\d\s().-]{6,}$/.test(v.phone)) e.phone = 'Please enter a phone number.';
  else if (v.phone && !/^[+\d][\d\s().-]{6,}$/.test(v.phone)) e.phone = 'Please enter a valid phone number.';
  return { v, e };
}

async function handleBook(c: C, kind: string, ref: string) {
  if (!sameOrigin(c)) return c.text('Forbidden', 403);
  if (await rateLimited(c.env, `book:${clientIp(c.req.raw)}`, 20, 600)) return c.text('Too many attempts. Please wait a few minutes.', 429);
  const b = await c.req.parseBody({ all: true });
  const str = (k: string) => { const x = b[k]; const v = Array.isArray(x) ? x[0] : x; return typeof v === 'string' ? v : ''; };
  // the times chosen in the calendar come back with the form if something needs fixing
  const posted: Pick[] = kind === 'package'
    ? (Array.isArray(b.slot) ? b.slot : [b.slot]).filter((x): x is string => typeof x === 'string').slice(0, 10).map(parsePick).filter((x): x is Pick => !!x)
    : isDate(str('date')) && isTime(str('time')) ? [{ date: str('date'), time: str('time') }] : [];
  const pre: Pre | undefined = kind === 'cohort' || kind === 'gift-card' ? undefined : { date: posted[posted.length - 1]?.date ?? null, picked: posted };
  if (typeof b.website === 'string' && b.website) return c.redirect('/', 303);
  const gift = kind === 'gift-card';
  const { v, e } = readContact(b, !gift);
  if (v.agree !== 'on') e.agree = 'Please agree to the refund policy.';
  const pickup = gift && v.delivery === 'pickup';
  const forSelf = gift && v.giftFor === 'me';
  if (gift && !forSelf && !pickup) { if (!v.recipientName) e.recipientName = 'Who is it for?'; if (!EMAIL.test(v.recipientEmail)) e.recipientEmail = 'Please enter the recipient’s email.'; }
  if (Object.keys(e).length) return bookPage(c, kind, ref, v, e, 400, pre);
  const ip = clientIp(c.req.raw);
  if (!(await turnstileOk(c.env, b['cf-turnstile-response'], ip))) return bookPage(c, kind, ref, v, { _: 'Please complete the “I’m human” check and try again.' }, 400, pre);
  // guessing codes: a few wrong tries per address, then a pause
  if (v.code && (await overLimit(c.env, `codefail:${ip}`, 6, 900))) return bookPage(c, kind, ref, v, { code: 'Too many wrong codes. Please wait 15 minutes, or contact the studio.' }, 429, pre);
  const seats = Number(v.seats);
  let input: ItemInput;
  if (kind === 'cohort') input = { kind: 'cohort', cohortId: Number(ref), seats };
  else if (kind === 'event') input = { kind: 'event', eventSlug: ref, date: str('date'), seats };
  else if (kind === 'service') input = { kind: 'service', serviceSlug: ref, date: str('date'), time: str('time'), seats };
  else if (kind === 'package') input = { kind: 'package', packageSlug: ref, slots: posted };
  // "For myself": the buyer is the recipient — no message, no delivery date, one email with the code.
  else input = pickup
    ? { kind: 'gift_card', amountCents: Number(str('amount')) * 100, recipientName: '', recipientEmail: '', message: '', deliverOn: null, delivery: 'pickup' }
    : forSelf
    ? { kind: 'gift_card', amountCents: Number(str('amount')) * 100, recipientName: v.name, recipientEmail: v.email, message: '', deliverOn: null }
    : { kind: 'gift_card', amountCents: Number(str('amount')) * 100, recipientName: v.recipientName, recipientEmail: v.recipientEmail, message: v.message, deliverOn: v.deliverOn || null };
  try {
    const contact: Contact = { name: v.name, email: v.email, phone: v.phone };
    const { publicId } = await createOrder(c.env, input, contact, v.code);
    return c.redirect(`/order/${publicId}`, 303);
  } catch (err) {
    if (err instanceof CheckoutError) {
      if (err.code === 'code_invalid') await rateLimited(c.env, `codefail:${ip}`, 6, 900);
      const field = err.code.startsWith('code') ? 'code' : err.code === 'seats' ? 'seats' : err.code === 'deliver_on' ? 'deliverOn' : err.code === 'delivery' ? 'delivery' : '_';
      // a time filled up: the details stay; the calendar drops times that are now full and shows that day again
      return bookPage(c, kind, ref, v, { [field]: err.message }, err.status, pre);
    }
    throw err;
  }
}
// One month of times as JSON, for the calendar (fetched when the customer moves to another month, the next month
// in the background, and again quietly when the page has been open a while). Reads only; nothing is held.
book.get('/book/:kind{service|package|event}/:ref{[A-Za-z0-9-]{1,80}}/month', async (c) => {
  const env = c.env; const kind = c.req.param('kind'); const ref = c.req.param('ref');
  c.header('Cache-Control', 'no-store');
  c.header('X-Robots-Tag', 'noindex');
  const m = c.req.query('m') ?? '';
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) return c.json({ error: 'month' }, 400);
  let what: { event?: number; service?: number; minHours: number } | null = null;
  if (kind === 'event') { const r = await env.DB.prepare('SELECT id FROM events WHERE slug = ? AND live = 1').bind(ref).first<{ id: number }>(); if (r) what = { event: r.id, minHours: 0 }; }
  else if (kind === 'service') { const r = await env.DB.prepare("SELECT id FROM services WHERE slug = ? AND live = 1 AND kind IN ('drop_in','private','pass')").bind(ref).first<{ id: number }>(); if (r) what = { service: r.id, minHours: 2 }; }
  else { const r = await env.DB.prepare('SELECT session_service_id id FROM packages WHERE slug = ? AND live = 1').bind(ref).first<{ id: number }>(); if (r) what = { service: r.id, minHours: await minHoursFor(env) }; }
  if (!what) return c.json({ error: 'not_found' }, 404);
  const md = await monthData(env, what, m);
  return md ? c.json(md) : c.json({ error: 'outside' }, 404);
});

for (const k of KINDS) book.post(`/book/${k}/:ref{[A-Za-z0-9-]{1,80}}`, (c) => handleBook(c, k, c.req.param('ref')));
book.post('/book/gift-card', (c) => handleBook(c, 'gift-card', 'gift'));

book.post('/book/cohort/:ref{[0-9]{1,9}}/waitlist', async (c) => {
  if (!sameOrigin(c)) return c.text('Forbidden', 403);
  if (await rateLimited(c.env, `book:${clientIp(c.req.raw)}`, 20, 600)) return c.text('Too many attempts. Please wait a few minutes.', 429);
  const b = await c.req.parseBody();
  if (typeof b.website === 'string' && b.website) return c.redirect('/', 303);
  const { v, e } = readContact(b, true);
  const ref = c.req.param('ref');
  if (Object.keys(e).length) return bookPage(c, 'cohort', ref, v, e, 400);
  const co = await c.env.DB.prepare("SELECT c.id, c.service_id, c.start_date, c.start_time FROM cohorts c WHERE c.id = ? AND c.status = 'open' AND c.start_date >= ?").bind(Number(ref), todayIn(c.env.TIMEZONE)).first<{ id: number; service_id: number; start_date: string; start_time: string }>();
  if (!co) return c.notFound();
  await c.env.DB.prepare('INSERT INTO customers (name, email, phone) VALUES (?, ?, ?) ON CONFLICT(email) DO NOTHING').bind(v.name, v.email, v.phone).run();
  const cu = await c.env.DB.prepare('SELECT id FROM customers WHERE email = ?').bind(v.email).first<{ id: number }>();
  const exists = await c.env.DB.prepare("SELECT 1 FROM bookings WHERE customer_id = ? AND cohort_id = ? AND status = 'waitlist'").bind(cu!.id, co.id).first();
  if (!exists) {
    await c.env.DB.prepare("INSERT INTO bookings (public_id, customer_id, service_id, cohort_id, date, start_time, end_time, seats, status) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 'waitlist')")
      .bind(crypto.randomUUID(), cu!.id, co.service_id, co.id, co.start_date, co.start_time, co.start_time).run();
    const w = await c.env.DB.prepare("SELECT id FROM bookings WHERE customer_id = ? AND cohort_id = ? AND status = 'waitlist'").bind(cu!.id, co.id).first<{ id: number }>();
    if (w) await c.env.DB.prepare("INSERT OR IGNORE INTO outbox (kind, dedupe_key, payload) VALUES ('email', ?, ?)").bind(`waitlist-joined:${w.id}`, JSON.stringify({ template: 'booking.waitlist_joined', bookingId: w.id })).run();
  }
  return page(c, 'You’re on the waiting list', <div class="co-msg"><h1>You’re on the waiting list</h1><p>We’ll email <b>{v.email}</b> if a spot opens in this class.</p><a class="bk-cta" href="/classes"><span>See other classes</span><Arrow /></a></div>);
});

// ------------------------------------------------------------------ order page (pay / confirmation)
book.get('/order/:id', async (c) => {
  const o = await getOrder(c.env, c.req.param('id'));
  if (!o) return c.notFound();
  const settings = await getSettings(c.env);
  const item = JSON.parse(o.item);
  const charge = o.due_now_cents - o.gift_applied_cents;
  const live = o.status === 'pending' && !!o.hold_expires_at && o.hold_expires_at > new Date().toISOString();
  const lines = (
    <dl class="co-lines">
      <div><dt>{o.description}{o.seats > 1 ? ` × ${o.seats}` : ''}</dt><dd>{money(o.subtotal_cents)}</dd></div>
      {o.discount_cents > 0 && <div><dt>Discount{item.code ? ` (${item.code.code})` : ''}</dt><dd>−{money(o.discount_cents)}</dd></div>}
      {o.tax_cents > 0 && <div><dt>{settings.tax.name} {settings.tax.percent}%</dt><dd>{money(o.tax_cents)}</dd></div>}
      <div class="is-total"><dt>Total</dt><dd>{money(o.total_cents)}</dd></div>
      {o.due_now_cents < o.total_cents && <div><dt>Deposit due today ({o.deposit_percent}%)</dt><dd>{money(o.due_now_cents)}</dd></div>}
      {o.gift_applied_cents > 0 && <div><dt>Gift card</dt><dd>−{money(o.gift_applied_cents)}</dd></div>}
      {o.status === 'pending' && <div class="is-total"><dt>To pay now</dt><dd>{money(Math.max(0, charge))}</dd></div>}
    </dl>
  );
  const refunded = o.status === 'refunded' || o.status === 'part_refunded';
  if (o.status === 'paid' || o.status === 'part_paid' || refunded) {
    const pkg = o.kind === 'package' && o.status !== 'refunded' ? await PackageSessions({ c, o }) : null;
    const gc = o.kind === 'gift_card' && o.status !== 'refunded' ? await c.env.DB.prepare("SELECT code, balance_cents, recipient_name, recipient_email, deliver_on FROM gift_cards WHERE order_id = ? AND kind = 'purchased'").bind(o.id).first<{ code: string; balance_cents: number; recipient_name: string | null; recipient_email: string | null; deliver_on: string | null }>() : null;
    const gcSelf = !!gc && (gc.recipient_email ?? '').toLowerCase() === String(item.contact?.email ?? '').toLowerCase();
    const pickupWords = o.kind === 'gift_card' && item.delivery === 'pickup' && o.status !== 'refunded' ? (await giftWords(c.env)).checkout : null;
    const cw = o.kind === 'cohort' ? await c.env.DB.prepare('SELECT c.start_date, c.weeks FROM bookings b JOIN cohorts c ON c.id = b.cohort_id WHERE b.order_id = ? LIMIT 1').bind(o.id).first<{ start_date: string; weeks: number }>() : null;
    const classDates = cw && cw.weeks > 1 ? classWeeks(cw.start_date, cw.weeks) : null;
    const codes = o.kind === 'cohort' ? (await c.env.DB.prepare("SELECT g.code, g.reward_time_of_day tod, g.expires_at FROM gift_cards g JOIN bookings b ON b.id = g.reward_source_booking_id WHERE b.order_id = ? AND g.kind = 'reward' AND g.status <> 'void'").bind(o.id).all<{ code: string; tod: string; expires_at: string }>()).results : [];
    return page(c, 'Booking confirmed', (
      <div class="co-done">
        <p class="co-done-badge">{o.status === 'refunded' ? 'Refunded' : `✓ ${o.kind === 'gift_card' ? 'Gift card bought' : 'You’re booked'}`}</p>
        <h1>{o.status === 'refunded' ? 'This order was refunded' : o.kind === 'gift_card' ? 'Thank you!' : 'See you at the studio'}</h1>
        <p class="co-sum-sub">{o.description}</p>
        {lines}
        {item.legacy
          // Brought over from the old website: its payment records are incomplete (money paid at the studio was often
          // not marked there), so never tell a customer they owe an amount worked out from them.
          ? <dl class="co-lines">{o.paid_cents > 0 && <div class="is-total"><dt>Paid</dt><dd>{money(o.paid_cents)}</dd></div>}{refunded && <div><dt>Refunded</dt><dd>−{money((o as any).refunded_cents ?? 0)}</dd></div>}{!refunded && o.paid_cents < o.total_cents && <div><dt>Remaining payment</dt><dd>As arranged with the studio</dd></div>}</dl>
          : <dl class="co-lines"><div class="is-total"><dt>Paid</dt><dd>{money(o.paid_cents)}</dd></div>{refunded && <div><dt>Refunded</dt><dd>−{money((o as any).refunded_cents ?? 0)}</dd></div>}{!refunded && o.paid_cents < o.total_cents && <div><dt>Balance to pay before your session</dt><dd>{money(o.total_cents - o.paid_cents)}</dd></div>}</dl>}
        {classDates && <ClassDates weeks={classDates} />}
        {codes.length > 0 && (
          <div class="co-codes">
            <p class="co-step">Your free open studio codes</p>
            <p class="co-note">Use each code for one 2-hour Open Studio Practice session. They work straight away and expire on {fd(codes[0].expires_at.slice(0, 10))}.</p>
            <ul>{codes.map((x) => <li><code>{x.code}</code> <span>{x.tod}</span></li>)}</ul>
          </div>
        )}
        {gc && (
          <div class="co-codes">
            <p class="co-step">{gcSelf ? 'Your gift card code' : `Gift card for ${gc.recipient_name ?? 'your recipient'}`}</p>
            <ul><li><code>{gc.code}</code> <span>{money(gc.balance_cents)}</span></li></ul>
            <p class="co-note">{gcSelf
              ? 'Type this code in the “Gift card, coupon or free studio code” box when you book. Any amount left stays on the card — it never expires.'
              : gc.deliver_on ? `We’ll email it to ${gc.recipient_email} on ${fd(gc.deliver_on)}.` : `We’ve emailed it to ${gc.recipient_email}.`}</p>
          </div>
        )}
        {pickupWords && (
          <div class="co-codes">
            <p class="co-step">{(o as OrderRow & { collected_at?: string | null }).collected_at ? 'Collected — enjoy your gift card' : pickupWords.ready_title}</p>
            <p class="co-note">{pickupWords.ready_text}</p>
          </div>
        )}
        {pkg}
        {item.legacy
          ? <p class="co-note">This booking was made on our previous website. Keep this page’s link — it’s your booking record.</p>
          : <p class="co-note">A confirmation will be emailed to {item.contact?.email}. Keep this page’s link — it’s your booking record.</p>}
        <a class="bk-cta" href="/"><span>Back to the website</span><Arrow /></a>
      </div>
    ));
  }
  if (!live) {
    return page(c, 'Checkout expired', <div class="co-msg"><h1>{o.status === 'expired' || o.status === 'pending' ? 'This checkout has expired' : 'This order is closed'}</h1><p>Seats are held for 15 minutes. Nothing was charged. Please start again.</p><a class="bk-cta" href="/classes"><span>Start again</span><Arrow /></a></div>, 410);
  }
  const ready = squareReady(c.env);
  return page(c, 'Payment', (
    <>
      <aside class="co-sum">
        <p class="co-sum-label">Your order</p>
        <h1>{o.kind === 'gift_card' ? 'Gift card' : 'Almost done'}</h1>
        <p class="co-sum-sub">{o.description}</p>
        {lines}
        <p class="co-timer" data-expires={o.hold_expires_at!}>Held until {new Date(o.hold_expires_at!).toLocaleTimeString('en-CA', { timeZone: c.env.TIMEZONE, hour: 'numeric', minute: '2-digit' })}</p>
      </aside>
      <div class="co-main">
        <p class="co-step">3 · Payment</p>
        {charge <= 0 ? (
          <form method="post" action={`/order/${o.public_id}/confirm`} class="co-form">
            <p class="co-note">Nothing to pay — your code covers it.</p>
            <button class="bk-cta" type="submit"><span>Confirm booking</span><Arrow /></button>
          </form>
        ) : ready ? (
          <form id="pay" class="co-form" data-app={c.env.SQUARE_APP_ID} data-location={c.env.SQUARE_LOCATION_ID} data-amount={(charge / 100).toFixed(2)} data-order={o.public_id}
            data-name={item.contact?.name ?? ''} data-email={item.contact?.email ?? ''}>
            <div id="card" class="co-card" />
            <p class="form-error" id="pay-error" role="alert" hidden />
            <button class="bk-cta" type="submit" id="pay-btn" disabled><span>Pay {money(charge)}</span><Arrow /></button>
            <p class="co-note">🔒 Card details go directly to Square, our payment processor. We never see or store your card number.</p>
          </form>
        ) : (
          <div class="co-msg co-msg-inline"><p><b>Online payment isn’t switched on yet.</b> Your spot is held for 15 minutes — please call or email the studio to finish booking.</p></div>
        )}
      </div>
      {ready && charge > 0 && <><script src={sdkUrl(c.env)} defer /><script src="/js/pay.js" defer /></>}
    </>
  ));
});

/** On a paid open studio package: sessions booked so far + picker for the next one (within the 7/9-day window). */
async function PackageSessions({ c, o }: { c: C; o: OrderRow }) {
  const st = await packageState(c.env, o.id);
  if (!st) return null;
  const left = st.sessionsTotal - st.used;
  const rules = await c.env.DB.prepare("SELECT value FROM settings WHERE key = 'booking_rules'").first<{ value: string }>();
  const minHours = Number(rules ? JSON.parse(rules.value).open_studio_min_hours_ahead : 48);
  const today = todayIn(c.env.TIMEZONE);
  const days: { date: string; slots: { date: string; time: string; end: string; left: number }[] }[] = [];
  if (left > 0 && st.status === 'active') {
    // one look at the next 40 days (up to the package's last day), not one per day
    const end = st.deadline && st.deadline < addDays(today, 40) ? st.deadline : addDays(today, 40);
    for (const [d, list] of await serviceSlots(c.env, st.serviceId, today, end, minHours)) {
      const sl = list.filter((x) => x.left > 0 && !st.sessions.some((s) => s.date === x.date && s.start_time === x.time));
      if (sl.length && days.length < 10) days.push({ date: d, slots: sl });
    }
  }
  const day = days.find((d) => d.date === c.req.query('date'));
  const slot = day?.slots.find((s) => s.time === c.req.query('time'));
  const ERR: Record<string, string> = { package: 'That date is outside your package window, or all sessions are booked.', date: 'That time isn’t available any more. Please choose another.', full: 'That session was just taken. Please choose another.' };
  const err = ERR[c.req.query('err') ?? ''];
  return (
    <div class="co-codes co-pkg" id="sessions">
      <p class="co-step">Your sessions · {st.used} of {st.sessionsTotal} booked</p>
      <ul>{st.sessions.map((s) => <li><span>{fd(s.date)}</span><span>{formatTime(s.start_time)} – {formatTime(s.end_time)}</span></li>)}</ul>
      {left > 0 && st.status === 'active' ? (
        <>
          <p class="co-note">Book your {st.used === 0 ? 'first' : 'next'} session{st.deadline ? ` — by ${fd(st.deadline)}` : ''}. Bookings need {minHours} hours’ notice.</p>
          {err && <p class="form-error" role="alert">{err}</p>}
          <Pills p={{ label: 'Date', options: days.map((d) => ({ value: d.date, label: fd(d.date), sub: `${d.slots.length} time${d.slots.length > 1 ? 's' : ''}`, href: `?date=${d.date}#sessions`, on: d.date === day?.date })) }} />
          {day && <Pills p={{ label: 'Time', options: day.slots.map((s) => ({ value: s.time, label: formatTime(s.time), href: `?date=${day.date}&time=${s.time}#sessions`, on: s.time === slot?.time })) }} />}
          {slot && (
            <form method="post" action={`/order/${o.public_id}/session`}>
              <input type="hidden" name="date" value={slot.date} /><input type="hidden" name="time" value={slot.time} />
              <button class="bk-cta" type="submit"><span>Book {fd(slot.date)}, {formatTime(slot.time)}</span><Arrow /></button>
            </form>
          )}
        </>
      ) : <p class="co-note">All sessions in this package are booked.</p>}
    </div>
  );
}

book.post('/order/:id/session', async (c) => {
  if (!sameOrigin(c)) return c.text('Forbidden', 403);
  if (await rateLimited(c.env, `pkg:${clientIp(c.req.raw)}`, 20, 600)) return c.text('Too many attempts. Please wait a few minutes.', 429);
  const o = await getOrder(c.env, c.req.param('id'));
  if (!o || o.kind !== 'package' || !['paid', 'part_paid', 'part_refunded'].includes(o.status)) return c.notFound();
  const b = await c.req.parseBody();
  try {
    await bookPackageSession(c.env, o, String(b.date ?? ''), String(b.time ?? ''));
    return c.redirect(`/order/${o.public_id}#sessions`, 303);
  } catch (e) {
    if (e instanceof CheckoutError) return c.redirect(`/order/${o.public_id}?err=${encodeURIComponent(e.code)}#sessions`, 303);
    throw e;
  }
});

// zero-amount orders (reward code / 100% coupon / gift card covers everything)
book.post('/order/:id/confirm', async (c) => {
  if (!sameOrigin(c)) return c.text('Forbidden', 403);
  const o = await getOrder(c.env, c.req.param('id'));
  if (!o || o.status !== 'pending' || !o.hold_expires_at || o.hold_expires_at < new Date().toISOString()) return c.redirect(`/order/${c.req.param('id')}`, 303);
  if (o.due_now_cents - o.gift_applied_cents > 0) return c.text('Payment required', 400);
  const ok = await redeemCode(c.env, o);
  if (!ok) return page(c, 'Code no longer valid', <div class="co-msg"><h1>That code was just used</h1><p>Please start again.</p><a class="bk-cta" href="/"><span>Back</span><Arrow /></a></div>, 409);
  await finalizeOrder(c.env, o.id, { provider: 'other', ref: null, amount: 0 });
  return c.redirect(`/order/${o.public_id}`, 303);
});

// ------------------------------------------------------------------ pay with Square
book.post('/api/orders/:id/pay', async (c) => {
  if (!sameOrigin(c)) return c.json({ error: 'Forbidden' }, 403);
  if (!squareReady(c.env)) return c.json({ error: 'Online payment isn’t switched on yet.' }, 503);
  if (await rateLimited(c.env, `pay:${clientIp(c.req.raw)}`, 12, 600)) return c.json({ error: 'Too many attempts. Please wait a few minutes.' }, 429);
  if (await overLimit(c.env, 'payfail:all', 40, 3600)) return c.json({ error: 'Card payments are paused for a short while. Please try again in an hour, or contact the studio.' }, 503);
  let body: { sourceId?: unknown; verificationToken?: unknown };
  try { body = await c.req.json(); } catch { return c.json({ error: 'Bad request' }, 400); }
  const sourceId = typeof body.sourceId === 'string' && body.sourceId.length < 300 ? body.sourceId : '';
  const verificationToken = typeof body.verificationToken === 'string' && body.verificationToken.length < 2000 ? body.verificationToken : undefined;
  if (!sourceId) return c.json({ error: 'Card details are missing.' }, 400);

  const o0 = await getOrder(c.env, c.req.param('id'));
  if (!o0) return c.json({ error: 'Order not found' }, 404);
  if (o0.status === 'paid' || o0.status === 'part_paid') return c.json({ ok: true, redirect: `/order/${o0.public_id}` });
  if (o0.pay_attempts >= 8) return c.json({ error: 'Too many payment attempts for this order. Please start again.' }, 429);
  const now = new Date().toISOString();
  // Take the payment lock (one attempt at a time) and only while the seats are still held.
  const lock = await c.env.DB.prepare(
    `UPDATE orders SET pay_lock_until = ?, pay_attempts = pay_attempts + 1
      WHERE id = ? AND status = 'pending' AND hold_expires_at > ? AND (pay_lock_until IS NULL OR pay_lock_until < ?) RETURNING pay_attempts`,
  ).bind(new Date(Date.now() + 90_000).toISOString(), o0.id, now, now).first<{ pay_attempts: number }>();
  if (!lock) return c.json({ error: o0.hold_expires_at && o0.hold_expires_at < now ? 'Your 15-minute hold has expired. Please start again.' : 'A payment is already in progress for this order.' }, 409);
  const o = (await getOrder(c.env, o0.public_id))!;
  const charge = o.due_now_cents - o.gift_applied_cents;
  if (!(await redeemCode(c.env, o))) {
    await c.env.DB.prepare('UPDATE orders SET pay_lock_until = NULL WHERE id = ?').bind(o.id).run();
    return c.json({ error: 'Your gift card balance changed. Please start again.' }, 409);
  }
  const item = JSON.parse(o.item);
  const res = await createPayment(c.env, {
    idempotencyKey: `${o.idempotency_key}-${lock.pay_attempts}`, sourceId, verificationToken, amountCents: charge, orderRef: o.public_id,
    note: o.description, email: item.contact?.email ?? '',
  });
  if (res.ok) {
    if (res.amount !== charge) console.log(JSON.stringify({ event: 'amount_mismatch', order: o.public_id, expected: charge, got: res.amount }));
    await finalizeOrder(c.env, o.id, { provider: 'square', ref: res.paymentId, amount: res.amount });
    return c.json({ ok: true, redirect: `/order/${o.public_id}` });
  }
  // many declines across the whole site in an hour = someone testing stolen cards → pause card payments
  if (await rateLimited(c.env, 'payfail:all', 40, 3600)) console.log(JSON.stringify({ event: 'card_payments_paused', reason: 'too many declined cards this hour' }));
  if (res.code !== 'NETWORK') {
    await restoreCode(c.env, o);
    await c.env.DB.prepare('UPDATE orders SET pay_lock_until = NULL WHERE id = ?').bind(o.id).run();
  } // on NETWORK the lock stays for 90s; the webhook confirms if Square did charge
  return c.json({ error: res.message }, 402);
});

// ------------------------------------------------------------------ Square webhook (payment updates, refunds)
book.post('/api/square/webhook', async (c) => {
  const raw = await c.req.text();
  // Square signs with the exact address it was told to call: the real domain, or (before launch) the workers.dev address.
  const sig = c.req.header('x-square-hmacsha256-signature');
  const urls = [...new Set([c.env.PUBLIC_URL, new URL(c.req.url).origin].filter(Boolean))].map((o) => `${o}/api/square/webhook`);
  let valid = false;
  for (const u of urls) valid = valid || (await verifyWebhook(c.env, u, raw, sig));
  if (!valid) {
    console.log(JSON.stringify({ event: 'webhook_rejected' }));
    return c.text('invalid signature', 401);
  }
  let ev: any;
  try { ev = JSON.parse(raw); } catch { return c.text('bad json', 400); }
  const eventId = typeof ev.event_id === 'string' ? ev.event_id.slice(0, 100) : '';
  if (!eventId) return c.text('missing event id', 400);
  if (await c.env.DB.prepare('SELECT 1 FROM webhook_events WHERE id = ?').bind(eventId).first()) return c.text('ok'); // already handled
  // Handle first, record afterwards: if anything below fails, Square sends the event again (every step is safe to repeat).
  const pay = ev.data?.object?.payment;
  if (ev.type === 'payment.updated' && pay?.status === 'COMPLETED' && typeof pay.id === 'string' && pay.reference_id) {
    const o = await getOrder(c.env, String(pay.reference_id));
    const amount = Number(pay.amount_money?.amount ?? 0);
    if (o) {
      if (o.status === 'pending') await finalizeOrder(c.env, o.id, { provider: 'square', ref: pay.id, amount });
      const known = await c.env.DB.prepare('SELECT id, order_id FROM payments WHERE provider_ref = ?').bind(pay.id).first<{ id: number; order_id: number }>();
      if (!known) {
        // The card was charged but this order can't use the money (checkout expired, or a second charge for an
        // order that is already paid). Send it straight back and tell the studio.
        const ins = await c.env.DB.prepare("INSERT OR IGNORE INTO payments (order_id, provider, provider_ref, amount_cents, status) VALUES (?, 'square', ?, ?, 'completed') RETURNING id").bind(o.id, pay.id, amount).first<{ id: number }>();
        if (ins) {
          const r = await refundPayment(c.env, { idempotencyKey: `late-${pay.id}`.slice(0, 45), paymentId: pay.id, amountCents: amount, reason: 'Checkout expired before payment completed' }).catch(() => ({ ok: false as const, message: 'unreachable' }));
          if (r.ok) await c.env.DB.prepare("UPDATE payments SET refunded_cents = amount_cents, status = 'refunded' WHERE id = ?").bind(ins.id).run();
          console.log(JSON.stringify({ event: 'late_payment', refunded: r.ok, amount }));
          await c.env.DB.prepare("INSERT OR IGNORE INTO outbox (kind, dedupe_key, payload) VALUES ('email', ?, ?)").bind(`late-pay:${pay.id}`, JSON.stringify({
            template: 'admin.alert', subject: r.ok ? 'A late card payment was refunded automatically' : 'ACTION NEEDED: a card payment needs a manual refund',
            text: `A card payment of ${money(amount)} arrived for "${o.description}" after that checkout had already closed${o.status === 'paid' || o.status === 'part_paid' ? ' (the order was already paid, so this was a second charge)' : ''}. ${r.ok ? 'It was refunded to the card automatically. Nothing else to do — the customer may contact you to book again.' : 'The automatic refund did NOT go through. Please refund it in Square (Finance → Payments shows it).'}`,
          })).run();
        }
      }
    }
  }
  // Refunds made in the Square dashboard: keep our records in step (Square reports the running total).
  if (ev.type === 'payment.updated' && typeof pay?.id === 'string' && pay.refunded_money?.amount != null) {
    const total = Number(pay.refunded_money.amount);
    const row = await c.env.DB.prepare(
      "UPDATE payments SET refunded_cents = MAX(refunded_cents, MIN(?, amount_cents)), status = CASE WHEN MAX(refunded_cents, ?) >= amount_cents THEN 'refunded' ELSE 'part_refunded' END WHERE provider_ref = ? AND ? > 0 RETURNING order_id",
    ).bind(total, total, pay.id, total).first<{ order_id: number }>();
    if (row) {
      await c.env.DB.prepare(
        `UPDATE orders SET refunded_cents = (SELECT COALESCE(SUM(refunded_cents), 0) FROM payments WHERE order_id = ?1),
            status = CASE WHEN status IN ('paid','part_paid','part_refunded','refunded') THEN
              CASE WHEN (SELECT COALESCE(SUM(refunded_cents), 0) FROM payments WHERE order_id = ?1) >= paid_cents THEN 'refunded' ELSE 'part_refunded' END ELSE status END
          WHERE id = ?1`).bind(row.order_id).run();
    }
  }
  await c.env.DB.prepare('INSERT INTO webhook_events (id, type) VALUES (?, ?) ON CONFLICT DO NOTHING').bind(eventId, String(ev.type ?? '').slice(0, 60)).run();
  return c.text('ok');
});

export default book;
