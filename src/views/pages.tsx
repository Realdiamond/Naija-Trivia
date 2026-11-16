import type { Child } from 'hono/jsx';
import type { CohortCard, Media, SiteSettings } from '../db/content';
import type { EventRow, Occurrence, PackageRow, ServiceRow, StaffRow, Window } from '../db/catalog';
import { addMinutes, formatDate, formatTime, money } from '../lib/format';
import { Accent, Arrow, CohortList, Eyebrow, Img } from './home';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const plus = (s: SiteSettings) => <small>+{s.tax.name}</small>;
const timeRange = (a: string, b: string) => `${formatTime(a)} – ${formatTime(b)}`;

/** Header band used at the top of inner pages. */
export function PageBand({ eyebrow, heading, intro, crumb }: { eyebrow?: string; heading: string; intro?: string; crumb?: { href: string; label: string } }) {
  return (
    <section class="band">
      <div class="wrap band-inner">
        {crumb && <p class="crumb"><a href={crumb.href}>← {crumb.label}</a></p>}
        {eyebrow && <Eyebrow>{eyebrow}</Eyebrow>}
        <h1><Accent text={heading} /></h1>
        {intro && <p class="lead">{intro}</p>}
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ Classes / Events lists
export type ListCard = { label: string; title: string; chips: string[]; href: string; image_id: number; from?: number | null };

export function ListPage({ band, cards, media, settings }: { band: any; cards: ListCard[]; media: Map<number, Media>; settings: SiteSettings }) {
  return (
    <>
      <PageBand {...band} />
      <section class="section section-tight">
        <div class="wrap">
          <ul class="card-grid">
            {cards.map((c) => (
              <li class="pcard">
                <a href={c.href}>
                  <div class="pcard-media"><Img m={media.get(c.image_id)} sizes="(min-width: 960px) 33vw, (min-width: 600px) 50vw, 100vw" /></div>
                  <div class="pcard-body">
                    <p class="pcard-label">{c.label}</p>
                    <h2>{c.title}</h2>
                    <ul class="chips">{c.chips.map((x) => <li>{x}</li>)}</ul>
                    <p class="pcard-foot">
                      <span>{c.from != null ? <>From {money(c.from)} {plus(settings)}</> : 'Ask about pricing'}</span>
                      <Arrow />
                    </p>
                  </div>
                </a>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </>
  );
}

// ------------------------------------------------------------------ Class / event detail
export type DetailData = {
  heading: string; subheading: string; overview: string[]; facts: [string, string][]; includedTitle: string; included: string[];
  note: string; priceNote: string; parent: 'classes' | 'events'; image_id?: number; book: any;
  details?: { title: string; summary?: string; paragraphs: string[]; policyTitle?: string; policy?: string[] };
};
export type DetailBooking =
  | { type: 'cohorts'; cohorts: CohortCard[] }
  | { type: 'times'; services: ServiceRow[]; windows: Window[] }
  | { type: 'events'; events: EventRow[]; occurrences: Occurrence[] }
  | { type: 'enquiry'; fromPrice: number };

export function DetailPage({ d, booking, staff, fromPrice, media, settings, slug }: {
  d: DetailData; booking: DetailBooking; staff: StaffRow[]; fromPrice: number | null; media: Map<number, Media>; settings: SiteSettings; slug: string;
}) {
  const parent = d.parent === 'classes' ? { href: '/classes', label: 'All classes' } : { href: '/events', label: 'Events & workshops' };
  return (
    // On phones the order becomes: name → dates & booking → overview → the rest (image hidden). See .detail-flow in styles.css.
    <div class="detail-flow">
      <section class="detail-hero">
        <div class="wrap detail-grid">
          <div class="detail-col">
            <div class="detail-top">
              <p class="crumb"><a href={parent.href}>← {parent.label}</a></p>
              <Eyebrow>What to expect</Eyebrow>
              <h1><Accent text={d.heading} /></h1>
              <p class="detail-sub">{d.subheading}</p>
              {fromPrice != null && <p class="price-top">From <strong>{money(fromPrice)}</strong> {plus(settings)}</p>}
            </div>
            <div class="detail-body">
            {d.overview.map((p) => <p class="detail-text">{p}</p>)}
            {d.details && (
              <details class="more">
                <summary>View full {d.parent === 'classes' ? 'course' : 'event'} details</summary>
                <div class="more-body">
                  <p class="more-title">{d.details.title}{d.details.summary && <span> · {d.details.summary}</span>}</p>
                  {d.details.paragraphs.map((p) => <p>{p}</p>)}
                  {d.details.policyTitle && <><p class="more-title">{d.details.policyTitle}</p>{d.details.policy?.map((p) => <p>{p}</p>)}</>}
                </div>
              </details>
            )}
            <dl class="facts-row">{d.facts.map(([k, v]) => <div><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
            <div class="actions">
              <a class="btn btn-primary btn-lg" href="#book">{booking.type === 'enquiry' ? 'Plan your event' : 'See dates & book'} <Arrow /></a>
              {fromPrice != null && <p class="price-inline">From <strong>{money(fromPrice)}</strong> {plus(settings)}</p>}
            </div>
            </div>
          </div>
          <div class="arch detail-image"><Img m={d.image_id ? media.get(d.image_id) : undefined} eager sizes="(min-width: 900px) 40vw, 90vw" /></div>
        </div>
      </section>

      <section class="section section-sand detail-book" id="book" aria-labelledby="book-h">
        <div class="wrap">
          <div class="section-head split">
            <div>
              <Eyebrow>{booking.type === 'enquiry' ? 'Plan it with us' : 'Dates & booking'}</Eyebrow>
              <h2 id="book-h">{booking.type === 'cohorts' ? 'Choose your start date' : booking.type === 'enquiry' ? 'Tell us about your group' : 'Choose a session'}</h2>
            </div>
            <p class="section-intro">{d.priceNote}</p>
          </div>
          <Booking booking={booking} settings={settings} slug={slug} />
        </div>
      </section>

      <section class="section detail-rest">
        <div class="wrap two-col">
          <div class="panel">
            <h2 class="h3">{d.includedTitle}</h2>
            <ul class="ticklist">{d.included.map((x) => <li>{x}</li>)}</ul>
          </div>
          {staff.length > 0 && (
            <div class="panel">
              <h2 class="h3">{staff.length > 1 ? 'Your instructors' : 'Your instructor'}</h2>
              <ul class="staff-list">
                {staff.map((s) => (
                  <li>
                    {s.photo_key ? <img src={`/media/${s.photo_key}`} alt="" width="64" height="64" loading="lazy" /> : <span class="avatar" aria-hidden="true">{s.name[0]}</span>}
                    <div><p class="staff-name">{s.name}</p>{s.bio && <p class="staff-bio">{s.bio}</p>}</div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
        <div class="wrap">
          <div class="pricing">
            <Eyebrow>Pricing</Eyebrow>
            <div class="pricing-box">
              <p class="pricing-label">Starting price</p>
              <p class="pricing-value">{fromPrice != null ? <>From <span>{money(fromPrice)}</span> {plus(settings)}</> : 'Ask us for a quote'}</p>
              <p class="pricing-note">{d.priceNote}</p>
            </div>
          </div>
          <div class="cta-band">
            {d.note && <p>{d.note}</p>}
            <div class="cta-actions">
              <a class="btn btn-sand" href="#book">{booking.type === 'enquiry' ? 'Plan your event' : 'Book now'} <Arrow /></a>
              <a class="btn btn-outline-light" href={parent.href}>Back to {parent.label.toLowerCase()}</a>
              <a class="btn btn-outline-light" href="/contact">Contact us</a>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

function Booking({ booking, settings, slug }: { booking: DetailBooking; settings: SiteSettings; slug: string }) {
  if (booking.type === 'cohorts') {
    return booking.cohorts.length
      ? <CohortList cohorts={booking.cohorts} taxName={settings.tax.name} />
      : <Empty>New start dates are being scheduled. <a href="/contact">Ask to be told first</a> when they open.</Empty>;
  }
  if (booking.type === 'times') {
    return (
      <ul class="session-list">
        {booking.services.map((s) => {
          const w = booking.windows.filter((x) => x.service_id === s.id);
          return (
            <li class="session">
              <div class="session-main">
                <h3>{s.name}</h3>
                <p class="session-meta">{durationText(s.duration_minutes)} · up to {s.capacity} {s.capacity === 1 ? 'booking' : 'people'}</p>
                {w.length ? <WeekTimes windows={w} /> : <p class="session-meta">Dates are arranged with the studio — choose a time when you book.</p>}
              </div>
              <div class="session-buy">
                <span class="price">{money(s.price_cents)} {plus(settings)}</span>
                <a class="btn btn-primary" href={`/book/service/${s.slug}`}>Book <Arrow /></a>
              </div>
            </li>
          );
        })}
      </ul>
    );
  }
  if (booking.type === 'events') {
    if (!booking.events.length) return <Empty>No sessions are scheduled right now. <a href="/contact">Contact us</a> to hear about the next one.</Empty>;
    return (
      <>
      <ul class="session-list">
        {booking.events.map((e) => {
          const occ = booking.occurrences.filter((o) => o.event_id === e.id).slice(0, 4);
          return (
            <li class="session">
              <div class="session-main">
                <h3>{e.name}</h3>
                <p class="session-meta">{whenText(e)} · {durationText(e.duration_minutes)} · up to {e.capacity} guests</p>
                {occ.length > 0 && <p class="session-meta">Next: {occ.map((o) => formatDate(o.date, { weekday: 'short', month: 'short', day: 'numeric' })).join(', ')}</p>}
                {e.deposit_percent > 0 && <p class="session-deposit">Book with a {e.deposit_percent}% deposit</p>}
              </div>
              <div class="session-buy">
                <span class="price">{money(e.price_cents)} <small>/ person +{settings.tax.name}</small></span>
                <a class="btn btn-primary" href={`/book/event/${e.slug}`}>Book <Arrow /></a>
              </div>
            </li>
          );
        })}
      </ul>
      <p class="other-days">Prefer other days? <a href="/contact">Contact us</a> to discuss events and activities for your preferred day.</p>
      </>
    );
  }
  return (
    <div class="enquiry">
      <p>Packages start from <strong>{money(booking.fromPrice)}</strong> per person {plus(settings)}. Tell us your date, group size and what you’d like to make, and we’ll send you a proposal.</p>
      <a class="btn btn-primary btn-lg" href={`/contact?topic=${encodeURIComponent(slug)}#form`}>Send an enquiry <Arrow /></a>
    </div>
  );
}

const Empty = ({ children }: { children: Child }) => <div class="empty"><p>{children}</p></div>;

function durationText(min: number) {
  const h = Math.floor(min / 60), m = min % 60;
  return h ? `${h}${m === 30 ? '½' : m ? `h ${m}m` : ''} hour${h > 1 || m ? 's' : ''}` : `${m} minutes`;
}
function whenText(e: EventRow) {
  const t = e.recurrence_time ? formatTime(e.recurrence_time) : '';
  if (e.recurrence === 'weekly' && e.recurrence_weekday != null) return `${DAYS[e.recurrence_weekday]}s at ${t}`;
  if (e.recurrence === 'monthly') return `Monthly${t ? ` at ${t}` : ''}`;
  return t ? `Scheduled sessions at ${t}` : 'Scheduled sessions';
}

/** "Mon & Fri 4:30 – 6 pm" style list, grouping days that share the same hours. */
export function WeekTimes({ windows }: { windows: Window[] }) {
  const groups = new Map<string, number[]>();
  for (const w of windows) {
    const k = timeRange(w.start_time, w.end_time);
    groups.set(k, [...(groups.get(k) ?? []), w.weekday]);
  }
  return (
    <ul class="week-times">
      {[...groups].map(([range, days]) => <li><strong>{days.map((d) => SHORT[d]).join(', ')}</strong> {range}</li>)}
    </ul>
  );
}

// ------------------------------------------------------------------ Open studio
export function OpenStudioPage({ c, packages, windows, pass, minHours, settings }: {
  c: any; packages: PackageRow[]; windows: { morning: Window[]; evening: Window[]; access: Window[] }; pass: ServiceRow | null; minHours: number; settings: SiteSettings;
}) {
  const line = (l: string) => packages.filter((p) => p.line === l);
  const variants = (l: string) => {
    const byHours = new Map<number, PackageRow[]>();
    for (const p of line(l)) byHours.set(p.hours, [...(byHours.get(p.hours) ?? []), p]);
    return [...byHours.values()];
  };
  const PackCard = ({ group }: { group: PackageRow[] }) => {
    const p = group[0];
    return (
      <li class="pack">
        <p class="pcard-label">{p.line === 'practice' ? 'Practice' : 'Create'}</p>
        <h3>{p.hours} hours</h3>
        <p class="pack-price">{money(p.price_cents)} {plus(settings)}</p>
        <ul class="pack-rules">
          <li>{p.sessions === 1 ? 'One 2-hour session' : `${p.sessions} × 2-hour sessions`}</li>
          {p.sessions_within_days && <li>Book your second session within {p.sessions_within_days} days of the first</li>}
          {p.shelf_days_after_last && <li>Shelf space for {p.shelf_days_after_last} days after your {p.sessions > 1 ? 'last ' : ''}session</li>}
          {p.line === 'practice' && <li>Pieces are not kept</li>}
          {p.expires_after_days && !p.sessions_within_days && <li>Use within {p.expires_after_days} days</li>}
        </ul>
        <p class="pack-when">Book a morning or evening session:</p>
        <div class="pack-buy">
          {[...group].sort((x, y) => (x.time_of_day === 'morning' ? -1 : 1) - (y.time_of_day === 'morning' ? -1 : 1)).map((g) => (
            <a class="btn btn-primary" href={`/book/package/${g.slug}`} aria-label={`Book ${p.hours} hours ${p.line} — ${g.time_of_day}`}>
              {g.time_of_day === 'morning' ? 'Morning' : 'Evening'} <Arrow />
            </a>
          ))}
        </div>
      </li>
    );
  };
  return (
    <>
      <PageBand eyebrow={c.eyebrow} heading={c.heading} intro={c.intro} />
      <section class="section section-tight">
        <div class="wrap">
          <div class="os-times panel">
            <h2 class="h3">When you can come</h2>
            <div class="os-times-grid">
              <div><p class="pcard-label">Morning sessions</p><WeekTimes windows={windows.morning} /></div>
              <div><p class="pcard-label">Evening sessions</p><WeekTimes windows={windows.evening} /></div>
            </div>
            <p class="panel-note">Each session is 2 hours. Please book at least {minHours} hours ahead.</p>
          </div>
          {(['practice', 'create'] as const).map((l) => (
            <div class="os-line">
              <div class="os-line-head">
                <h2><Accent text={c.lines[l].title} /></h2>
                <p>{c.lines[l].text}</p>
                {c.lines[l].more && <MoreDetails items={c.lines[l].more} />}
              </div>
              <ul class="pack-grid">{variants(l).map((g) => <PackCard group={g} />)}</ul>
            </div>
          ))}
          <div class="os-line">
            <div class="os-line-head">
              <h2><Accent text={c.lines.access.title} /></h2>
              <p>{c.lines.access.text}</p>
              {c.lines.access.more && <MoreDetails items={c.lines.access.more} />}
              {windows.access.length > 0 && <WeekTimes windows={windows.access} />}
            </div>
            <ul class="pack-grid">
              {line('access').map((p) => (
                <li class="pack">
                  <p class="pcard-label">Access</p>
                  <h3>{p.sessions} days</h3>
                  <p class="pack-price">{money(p.price_cents)} {plus(settings)}</p>
                  <ul class="pack-rules"><li>{p.sessions} × 4-hour mornings</li>{p.expires_after_days && <li>Use within {p.expires_after_days} days</li>}</ul>
                  <div class="pack-buy"><a class="btn btn-primary" href={`/book/package/${p.slug}`}>Book <Arrow /></a></div>
                </li>
              ))}
              {pass && (
                <li class="pack pack-pass">
                  <p class="pcard-label">Pass</p>
                  <h3>Open Studio Pass</h3>
                  <p class="pack-price">{money(pass.price_cents)} {plus(settings)}</p>
                  <ul class="pack-rules"><li>4 weeks of scheduled studio blocks</li><li>Independent work, light support</li></ul>
                  <div class="pack-buy"><a class="btn btn-ghost" href="/classes/open-studio-pass">See the pass <Arrow /></a></div>
                </li>
              )}
            </ul>
          </div>
          {c.policy && (
            <div class="os-policy">
              <h2><Accent text={c.policy.title} /></h2>
              <p class="os-policy-lead">{c.policy.lead}</p>
              <dl>{c.policy.items.map(([k, v]: [string, string]) => <div><dt>{k}</dt><dd>{v}{k === 'How to reschedule' && <> — <a href={`mailto:${settings.studio.email}`}>{settings.studio.email}</a></>}</dd></div>)}</dl>
            </div>
          )}
        </div>
      </section>
    </>
  );
}

const MoreDetails = ({ items }: { items: string[] }) => (
  <details class="more">
    <summary>View open studio details</summary>
    <div class="more-body">{items.map((p) => <p>{p}</p>)}</div>
  </details>
);

// ------------------------------------------------------------------ Glaze Research Lab
export function GlazeLabPage({ c, media, sent, errors, values }: { c: any; media: Map<number, Media>; sent: boolean; errors: Record<string, string>; values: Record<string, string> }) {
  return (
    <>
      <PageBand eyebrow={c.eyebrow} heading={c.heading} intro={c.intro} />
      <section class="section section-tight">
        <div class="wrap two-col two-col-wide">
          <div>
            <h2><Accent text={c.projectTitle} /></h2>
            {c.project.map((p: string) => <p class="detail-text">{p}</p>)}
            <div class="panel">
              <h3>{c.howTitle}</h3>
              <ol class="numlist">{c.how.map((x: string) => <li>{x}</li>)}</ol>
            </div>
          </div>
          <div class="stack">
            <div class="arch lab-image"><Img m={media.get(c.image_ids?.[0])} sizes="(min-width: 900px) 35vw, 90vw" /></div>
            <div class="panel">
              <h3>{c.focusTitle}</h3>
              <ul class="ticklist">{c.focus.map((x: string) => <li>{x}</li>)}</ul>
            </div>
            <ContactForm id="form" action="/glaze-lab" title="Reserve a spot" intro="Leave your details and we’ll contact you when the next season opens." sent={sent} sentText="Thanks — you’re on the list. We’ll be in touch about the next season."
              fields={[['name', 'Name', 'text', true], ['email', 'Email', 'email', true], ['phone', 'Phone', 'tel', true]]} errors={errors} values={values} button="Reserve my spot" />
          </div>
        </div>
      </section>
    </>
  );
}

// ------------------------------------------------------------------ Gift cards
export function GiftCardsPage({ c, settings }: { c: any; settings: SiteSettings }) {
  const amounts = settings.gift_cards?.amounts ?? [];
  return (
    <>
      <PageBand eyebrow={c.eyebrow} heading={c.heading} intro={c.intro} />
      <section class="section section-tight">
        <div class="wrap gift-pick">
          <div class="gift-card gift-card-static" aria-hidden="true">
            <img src="/brand/logo.webp" alt="" width="72" height="72" />
            <p class="gift-card-amount">${amounts[0] ?? 50}</p>
            <p class="gift-card-label">Experience gift card</p>
            <p class="gift-card-studio">{settings.studio.short_name}</p>
          </div>
          <div>
            <h2>Choose an <em class="accent">amount</em></h2>
            <p class="section-intro">Gift cards can be used toward any class, workshop or open studio session. Gift cards don’t have GST added.</p>
            <ul class="amounts amounts-light">
              {amounts.map((a) => <li><a href={`/book/gift-card?amount=${a}`}>${a}</a></li>)}
              <li><a href="/book/gift-card?amount=custom">Custom</a></li>
            </ul>
          </div>
        </div>
      </section>
      <section class="section section-sand">
        <div class="wrap">
          <div class="section-head center"><Eyebrow>Simple & thoughtful</Eyebrow><h2>How gift cards <em class="accent">work</em></h2></div>
          <ol class="steps">{c.steps.map(([t, x]: [string, string], i: number) => <li><span class="step-n">{String(i + 1).padStart(2, '0')}</span><h3>{t}</h3><p>{x}</p></li>)}</ol>
        </div>
      </section>
      <section class="section">
        <div class="wrap narrow">
          <div class="section-head"><Eyebrow>Questions</Eyebrow><h2>Gift card <em class="accent">FAQs</em></h2></div>
          <div class="faq">{c.faq.map(([q, a]: [string, string]) => <details><summary>{q}</summary><p>{a}</p></details>)}</div>
        </div>
      </section>
    </>
  );
}

// ------------------------------------------------------------------ About
export function AboutPage({ c, media }: { c: any; media: Map<number, Media> }) {
  return (
    <>
      <PageBand eyebrow={c.eyebrow} heading={c.heading} intro={c.intro} />
      <section class="section section-tight">
        <div class="wrap about-grid">
          <div class="arch arch-about"><Img m={media.get(c.image_ids?.[0])} eager sizes="(min-width: 960px) 36vw, 90vw" /></div>
          <div class="about-copy">
            <Eyebrow>The artist</Eyebrow>
            <h2><Accent text={c.artistTitle} /></h2>
            {c.story.map((p: string) => <p class="detail-text">{p}</p>)}
          </div>
        </div>
      </section>
      <section class="section section-sand">
        <div class="wrap">
          <div class="section-head center"><Eyebrow>How I work</Eyebrow><h2><Accent text={c.principlesTitle} /></h2></div>
          <ul class="principles">{c.principles.map(([t, x]: [string, string]) => <li class="panel"><h3>{t}</h3><p>{x}</p></li>)}</ul>
          <blockquote class="big-quote"><p>“{c.quote}”</p><footer>— Tolu</footer></blockquote>
        </div>
      </section>
      <section class="section">
        <div class="wrap narrow center-text">
          <Eyebrow>Come & make</Eyebrow>
          <h2><Accent text={c.closingTitle} /></h2>
          <p class="lead center-lead">{c.closing}</p>
          <div class="actions center-actions">
            <a class="btn btn-primary btn-lg" href="/classes">Browse classes <Arrow /></a>
            <a class="btn btn-ghost btn-lg" href="/events">Book an event</a>
          </div>
        </div>
      </section>
    </>
  );
}

// ------------------------------------------------------------------ Portfolio
export function PortfolioPage({ c, items }: { c: any; items: { title: string; r2_key: string; thumb_key: string | null; alt: string; width: number | null; height: number | null }[] }) {
  return (
    <>
      <PageBand eyebrow={c.eyebrow} heading={c.heading} intro={c.intro} />
      <section class="section section-tight">
        <div class="wrap">
          <ul class="masonry">
            {items.map((i) => (
              <li>
                <a href={`/media/${i.r2_key}`} target="_blank" rel="noopener">
                  <img src={`/media/${i.thumb_key ?? i.r2_key}`} alt={i.alt || i.title || 'Ceramic piece by Tolu'} width={i.width ?? undefined} height={i.height ?? undefined} loading="lazy" decoding="async" />
                </a>
                {i.title && <p class="masonry-cap">{i.title}</p>}
              </li>
            ))}
          </ul>
        </div>
      </section>
    </>
  );
}

// ------------------------------------------------------------------ Contact / Feedback / forms
type Field = [name: string, label: string, type: string, required: boolean];

export function ContactForm({ id, action, title, intro, fields, errors, values, sent, sentText, button, extra }: {
  id: string; action: string; title: string; intro?: string; fields: Field[]; errors: Record<string, string>; values: Record<string, string>;
  sent: boolean; sentText: string; button: string; extra?: Child;
}) {
  if (sent) return <div class="panel form-done" id={id} role="status"><h3>Message received</h3><p>{sentText}</p></div>;
  return (
    <form class="panel site-form" id={id} method="post" action={`${action}#${id}`} novalidate>
      <h3>{title}</h3>
      {intro && <p class="muted">{intro}</p>}
      {Object.keys(errors).length > 0 && <p class="form-error" role="alert">Please check the highlighted fields.</p>}
      {fields.map(([name, label, type, req]) => (
        <label>
          <span>{label}{req ? ' *' : <span class="opt"> (optional)</span>}</span>
          {type === 'textarea'
            ? <textarea name={name} rows={6} required={req} maxlength={4000}>{values[name] ?? ''}</textarea>
            : <input type={type} name={name} value={values[name] ?? ''} required={req} maxlength={200} autocomplete={name === 'phone' ? 'tel' : name} />}
          {errors[name] && <span class="field-error">{errors[name]}</span>}
        </label>
      ))}
      {extra}
      {/* spam trap: real people never see or fill this */}
      <div class="hp" aria-hidden="true"><label>Leave this empty<input type="text" name="website" tabindex={-1} autocomplete="off" /></label></div>
      <button class="btn btn-primary btn-lg">{button} <Arrow /></button>
    </form>
  );
}

export function ContactPage({ c, settings, sent, errors, values }: { c: any; settings: SiteSettings; sent: boolean; errors: Record<string, string>; values: Record<string, string> }) {
  const { studio, hours } = settings;
  return (
    <>
      <PageBand eyebrow={c.eyebrow} heading={c.heading} intro={c.intro} />
      <section class="section section-tight">
        <div class="wrap two-col two-col-wide">
          <ContactForm id="form" action="/contact" title="Send us a message" intro={c.formNote} sent={sent} sentText="Thanks — we’ll reply within one business day."
            fields={[['name', 'Name', 'text', true], ['email', 'Email', 'email', true], ['phone', 'Phone', 'tel', false], ['message', 'Your message', 'textarea', true]]}
            errors={errors} values={values} button="Send message" />
          <div class="visit-card">
            <h3>Studio hours</h3>
            <dl class="hours">{hours.map((h) => <div><dt>{h.label}</dt><dd>{h.value}</dd></div>)}</dl>
            <h3>Find us</h3>
            <address>
              {studio.address.line1}<br />{studio.address.city}, {studio.address.region}<br />
              <a href={`mailto:${studio.email}`}>{studio.email}</a><br />
              <a href={`tel:${studio.phone.replace(/[^+\d]/g, '')}`}>{studio.phone}</a>
            </address>
            <a class="btn btn-ghost" href={studio.maps_url}>Get directions</a>
          </div>
        </div>
      </section>
    </>
  );
}

export function FeedbackPage({ c, sent, errors, values }: { c: any; sent: boolean; errors: Record<string, string>; values: Record<string, string> }) {
  return (
    <>
      <PageBand eyebrow={c.eyebrow} heading={c.heading} intro={c.intro} />
      <section class="section section-tight">
        <div class="wrap narrow">
          <ContactForm id="form" action="/feedback" title="Your feedback" sent={sent} sentText="Thank you — your feedback helps us improve."
            fields={[['message', 'Your message', 'textarea', true]]} errors={errors} values={values} button="Send feedback" />
        </div>
      </section>
    </>
  );
}

export function PolicyPage({ c }: { c: any }) {
  return (
    <>
      <PageBand eyebrow={c.eyebrow} heading={c.heading} intro={c.intro || undefined} />
      <section class="section section-tight">
        <div class="wrap narrow prose">
          {c.sections.map(([h, ps]: [string, string[]]) => <><h2 class="h3">{h}</h2>{ps.map((p) => <p>{p}</p>)}</>)}
        </div>
      </section>
    </>
  );
}

export { DAYS, timeRange, addMinutes };
