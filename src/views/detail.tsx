// Class & event page, built around a booking card (inspired by booking-first studio apps):
// title → key facts → booking card (date/session pills, live summary, one big Book button) → photo and details.
import type { Child } from 'hono/jsx';
import type { CohortCard, Media, SiteSettings } from '../db/content';
import type { EventRow, ServiceRow, StaffRow, Window } from '../db/catalog';
import { addDays, addMinutes, formatDate, formatTime, money } from '../lib/format';
import { Accent, Arrow, Img } from './home';
import type { DetailBooking, DetailData } from './pages';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** One choice in the booking card. Without JavaScript each pill is simply a link to that booking. */
type Option = {
  key: string; pill: { top?: string; big: string; bottom?: string }; disabled?: boolean; badge?: string;
  title: string; lines: string[]; status?: { text: string; tone: 'ok' | 'low' | 'full' };
  price: number; unit?: string; href: string; cta: string; note?: string;
};

function durationText(min: number) {
  const h = Math.floor(min / 60), m = min % 60;
  if (!h) return `${m} min`;
  return `${h}${m === 30 ? '½' : m ? `h ${m}m` : ''} ${h === 1 && !m ? 'hour' : 'hours'}`;
}
const seats = (left: number, full: boolean): Option['status'] =>
  full || left <= 0 ? { text: 'Class full — join the waiting list', tone: 'full' } : left <= 3 ? { text: `Only ${left} spot${left === 1 ? '' : 's'} left`, tone: 'low' } : { text: `${left} spots left`, tone: 'ok' };

function weekTimes(ws: Window[]) {
  const groups = new Map<string, number[]>();
  for (const w of ws) { const k = `${formatTime(w.start_time)}–${formatTime(w.end_time)}`; groups.set(k, [...(groups.get(k) ?? []), w.weekday]); }
  return [...groups].map(([t, ds]) => `${ds.map((d) => SHORT[d]).join(', ')} · ${t}`);
}

function options(b: DetailBooking, tax: string): Option[] {
  if (b.type === 'cohorts') {
    return b.cohorts.map((c: CohortCard) => {
      const left = c.capacity - c.booked;
      const full = c.status === 'closed' || left <= 0;
      const last = addDays(c.start_date, 7 * (c.weeks - 1));
      return {
        key: `c${c.id}`,
        pill: { top: formatDate(c.start_date, { weekday: 'short' }), big: formatDate(c.start_date, { day: 'numeric' }), bottom: formatDate(c.start_date, { month: 'short' }) },
        disabled: full,
        title: `${formatDate(c.start_date, { weekday: 'long' })}s · ${c.level}`,
        lines: [
          `${formatTime(c.start_time)} – ${formatTime(addMinutes(c.start_time, c.duration_minutes))}`,
          c.weeks > 1 ? `${c.weeks} weeks: ${formatDate(c.start_date, { month: 'short', day: 'numeric' })} – ${formatDate(last, { month: 'short', day: 'numeric' })}` : formatDate(c.start_date, { weekday: 'long', month: 'long', day: 'numeric' }),
          ...(c.staff_name ? [`With ${c.staff_name}`] : []),
        ],
        status: seats(left, full), price: c.price_cents, unit: `+${tax}`,
        href: `/book/cohort/${c.id}${full ? '?waitlist=1' : ''}`, cta: full ? 'Join the waiting list' : c.weeks > 1 ? `Book ${c.weeks} weeks` : 'Book this class',
      };
    });
  }
  if (b.type === 'times') {
    return b.services.map((s: ServiceRow) => {
      const ws = b.windows.filter((w) => w.service_id === s.id);
      const short = s.name.replace(/ Pottery Class$| Class$/, '').replace('Private Class for ', 'For ');
      return {
        key: `s${s.id}`, pill: { big: short }, title: s.name,
        lines: [`${durationText(s.duration_minutes)} · up to ${s.capacity} ${s.capacity === 1 ? 'booking' : 'people'}`, ...(ws.length ? weekTimes(ws) : ['Pick a time with the studio when you book'])],
        price: s.price_cents, unit: `+${tax}`, href: `/book/service/${s.slug}`, cta: 'Choose a date & time',
      };
    });
  }
  if (b.type === 'events') {
    return b.events.map((e: EventRow) => {
      const when = e.recurrence === 'weekly' && e.recurrence_weekday != null ? `${SHORT[e.recurrence_weekday]} ${e.recurrence_time ? formatTime(e.recurrence_time) : ''}` : e.recurrence === 'monthly' ? 'Monthly' : e.name;
      const next = b.occurrences.filter((o) => o.event_id === e.id).slice(0, 3);
      return {
        key: `e${e.id}`, pill: { big: when.trim() }, title: e.name,
        lines: [
          e.recurrence === 'weekly' && e.recurrence_weekday != null ? `Every ${DAYS[e.recurrence_weekday]}${e.recurrence_time ? ` at ${formatTime(e.recurrence_time)}` : ''}` : 'Scheduled dates',
          `${durationText(e.duration_minutes)} · up to ${e.capacity} guests`,
          ...(next.length ? [`Next: ${next.map((o) => formatDate(o.date, { month: 'short', day: 'numeric' })).join(', ')}`] : []),
        ],
        status: e.deposit_percent ? { text: `Book with a ${e.deposit_percent}% deposit`, tone: 'ok' } : undefined,
        price: e.price_cents, unit: `/ person +${tax}`, href: `/book/event/${e.slug}`, cta: 'Choose a date',
      };
    });
  }
  return [];
}

function BookingCard({ d, booking, settings, slug, fromPrice }: { d: DetailData; booking: DetailBooking; settings: SiteSettings; slug: string; fromPrice: number | null }) {
  const opts = options(booking, settings.tax.name);
  const first = opts.find((o) => !o.disabled) ?? opts[0];
  const label = booking.type === 'cohorts' ? 'Start date' : booking.type === 'events' ? 'Session' : 'Option';
  return (
    <div class="bk" id="book" data-booking>
      {booking.type === 'enquiry' ? (
        <>
          <p class="bk-label">Private groups</p>
          <p class="bk-from">From <strong>{money(booking.fromPrice)}</strong> <small>/ person +{settings.tax.name}</small></p>
          <p class="bk-text">Tell us your date, group size and what you’d like to make — we’ll send a proposal within one business day.</p>
          <a class="bk-cta" href={`/contact?topic=${encodeURIComponent(slug)}#form`}><span>Plan your event</span><Arrow /></a>
        </>
      ) : opts.length === 0 ? (
        <>
          <p class="bk-label">{label}</p>
          <p class="bk-text">New dates are being scheduled. Leave your details and we’ll tell you first.</p>
          <a class="bk-cta" href={`/contact?topic=${encodeURIComponent(slug)}#form`}><span>Tell me when it opens</span><Arrow /></a>
        </>
      ) : (
        <>
          {opts.length > 1 || booking.type === 'cohorts' ? (
          <>
          <div class="bk-head"><p class="bk-label">{label}</p>{booking.type === 'cohorts' && <p class="bk-hint">{opts.length} upcoming</p>}</div>
          <div class={`bk-pills${booking.type === 'cohorts' ? ' is-dates' : ''}`} role="radiogroup" aria-label={label}>
            {opts.map((o) => (
              <a class={`bk-pill${o === first ? ' is-on' : ''}${o.disabled ? ' is-full' : ''}`} href={o.href} role="radio" aria-checked={o === first ? 'true' : 'false'}
                data-opt={JSON.stringify({ title: o.title, lines: o.lines, status: o.status, price: money(o.price), unit: o.unit, href: o.href, cta: o.cta })}>
                {o.pill.top && <span class="bk-pill-top">{o.pill.top}</span>}
                <span class="bk-pill-big">{o.pill.big}</span>
                {o.pill.bottom && <span class="bk-pill-bottom">{o.pill.bottom}</span>}
              </a>
            ))}
          </div>
          </>
          ) : <p class="bk-label">Book a session</p>}
          <div class="bk-sum" aria-live="polite">
            <p class="bk-sum-title" data-f="title">{first.title}</p>
            <ul data-f="lines">{first.lines.map((l) => <li>{l}</li>)}</ul>
            <p class={`bk-status is-${first.status?.tone ?? 'ok'}`} data-f="status" hidden={!first.status}>{first.status?.text ?? ''}</p>
          </div>
          <a class="bk-cta" href={first.href} data-f="cta"><span data-f="ctatext">{first.cta}</span><span class="bk-cta-price"><span data-f="price">{money(first.price)}</span> <small data-f="unit">{first.unit}</small></span></a>
        </>
      )}
      <p class="bk-foot">Questions first? <a href="/contact">Message the studio</a></p>
    </div>
  );
}

export function DetailPage({ d, booking, staff, fromPrice, media, settings, slug }: {
  d: DetailData; booking: DetailBooking; staff: StaffRow[]; fromPrice: number | null; media: Map<number, Media>; settings: SiteSettings; slug: string;
}) {
  const parent = d.parent === 'classes' ? { href: '/classes', label: 'Classes' } : { href: '/events', label: 'Events & workshops' };
  const name = d.heading.replace(/\*/g, '');
  return (
    <>
      <section class="dp">
        <div class="wrap">
          <nav class="dp-crumbs" aria-label="Breadcrumb"><a href={parent.href}>{parent.label}</a><span aria-hidden="true">/</span><span>{name}</span></nav>
          <div class="dp-grid">
            <div class="dp-main">
              <header class="dp-head">
                <h1><Accent text={d.heading} /></h1>
                <p class="dp-sub">{d.subheading}</p>
                <dl class="dp-facts">
                  {d.facts.map(([k, v]) => <div><dt>{k}</dt><dd>{v}</dd></div>)}
                  {fromPrice != null && <div class="is-price"><dt>From</dt><dd>{money(fromPrice)}</dd></div>}
                </dl>
              </header>
              <div class="dp-photo"><Img m={d.image_id ? media.get(d.image_id) : undefined} sizes="(min-width: 960px) 58vw, 100vw" /></div>
              <div class="dp-about">
                <h2>About this {d.parent === 'classes' ? 'class' : 'event'}</h2>
                {d.overview.map((p) => <p>{p}</p>)}
                {d.details && (
                  <details class="dp-more">
                    <summary>Full {d.parent === 'classes' ? 'course' : 'event'} details & policy</summary>
                    <div>
                      <p class="dp-more-title">{d.details.title}{d.details.summary && <span> · {d.details.summary}</span>}</p>
                      {d.details.paragraphs.map((p) => <p>{p}</p>)}
                      {d.details.policyTitle && <><p class="dp-more-title">{d.details.policyTitle}</p>{d.details.policy?.map((p) => <p>{p}</p>)}</>}
                    </div>
                  </details>
                )}
              </div>
              <div class="dp-two">
                <div class="dp-panel">
                  <h2>{d.includedTitle}</h2>
                  <ul class="dp-ticks">{d.included.map((x) => <li>{x}</li>)}</ul>
                </div>
                {staff.length > 0 && (
                  <div class="dp-panel">
                    <h2>{staff.length > 1 ? 'Your instructors' : 'Your instructor'}</h2>
                    <ul class="dp-staff">
                      {staff.map((s) => (
                        <li>
                          {s.photo_key ? <img src={`/media/${s.photo_key}`} alt="" width="56" height="56" loading="lazy" /> : <span class="dp-avatar" aria-hidden="true">{s.name[0]}</span>}
                          <div><p class="dp-staff-name">{s.name}</p>{s.bio && <p class="dp-staff-bio">{s.bio}</p>}</div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
              {d.note && <p class="dp-note">{d.note}</p>}
            </div>
            <aside class="dp-side" aria-label="Book">
              <BookingCard d={d} booking={booking} settings={settings} slug={slug} fromPrice={fromPrice} />
            </aside>
          </div>
        </div>
      </section>
      {booking.type !== 'enquiry' && fromPrice != null && (
        <div class="dp-bar" data-bar hidden>
          <div><p class="dp-bar-name">{name}</p><p class="dp-bar-price"><span data-f="price">{money(fromPrice)}</span> <small data-f="unit">+{settings.tax.name}</small></p></div>
          <a class="btn btn-primary" href="#book" data-f="cta">Book <Arrow /></a>
        </div>
      )}
      <script dangerouslySetInnerHTML={{ __html: DETAIL_JS }} />
    </>
  );
}

// Selecting a pill updates the summary, price and Book link; on phones a slim Book bar appears once the card scrolls away.
const DETAIL_JS = `(()=>{const card=document.querySelector('[data-booking]');if(!card)return;
const bar=document.querySelector('[data-bar]');
const set=(root,f,v)=>root&&root.querySelectorAll('[data-f="'+f+'"]').forEach(el=>{if(f==='lines'){el.innerHTML='';v.forEach(t=>{const li=document.createElement('li');li.textContent=t;el.appendChild(li)})}else if(f==='status'){el.hidden=!v;if(v){el.textContent=v.text;el.className='bk-status is-'+v.tone}}else if(f==='cta'){el.href=v}else el.textContent=v});
card.querySelectorAll('.bk-pill').forEach(p=>p.addEventListener('click',e=>{e.preventDefault();card.querySelectorAll('.bk-pill').forEach(x=>{x.classList.remove('is-on');x.setAttribute('aria-checked','false')});p.classList.add('is-on');p.setAttribute('aria-checked','true');
const o=JSON.parse(p.dataset.opt);set(card,'title',o.title);set(card,'lines',o.lines);set(card,'status',o.status);set(card,'price',o.price);set(card,'unit',o.unit);set(card,'cta',o.href);set(card,'ctatext',o.cta);
if(bar){set(bar,'price',o.price);set(bar,'unit',o.unit);bar.querySelector('[data-f="cta"]').href=o.href}}));
if(bar&&'IntersectionObserver'in window){bar.hidden=false;new IntersectionObserver(([en])=>bar.classList.toggle('is-shown',!en.isIntersecting&&en.boundingClientRect.top<0),{threshold:0}).observe(card)}
const on=card.querySelector('.bk-pill.is-on');if(on){const o=JSON.parse(on.dataset.opt);if(bar){bar.querySelector('[data-f="cta"]').href=o.href;set(bar,'price',o.price);set(bar,'unit',o.unit)}}})();`;

export type { Child };
