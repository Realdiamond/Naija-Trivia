// Class & event page, built around a booking card (inspired by booking-first studio apps):
// title → key facts → booking card (date/session pills, live summary, one big Book button) → photo and details.
import type { Child } from 'hono/jsx';
import type { CohortCard, Media, SiteSettings } from '../db/content';
import type { EventRow, ServiceRow, StaffRow, Window } from '../db/catalog';
import { addMinutes, formatDate, formatTime, money, classWeeks } from '../lib/format';
import { Accent, Arrow, Img } from './home';
import type { DetailBooking, DetailData } from './pages';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** One choice in the booking card. Without JavaScript each pill is simply a link to that booking. */
type Option = {
  key: string; pill: { top?: string; big: string; bottom?: string }; disabled?: boolean; badge?: string;
  title: string; lines: string[]; status?: { text: string; tone: 'ok' | 'low' | 'full' };
  price: number; unit?: string; href: string; cta: string; note?: string; weeks?: string[];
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
      return {
        key: `c${c.id}`,
        pill: { top: formatDate(c.start_date, { weekday: 'short' }), big: formatDate(c.start_date, { day: 'numeric' }), bottom: formatDate(c.start_date, { month: 'short' }) },
        disabled: full,
        title: `${formatDate(c.start_date, { weekday: 'long' })}s · ${c.level}`,
        lines: [
          `${formatTime(c.start_time)} – ${formatTime(addMinutes(c.start_time, c.duration_minutes))}`,
          c.weeks > 1 ? `${c.weeks} weeks, every ${formatDate(c.start_date, { weekday: 'long' })}` : formatDate(c.start_date, { weekday: 'long', month: 'long', day: 'numeric' }),
          ...(c.staff_name ? [`With ${c.staff_name}`] : []),
        ],
        // each class date, so customers know exactly which days they are signing up for
        weeks: c.weeks > 1 ? classWeeks(c.start_date, c.weeks).map((w) => `Week ${w.week}|${formatDate(w.date, { month: 'short', day: 'numeric' })}`) : undefined,
        status: seats(left, full), price: c.price_cents, unit: `+${tax}`,
        href: `/book/cohort/${c.id}${full ? '?waitlist=1' : ''}`, cta: full ? 'Join the waiting list' : c.weeks > 1 ? `Book ${c.weeks} weeks` : 'Book this class',
      };
    });
  }
  if (b.type === 'times') {
    return b.services.map((s: ServiceRow) => {
      const ws = b.windows.filter((w) => w.service_id === s.id);
      const short = s.name.replace(/ Pottery Class$| Class$/, '').replace('Private Class for ', 'Private for ');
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
      // Weekly events always have dates. Others only when the studio has added one that still has room —
      // without one, don't offer a Book button that leads nowhere.
      const bookable = e.recurrence === 'weekly' || b.occurrences.some((o) => o.event_id === e.id && o.status === 'open' && o.booked < o.capacity);
      if (!bookable) {
        return {
          key: `e${e.id}`, pill: { big: when.trim() }, title: e.name,
          lines: ['New dates are added as they are scheduled', `${durationText(e.duration_minutes)} · up to ${e.capacity} guests`],
          status: { text: 'No dates scheduled right now', tone: 'full' as const },
          price: e.price_cents, unit: `/ person +${tax}`, href: `/contact?topic=${encodeURIComponent(`events/${e.slug}`)}#form`, cta: 'Ask about the next date',
        };
      }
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
          <p class="bk-label">Private booking</p>
          {booking.fromPrice ? <p class="bk-from">From <strong>{money(booking.fromPrice)}</strong> <small>/ person +{settings.tax.name}</small></p> : <p class="bk-from">Priced for your group</p>}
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
                data-opt={JSON.stringify({ title: o.title, lines: o.lines, weeks: o.weeks ?? [], status: o.status, price: money(o.price), unit: o.unit, href: o.href, cta: o.cta })}>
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
            <div class="bk-weeks" data-f="weeks" hidden={!first.weeks?.length}>
              <p class="bk-weeks-h">{first.weeks?.length ?? 0}-Week Program</p>
              <ol aria-label="Class dates">{(first.weeks ?? []).map((w) => { const [a, b] = w.split('|'); return <li>{a}: <b>{b}</b></li>; })}</ol>
            </div>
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
  const hide = new Set<string>((d as any).hide ?? []); // boxes the owner switched off in the visual editor
  return (
    <>
      <section class="dp">
        <div class="wrap">
          <nav class="dp-crumbs" aria-label="Breadcrumb"><a href={parent.href}>{parent.label}</a><span aria-hidden="true">/</span><span>{name}</span></nav>
          <div class="dp-grid">
            <div class="dp-main">
              <header class="dp-head">
                <h1><Accent text={d.heading} /></h1>
                {d.subheading && <p class="dp-sub">{d.subheading}</p>}
                <dl class="dp-facts">
                  {!hide.has('facts') && d.facts.map(([k, v]) => <div><dt>{k}</dt><dd>{v}</dd></div>)}
                  {fromPrice != null && <div class="is-price"><dt>From</dt><dd>{money(fromPrice)}</dd></div>}
                </dl>
              </header>
              <div class="dp-photo"><Img m={d.image_id ? media.get(d.image_id) : undefined} sizes="(min-width: 960px) 58vw, 100vw" /></div>
              <div class="dp-about">
                <h2>About this {d.parent === 'classes' ? 'class' : 'event'}</h2>
                {d.overview.map((p) => <p>{p}</p>)}
                {d.details && !hide.has('details') && (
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
                {!hide.has('included') && <div class="dp-panel">
                  <h2>{d.includedTitle}</h2>
                  <ul class="dp-ticks">{d.included.map((x) => <li>{x}</li>)}</ul>
                </div>}
                {staff.length > 0 && !hide.has('staff') && (
                  <div class="dp-panel">
                    <h2>{staff.length > 1 ? 'Your instructors' : 'Your instructor'}</h2>
                    <ul class="dp-staff">
                      {staff.map((s) => (
                        <li>
                          {s.photo_key ? <img src={`/media/${s.photo_key}`} alt="" width="56" height="56" loading="lazy" /> : <span class="dp-avatar" aria-hidden="true">{s.name[0]}</span>}
                          <div class={s.bio ? '' : 'dp-staff-solo'}><p class="dp-staff-name">{s.name}</p>{s.bio ? <p class="dp-staff-bio">{s.bio}</p> : <p class="dp-staff-bio">Instructor</p>}</div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
              {d.note && !hide.has('note') && <p class="dp-note">{d.note}</p>}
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
          <a class="btn btn-primary" href="#book" data-f="cta">{options(booking, settings.tax.name).every((o) => o.cta?.startsWith('Ask')) ? 'Ask' : 'Book'} <Arrow /></a>
        </div>
      )}
    </>
  );
}



export type { Child };
