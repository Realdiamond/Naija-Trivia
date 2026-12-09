// The checkout (step 2 of booking): the customer's details, a gift card / coupon / free studio code, and payment
// (Apple Pay, Google Pay or card) on one page, beside a live summary of the order.
//
// Nothing is held while the customer types. Pressing Pay first creates the order and holds the places (the same
// createOrder as always: one "only if places are left" insert), and only then is the card charged. A price shown
// here always comes from the same rules as the real order (quoteOrder).
import type { Context, Hono } from 'hono';
import type { Child } from 'hono/jsx';
import type { Env } from '../env';
import { getSettings } from '../db/content';
import { Arrow } from '../views/home';
import { formatDate, formatTime, joinName, money, normPhone, splitName } from '../lib/format';
import { siteLog } from '../lib/sitelog';
import { isEmail } from '../notify/mime';
import { clientIp, rateLimited, releaseLimit, sameOrigin as sameOriginReq, turnstileOk, turnstileOn } from '../lib/security';
import { CheckoutError, abandonOrder, createOrder, getOrder, quoteOrder, type Contact, type ItemInput, type Quote } from './orders';
import { sdkUrl, squareReady } from './square';
import { isDate, isTime } from './time';
import type { Ctx } from './routes';

type C = Context<{ Bindings: Env }>;
export type Deps = {
  page: (c: C, title: string, body: Child, status?: number, extraHead?: Child) => Promise<Response>;
  context: (c: C, kind: string, ref: string) => Promise<Ctx | null>;
};

const fd = (d: string) => formatDate(d, { weekday: 'short', month: 'short', day: 'numeric' });
const REF = /^[A-Za-z0-9-]{1,80}$/;
const KINDS = ['service', 'event', 'package', 'cohort', 'gift-card'] as const;
type Kind = (typeof KINDS)[number];
const isKind = (k: unknown): k is Kind => typeof k === 'string' && (KINDS as readonly string[]).includes(k);
const BAD_REQUEST = 'Something went wrong. Please refresh the page and try again.';

// ------------------------------------------------------------------ the customer's details
export const PHONE_BAD = 'Please check the phone number. For a number outside Canada and the US, start with + and the country code.';
export function readContact(b: Record<string, unknown>, requirePhone: boolean) {
  const s = (k: string, max: number) => (typeof b[k] === 'string' ? (b[k] as string).trim().slice(0, max) : '');
  // the checkout and the waiting list have first and last name boxes; a single "name" (older pages, the API) still works
  const twoBoxes = typeof b.firstName === 'string' || typeof b.lastName === 'string';
  const one = splitName(s('name', 120));
  const first = twoBoxes ? s('firstName', 60) : one.first, last = twoBoxes ? s('lastName', 60) : one.last;
  const rawPhone = s('phone', 40), phone = normPhone(rawPhone);
  const v = { name: joinName(first, last).slice(0, 120), first, last, email: s('email', 200).toLowerCase(), phone: phone ?? rawPhone, code: s('code', 32), seats: s('seats', 3) || '1', agree: b.agree === 'on' || b.agree === true ? 'on' : '',
    recipientName: s('recipientName', 80), recipientEmail: s('recipientEmail', 200).toLowerCase(), message: s('message', 400), deliverOn: s('deliverOn', 10),
    giftFor: b.giftFor === 'me' ? 'me' : 'someone', delivery: b.delivery === 'pickup' ? 'pickup' : 'email' };
  const e: Record<string, string> = {};
  if (twoBoxes) {
    if (!first) e.firstName = 'Please enter your first name.';
    if (!last) e.lastName = 'Please enter your last name.';
  } else if (!v.name) e.name = 'Please enter your name.';
  if (!isEmail(v.email)) e.email = 'Please enter a valid email.';
  if (phone === null) e.phone = PHONE_BAD;
  else if (requirePhone && !phone) e.phone = 'Please enter a phone number.';
  return { v, e };
}

// ------------------------------------------------------------------ what is being bought, from the address or a request
type Picks = { date: string; time: string; slots: { date: string; time: string }[]; seats: number; amount: number };
const parsePick = (v: unknown) => { if (typeof v !== 'string') return null; const [date, time] = v.split('_'); return isDate(date) && isTime(time) ? { date, time } : null; };

function readPicks(src: { date?: unknown; time?: unknown; s?: unknown; seats?: unknown; amount?: unknown }): Picks {
  const list = (Array.isArray(src.s) ? src.s : src.s == null ? [] : [src.s]).slice(0, 10);
  const slots = list.map(parsePick).filter((x): x is { date: string; time: string } => !!x);
  const seats = Number(src.seats);
  const amount = Number(src.amount);
  return {
    date: isDate(src.date) ? (src.date as string) : '', time: isTime(src.time) ? (src.time as string) : '',
    // a list with an impossible entry is refused as a whole by createOrder (it counts the entries)
    slots: slots.length === list.length ? slots : [...slots, { date: 'x', time: 'x' }],
    seats: Number.isInteger(seats) && seats >= 1 && seats <= 50 ? seats : 1,
    amount: Number.isInteger(amount) && amount >= 1 && amount <= 100000 ? amount : 0,
  };
}

type Gift = { delivery: 'email' | 'pickup'; forSelf: boolean; name: string; email: string; recipientName: string; recipientEmail: string; message: string; deliverOn: string };
const NO_GIFT: Gift = { delivery: 'email', forSelf: true, name: '', email: '', recipientName: '', recipientEmail: '', message: '', deliverOn: '' };

export function buildInput(kind: Kind, ref: string, p: Picks, g: Gift = NO_GIFT): ItemInput {
  if (kind === 'cohort') return { kind: 'cohort', cohortId: Number(ref), seats: p.seats };
  if (kind === 'event') return { kind: 'event', eventSlug: ref, date: p.date, seats: p.seats };
  if (kind === 'service') return { kind: 'service', serviceSlug: ref, date: p.date, time: p.time, seats: p.seats };
  if (kind === 'package') return { kind: 'package', packageSlug: ref, slots: p.slots };
  const amountCents = p.amount * 100;
  if (g.delivery === 'pickup') return { kind: 'gift_card', amountCents, recipientName: '', recipientEmail: '', message: '', deliverOn: null, delivery: 'pickup' };
  // "For myself": the buyer is the recipient — no message, no delivery date, one email with the code.
  if (g.forSelf) return { kind: 'gift_card', amountCents, recipientName: g.name, recipientEmail: g.email, message: '', deliverOn: null };
  return { kind: 'gift_card', amountCents, recipientName: g.recipientName, recipientEmail: g.recipientEmail, message: g.message, deliverOn: g.deliverOn || null };
}

/** The booking page with the customer's picks, to change them (or to choose again after a time filled up). */
function bookingUrl(kind: Kind, ref: string, p: Picks, extra = '') {
  if (kind === 'gift-card') return '/gift-cards';
  const q = new URLSearchParams();
  if (kind === 'package') { if (p.slots[0]?.date) q.set('date', p.slots[p.slots.length - 1].date); p.slots.filter((x) => isDate(x.date)).forEach((x) => q.append('s', `${x.date}_${x.time}`)); }
  else if (p.date) { q.set('date', p.date); if (p.time) q.set('time', p.time); }
  return `/book/${kind}/${encodeURIComponent(ref)}${q.size || extra ? `?${q}${extra && q.size ? '&' : ''}${extra}` : ''}#when`;
}

// ------------------------------------------------------------------ the price lines (the page and the live updates use the same list)
export type Line = { label: string; cents: number; kind: 'sub' | 'disc' | 'tax' | 'total' | 'due' | 'gift' | 'pay' };
export type View = { lines: Line[]; total: number; charge: number; codeMsg: string; code: string };

export function quoteView(q: Quote, taxName: string, kind: string): View {
  const p = q.price;
  const lines: Line[] = [];
  const subLabel = kind === 'gift_card' ? 'Gift card' : kind === 'package' ? 'Package' : q.seats > 1 ? `${money(q.unitCents)} × ${q.seats}` : 'Price';
  lines.push({ label: subLabel, cents: p.subtotal, kind: 'sub' });
  if (p.discount > 0) lines.push({ label: q.code.type === 'reward' ? 'Free studio code' : `Code ${q.code.type === 'none' ? '' : q.code.code}`, cents: -p.discount, kind: 'disc' });
  if (p.tax > 0) lines.push({ label: `${taxName} ${q.taxPercent}%`, cents: p.tax, kind: 'tax' });
  lines.push({ label: 'Total', cents: p.total, kind: 'total' });
  if (p.dueNow < p.total) lines.push({ label: `Due today (${q.depositPercent}% deposit)`, cents: p.dueNow, kind: 'due' });
  if (p.giftApplied > 0) lines.push({ label: 'Gift card', cents: -p.giftApplied, kind: 'gift' });
  if (p.chargeNow !== p.total) lines.push({ label: 'To pay now', cents: p.chargeNow, kind: 'pay' });
  const c = q.code;
  const codeMsg = c.type === 'coupon' ? `${c.code} applied: ${c.percent ? `${c.percent}% off` : `${money(c.amountCents ?? 0)} off`}`
    : c.type === 'gift' ? `Gift card applied: ${money(p.giftApplied)} used, ${money(c.balance - p.giftApplied)} left on it`
    : c.type === 'reward' ? 'Your free studio code covers this session'
    : '';
  return { lines, total: p.total, charge: p.chargeNow, codeMsg, code: c.type === 'none' ? '' : c.code };
}

const codeField = (code: string) => (code.startsWith('code') ? 'code' : code === 'seats' ? 'seats' : code === 'deliver_on' ? 'deliverOn' : code === 'delivery' ? 'delivery' : code === 'amount' ? 'amount' : '_');

// ------------------------------------------------------------------ page parts
export function StepBar({ first, at }: { first: string; at: 2 | 3 }) {
  return (
    <ol class="ck-steps" aria-label="Booking steps">
      <li class="is-done"><span class="ck-dot" aria-hidden="true">✓</span><span>{first}</span></li>
      <li class={at === 2 ? 'is-now' : 'is-done'} aria-current={at === 2 ? 'step' : undefined}><span class="ck-dot" aria-hidden="true">{at === 2 ? '2' : '✓'}</span><span>Checkout</span></li>
      <li class={at === 3 ? 'is-now is-done' : ''} aria-current={at === 3 ? 'step' : undefined}><span class="ck-dot" aria-hidden="true">{at === 3 ? '✓' : '3'}</span><span>Done</span></li>
    </ol>
  );
}

export function Lines({ lines }: { lines: Line[] }) {
  return <dl class="ck-lines" data-lines>{lines.map((l) => <div class={`is-${l.kind}`}><dt>{l.label}</dt><dd>{l.cents < 0 ? `−${money(-l.cents)}` : money(l.cents)}</dd></div>)}</dl>;
}

/** Square's script and the ids it needs; the page works without it (zero totals, or payments not switched on). */
export function payAttrs(env: Env) {
  const ready = squareReady(env);
  return { ready, attrs: ready ? { 'data-app': env.SQUARE_APP_ID, 'data-location': env.SQUARE_LOCATION_ID } : {}, script: ready ? <script src={sdkUrl(env)} defer /> : null };
}

/** The Payment box: wallets, card, agree, "I'm human", the Pay / Confirm button. Shared by the checkout and /order pages. */
export function PayBox({ charge, ready, siteKey, agree = true, free }: { charge: number; ready: boolean; siteKey?: string; agree?: boolean; free?: Child }) {
  return (
    <section class="ck-card ck-paybox" aria-labelledby="ck-pay-h">
      <h2 id="ck-pay-h">Payment</h2>
      <p class="form-error" data-pay-error role="alert" hidden />
      <div data-mode="pay" hidden={charge <= 0}>
        {ready ? <>
          <div class="ck-wallets" data-wallets hidden>
            <button type="button" class="ck-apple" data-apple hidden aria-label="Pay with Apple Pay"><span>Pay with</span><b>Apple Pay</b></button>
            <div class="ck-gpay" data-gpay hidden />
          </div>
          <p class="ck-or" data-or hidden><span>or pay by card</span></p>
          <div class="ck-cardbox" id="ck-card" data-card><p class="ck-loading">Loading the secure card form…</p></div>
        </> : <p class="ck-off"><b>Online payment isn’t switched on yet.</b> Please call or email the studio to finish booking.</p>}
      </div>
      <div data-mode="free" hidden={charge > 0}>{free ?? <p class="ck-free">Nothing to pay — your code covers it.</p>}</div>
      {agree && <><label class="ck-agree"><input type="checkbox" name="agree" /> <span>I agree to the <a href="/refund-policy" target="_blank" rel="noopener">refund policy</a> and <a href="/privacy" target="_blank" rel="noopener">privacy policy</a>.</span></label>
        <span class="field-error" data-err="agree" hidden /></>}
      {siteKey && <><div class="cf-turnstile" data-sitekey={siteKey} data-theme="light" data-size="flexible" data-appearance="interaction-only"></div><script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script></>}
      <button class="bk-cta ck-pay" type="submit" data-pay disabled={charge > 0 && !ready}>
        <span data-pay-label>{charge > 0 ? `Pay ${money(charge)}` : 'Confirm booking'}</span><Arrow />
      </button>
      <p class="ck-lock" data-mode="pay" hidden={charge <= 0}><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M4 7V5a4 4 0 1 1 8 0v2h1v8H3V7h1Zm2 0h4V5a2 2 0 1 0-4 0v2Z" /></svg>Card details go straight to Square, our payment processor. We never see or store your card number.</p>
    </section>
  );
}

// The phone box: a flag and country code in front (Canada, +1, to start), the number formatted as it is typed, and
// checked before Pay. Sent as "+12045550101". Without JavaScript it is a plain box and the server tidies the number.
const PhoneField = ({ opt, help }: { opt?: boolean; help?: string }) => (
  <div class="ck-field ck-phone">
    <label class="ck-label" for="ck-phone">Phone{opt && <span class="opt"> (optional)</span>}</label>
    <input id="ck-phone" name="phone" type="tel" maxlength={40} autocomplete="tel" inputmode="tel" data-phone aria-describedby={help ? 'phone-help' : undefined} />
    <span class="field-error" data-err="phone" hidden />
    {help && <small class="ck-help" id="phone-help">{help}</small>}
  </div>
);

const Field = ({ label, name, type = 'text', auto, opt, max, wide, help, inputmode }: { label: string; name: string; type?: string; auto?: string; opt?: boolean; max: number; wide?: boolean; help?: string; inputmode?: string }) => (
  <label class={`ck-field${wide ? ' is-wide' : ''}`}>
    <span class="ck-label">{label}{opt && <span class="opt"> (optional)</span>}</span>
    <input name={name} type={type} maxlength={max} autocomplete={auto} inputmode={inputmode as any} aria-describedby={help ? `${name}-help` : undefined} />
    <span class="field-error" data-err={name} hidden />
    {help && <small class="ck-help" id={`${name}-help`}>{help}</small>}
  </label>
);

type PageModel = {
  kind: Kind; ref: string; ctx: Ctx; picks: Picks; seats: number; view: View; few: number | null;
  first: string; when: string[]; change: { href: string; label: string }; siteKey?: string; env: Env;
};

function CheckoutPage(m: PageModel) {
  const { ctx, kind, view } = m;
  const gift = kind === 'gift-card';
  const pay = payAttrs(m.env);
  const stepper = !gift && kind !== 'package' && ctx.maxSeats > 1;
  const word = kind === 'event' ? 'guest' : 'person';
  const data = { kind, ref: m.ref, picks: { date: m.picks.date, time: m.picks.time, s: m.picks.slots.map((x) => `${x.date}_${x.time}`), amount: m.picks.amount }, max: stepper ? ctx.maxSeats : 1, booking: bookingUrl(kind, m.ref, m.picks, 'gone=1') };
  return (
    <div class="ck">
      <div class="ck-top"><StepBar first={m.first} at={2} /></div>
      <aside class="ck-sum" aria-label="Your order">
        <p class="ck-kicker">Your order</p>
        <h1 class="ck-title">{ctx.title}</h1>
        <ul class="ck-when">{m.when.map((w) => <li>{w}</li>)}</ul>
        <a class="ck-change" href={m.change.href}>{m.change.label}</a>
        {ctx.weeks && ctx.weeks.length > 1 && (
          <details class="ck-weeks"><summary>All {ctx.weeks.length} class dates</summary>
            <ol>{ctx.weeks.map((w) => <li><span>Week {w.week}</span><b>{formatDate(w.date, { weekday: 'short', month: 'short', day: 'numeric' })}</b></li>)}</ol></details>
        )}
        {stepper && (
          <div class="ck-people">
            <span class="ck-people-l">{kind === 'event' ? 'Guests' : 'People'}<small>{money(ctx.unit)} per {word}</small></span>
            <div class="ck-stepper">
              <button type="button" data-step="-1" aria-label={`One ${word} fewer`} disabled={m.seats <= 1}>−</button>
              <output data-seats aria-live="polite">{m.seats}</output>
              <button type="button" data-step="1" aria-label={`One more ${word}`} disabled={m.seats >= ctx.maxSeats}>+</button>
            </div>
          </div>
        )}
        {m.few != null && <p class="ck-few">Only {m.few} spot{m.few > 1 ? 's' : ''} left at this time</p>}
        {ctx.deposit > 0 && <p class="ck-dep">Pay a {ctx.deposit}% deposit today, the rest before your first class.</p>}
        <div class="ck-code" data-code-box>
          <label for="ck-code">Gift card, coupon or free studio code</label>
          <div class="ck-code-row">
            <input id="ck-code" name="code" maxlength={32} autocomplete="off" autocapitalize="characters" spellcheck={false} placeholder="Enter code" />
            <button type="button" data-apply>Apply</button>
          </div>
          <p class="ck-code-msg" data-code-msg aria-live="polite" />
        </div>
        <Lines lines={view.lines} />
      </aside>

      <form class="ck-main" id="ck" method="post" novalidate data-checkout={JSON.stringify(data)} data-charge={view.charge} data-total={view.total} {...pay.attrs}>
        {gift && <GiftSection ctx={ctx} />}
        <section class="ck-card" aria-labelledby="ck-you-h">
          <h2 id="ck-you-h">Your details</h2>
          <div class="ck-grid">
            <div class="ck-names">
              <Field label="First name" name="firstName" auto="given-name" max={60} />
              <Field label="Last name" name="lastName" auto="family-name" max={60} />
            </div>
            <Field label="Email" name="email" type="email" auto="email" inputmode="email" max={200} help="Your confirmation is sent here." />
            <PhoneField opt={gift} help={gift ? undefined : 'In case we need to reach you about your booking.'} />
          </div>
        </section>
        <PayBox charge={view.charge} ready={pay.ready} siteKey={m.siteKey} />
        <div class="hp" aria-hidden="true"><label>Leave this empty<input type="text" name="website" tabindex={-1} autocomplete="off" /></label></div>
      </form>
      {pay.script}
      <link rel="stylesheet" href="/phone.css" />
      <script src="/js/phone.js" defer />
      <script src="/js/checkout.js" defer />
    </div>
  );
}

function GiftSection({ ctx }: { ctx: Ctx }) {
  const w = ctx.printed?.words;
  return (
    <section class="ck-card" aria-labelledby="ck-gift-h">
      <h2 id="ck-gift-h">The gift card</h2>
      {w && <>
        <p class="ck-sub">{w.heading}</p>
        <div class="ck-opts" role="radiogroup" aria-label={w.heading}>
          <label class="ck-opt"><input type="radio" name="delivery" value="email" checked /><span><b>{w.email_title}</b><small>{w.email_text}</small></span></label>
          <label class="ck-opt"><input type="radio" name="delivery" value="pickup" /><span><b>{w.printed_title}</b><small>{w.printed_text}</small></span></label>
        </div>
        <p class="ck-note" data-show="pickup" hidden>{w.ready_text}</p>
      </>}
      <div data-show="email">
        <p class="ck-sub">Who is it for?</p>
        <div class="ck-opts" role="radiogroup" aria-label="Who is the gift card for?">
          <label class="ck-opt"><input type="radio" name="giftFor" value="someone" checked /><span><b>Someone else</b><small>We email it to them</small></span></label>
          <label class="ck-opt"><input type="radio" name="giftFor" value="me" /><span><b>Myself</b><small>We email it to you</small></span></label>
        </div>
        <div class="ck-grid" data-show="someone">
          <Field label="Their name" name="recipientName" max={80} />
          <Field label="Their email" name="recipientEmail" type="email" inputmode="email" max={200} />
          <label class="ck-field is-wide"><span class="ck-label">Message <span class="opt">(optional)</span></span><textarea name="message" rows={3} maxlength={400} /></label>
          <label class="ck-field is-wide"><span class="ck-label">Send on <span class="opt">(leave empty to send now)</span></span><input type="date" name="deliverOn" /><span class="field-error" data-err="deliverOn" hidden /></label>
        </div>
        <p class="ck-note" data-show="me" hidden>Your gift card code is shown as soon as you pay, and emailed to you. Use it yourself whenever you book.</p>
      </div>
      <span class="field-error" data-err="delivery" hidden />
    </section>
  );
}

// ------------------------------------------------------------------ routes
export function registerCheckout(book: Hono<{ Bindings: Env }>, deps: Deps) {
  const json = (c: C, body: unknown, status = 200) => { c.header('Cache-Control', 'no-store'); return c.json(body, status as any); };

  async function checkoutPage(c: C, kind: Kind, ref: string) {
    const q = c.req.queries();
    const picks = readPicks({ date: c.req.query('date'), time: c.req.query('time'), s: q.s, seats: c.req.query('seats'), amount: c.req.query('amount') ?? c.req.query('custom') });
    const asked = !!(picks.date || picks.slots.length);
    const ctx = await deps.context(c, kind, ref);
    if (!ctx) return deps.page(c, 'Not available', <div class="co-msg"><h1>This isn’t available any more</h1><p>It may be full or no longer scheduled.</p><a class="bk-cta" href="/classes"><span>See all classes</span><Arrow /></a></div>, 404);
    if (kind === 'cohort' && ctx.full) return c.redirect(`/book/cohort/${encodeURIComponent(ref)}?waitlist=1`, 303);
    // the times picked are no longer offered (filled up, or an old link): back to the calendar to choose again
    if (!ctx.ready) return c.redirect(bookingUrl(kind, ref, picks, asked ? 'gone=1' : ''), 303);
    const p: Picks = { ...picks, date: ctx.hidden.date ?? picks.date, time: ctx.hidden.time ?? picks.time, amount: kind === 'gift-card' ? Number(ctx.hidden.amount) : picks.amount,
      slots: kind === 'package' ? (ctx.slots ?? []).map(parsePick).filter((x): x is { date: string; time: string } => !!x) : [] };
    const seats = Math.max(1, Math.min(ctx.maxSeats, picks.seats));
    const settings = await getSettings(c.env);
    let quote: Quote;
    try { quote = await quoteOrder(c.env, buildInput(kind, ref, { ...p, seats }), ''); }
    catch (e) {
      if (e instanceof CheckoutError) return kind === 'gift-card' ? c.redirect('/gift-cards', 303) : c.redirect(bookingUrl(kind, ref, p, 'gone=1'), 303);
      throw e;
    }
    const view = quoteView(quote, settings.tax.name, buildInput(kind, ref, p).kind);
    const first = kind === 'package' ? (p.slots.length > 1 ? 'Sessions' : 'Session') : kind === 'cohort' ? 'Class' : kind === 'gift-card' ? 'Amount' : 'Date & time';
    const when = kind === 'package' ? p.slots.map((x, i) => `${p.slots.length > 1 ? `${i + 1}. ` : ''}${fd(x.date)} · ${formatTime(x.time)}`)
      : kind === 'gift-card' ? [ctx.sub] : kind === 'cohort' ? [ctx.sub] : [`${fd(p.date)} · ${formatTime(p.time)}`];
    const change = kind === 'gift-card' ? { href: '/gift-cards', label: 'Change amount' } : kind === 'cohort' ? { href: ctx.back, label: 'Choose another class' }
      : { href: bookingUrl(kind, ref, p), label: kind === 'package' ? 'Change sessions' : 'Change date or time' };
    const few = (kind === 'service' || kind === 'event' || kind === 'cohort') && ctx.maxSeats <= 3 ? ctx.maxSeats : null;
    return deps.page(c, `Checkout — ${ctx.title}`, <CheckoutPage kind={kind} ref={ref} ctx={ctx} picks={p} seats={seats} view={view} few={few} first={first} when={when} change={change}
      siteKey={turnstileOn(c.env) ? c.env.TURNSTILE_SITE_KEY : undefined} env={c.env} />);
  }
  book.get('/book/:kind{service|event|package|cohort}/:ref{[A-Za-z0-9-]{1,80}}/checkout', (c) => checkoutPage(c, c.req.param('kind') as Kind, c.req.param('ref')));
  book.get('/book/gift-card/checkout', (c) => checkoutPage(c, 'gift-card', 'gift'));

  /** Reads the JSON a checkout sends: what is bought, and (for orders) the gift choices. */
  async function readBody(c: C) {
    let b: Record<string, unknown>;
    try { b = await c.req.json(); } catch { return null; }
    if (!b || typeof b !== 'object' || Array.isArray(b)) return null;
    const kind = b.kind, ref = typeof b.ref === 'string' ? b.ref : '';
    if (!isKind(kind) || !(kind === 'gift-card' || REF.test(ref)) || (kind === 'cohort' && !/^\d{1,9}$/.test(ref))) return null;
    return { b, kind, ref: kind === 'gift-card' ? 'gift' : ref, picks: readPicks(b as any) };
  }

  // Codes: every try is counted BEFORE it is checked (so many tries sent at once can't slip past the limit),
  // and the count is given back when the code was fine. Wrong codes and codes used in the wrong place both count.
  const MAX_OPEN_CHECKOUTS = 3;
  const TOO_MANY_CODES = 'Too many wrong codes. Please wait 15 minutes, or contact the studio.';
  const codeTry = (env: Env, ip: string) => rateLimited(env, `codefail:${ip}`, 6, 900);
  const codeOk = (env: Env, ip: string) => releaseLimit(env, `codefail:${ip}`, 900);

  // the live price while the customer types: reads only (wrong codes count towards the usual limit)
  book.post('/api/checkout/quote', async (c) => {
    if (!sameOriginReq(c.req.raw)) return json(c, { ok: false, error: 'Forbidden' }, 403);
    const ip = clientIp(c.req.raw);
    if (await rateLimited(c.env, `quote:${ip}`, 60, 600)) return json(c, { ok: false, field: '_', error: 'Too many changes in a short time. Please wait a minute.' }, 429);
    const r = await readBody(c);
    if (!r) return json(c, { ok: false, field: '_', error: BAD_REQUEST }, 400);
    const code = typeof r.b.code === 'string' ? r.b.code.trim().slice(0, 32) : '';
    if (code && (await codeTry(c.env, ip))) return json(c, { ok: false, field: 'code', error: TOO_MANY_CODES }, 429);
    const gift: Gift = { ...NO_GIFT, delivery: r.b.delivery === 'pickup' ? 'pickup' : 'email' };
    try {
      const input = buildInput(r.kind, r.ref, r.picks, gift);
      const q = await quoteOrder(c.env, input, code);
      if (code) await codeOk(c.env, ip);
      return json(c, { ok: true, ...quoteView(q, (await getSettings(c.env)).tax.name, input.kind) });
    } catch (e) {
      if (!(e instanceof CheckoutError)) throw e;
      if (code && !e.code.startsWith('code_')) await codeOk(c.env, ip);
      return json(c, { ok: false, field: codeField(e.code), code: e.code, error: e.message }, e.status);
    }
  });

  // Pay pressed: make the order and hold the places (nothing is charged here)
  book.post('/api/checkout', async (c) => {
    if (!sameOriginReq(c.req.raw)) return json(c, { ok: false, errors: { _: 'Forbidden' } }, 403);
    const ip = clientIp(c.req.raw);
    if (await rateLimited(c.env, `book:${ip}`, 20, 600)) return json(c, { ok: false, errors: { _: 'Too many attempts. Please wait a few minutes.' } }, 429);
    const r = await readBody(c);
    if (!r) return json(c, { ok: false, errors: { _: BAD_REQUEST } }, 400);
    if (typeof r.b.website === 'string' && r.b.website) return json(c, { ok: false, errors: { _: BAD_REQUEST } }, 400);
    const gift = r.kind === 'gift-card';
    const { v, e } = readContact(r.b, !gift);
    if (v.agree !== 'on') e.agree = 'Please agree to the refund policy.';
    const pickup = gift && v.delivery === 'pickup', forSelf = gift && v.giftFor === 'me';
    if (gift && !forSelf && !pickup) { if (!v.recipientName) e.recipientName = 'Who is it for?'; if (!isEmail(v.recipientEmail)) e.recipientEmail = 'Please enter their email.'; }
    if (Object.keys(e).length) return json(c, { ok: false, errors: e }, 400);
    const ua = c.req.header('user-agent');
    if (!(await turnstileOk(c.env, r.b.turnstile, ip))) {
      await siteLog(c.env, { level: 'warn', area: 'checkout', event: 'human_check_refused', message: 'The “I’m human” check was refused, so no booking was made', email: v.email, path: c.req.path, ua, detail: { kind: r.kind, ref: r.ref } });
      return json(c, { ok: false, errors: { _: 'Please complete the “I’m human” check and try again.' }, human: true }, 400);
    }
    // stops one person holding many places at once with unpaid checkouts (each hold lasts 15 minutes)
    const open = await c.env.DB.prepare(
      "SELECT COUNT(*) AS n FROM orders o JOIN customers cu ON cu.id = o.customer_id WHERE cu.email = ? AND o.status = 'pending' AND o.hold_expires_at > ?",
    ).bind(v.email, new Date().toISOString()).first<{ n: number }>();
    if ((open?.n ?? 0) >= MAX_OPEN_CHECKOUTS) {
      await siteLog(c.env, { level: 'warn', area: 'checkout', event: 'too_many_open', message: `Stopped: ${open?.n} unfinished checkouts with this email`, email: v.email, path: c.req.path, ua });
      return json(c, { ok: false, errors: { _: 'You already have a few unfinished checkouts. Please finish one, or wait 15 minutes and try again.' } }, 429);
    }
    if (v.code && (await codeTry(c.env, ip))) return json(c, { ok: false, errors: { code: TOO_MANY_CODES } }, 429);
    const g: Gift = { delivery: pickup ? 'pickup' : 'email', forSelf, name: v.name, email: v.email, recipientName: v.recipientName, recipientEmail: v.recipientEmail, message: v.message, deliverOn: v.deliverOn };
    try {
      const contact: Contact = { name: v.name, first: v.first, email: v.email, phone: v.phone };
      const { publicId, price } = await createOrder(c.env, buildInput(r.kind, r.ref, r.picks, g), contact, v.code);
      if (v.code) await codeOk(c.env, ip);
      await siteLog(c.env, { level: 'info', area: 'checkout', event: 'order_started', message: `Pay pressed: places held for “${r.kind}” (${r.picks.seats} ${r.picks.seats === 1 ? 'person' : 'people'}), ${price.chargeNow > 0 ? 'waiting for payment' : 'nothing to pay'}`,
        order: publicId, email: v.email, path: c.req.path, ua, detail: { kind: r.kind, ref: r.ref, date: r.picks.date || null, time: r.picks.time || null, code: v.code ? 'yes' : 'no', charge_cents: price.chargeNow } });
      return json(c, { ok: true, order: publicId, charge: price.chargeNow, total: price.total, confirm: price.chargeNow <= 0 ? `/order/${publicId}/confirm` : null });
    } catch (err) {
      if (!(err instanceof CheckoutError)) throw err;
      if (v.code && !err.code.startsWith('code_')) await codeOk(c.env, ip);
      const field = codeField(err.code);
      const gone = err.code === 'full' || err.code === 'date' || err.code === 'not_available';
      await siteLog(c.env, { level: gone ? 'warn' : 'info', area: 'checkout', event: `refused_${err.code}`.slice(0, 60), message: `Booking refused: ${err.message}`, email: v.email, path: c.req.path, ua, detail: { kind: r.kind, ref: r.ref, date: r.picks.date || null, time: r.picks.time || null } });
      return json(c, { ok: false, errors: { [field]: err.message }, gone, back: gone ? bookingUrl(r.kind, r.ref, r.picks, 'gone=1') : undefined }, err.status);
    }
  });

  // the customer changed something after a declined card: drop that unpaid order straight away (frees the places)
  book.post('/api/orders/:id/abandon', async (c) => {
    if (!sameOriginReq(c.req.raw)) return json(c, { ok: false }, 403);
    if (await rateLimited(c.env, `abandon:${clientIp(c.req.raw)}`, 30, 600)) return json(c, { ok: false }, 429);
    const o = await getOrder(c.env, c.req.param('id'));
    if (!o || o.status !== 'pending') return json(c, { ok: true });
    // atomic: refused (409) while a payment for this order is in progress
    if (!(await abandonOrder(c.env, o))) return json(c, { ok: false }, 409);
    return json(c, { ok: true });
  });
}
