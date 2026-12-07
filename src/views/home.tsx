import type { CohortCard, Media, Section, SiteSettings } from '../db/content';
import { addDays, addMinutes, formatDate, formatTime, money } from '../lib/format';
import type { Shortcut } from '../db/shortcuts';

type Ctx = {
  settings: SiteSettings;
  media: Map<number, Media>;
  marquee: { text: string; href: string | null }[];
  cohorts: CohortCard[];
  fromPrices: Record<string, number | null>;
  /** "From" price per page, for the services section */
  pagePrices?: Map<string, number | null>;
  shortcuts: { list: Shortcut[]; pinned: string | null; next: Map<number, string>; media: Map<number, Media> };
};

export function Img({ m, sizes, class: cls, eager }: { m?: Media; sizes?: string; class?: string; eager?: boolean }) {
  if (!m) return null;
  return (
    <img
      src={`/media/${m.thumb_key ?? m.r2_key}`}
      srcset={m.thumb_key && m.width ? `/media/${m.thumb_key} 800w, /media/${m.r2_key} ${m.width}w` : undefined}
      alt={m.alt}
      width={m.width ?? undefined}
      height={m.height ?? undefined}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      fetchpriority={eager ? 'high' : undefined}
      sizes={sizes}
      class={cls}
    />
  );
}

/** Headings can mark one word or phrase with *asterisks* to show it in terracotta italic (the studio's heading style). */
export function Accent({ text }: { text: string }) {
  const parts = String(text ?? '').split(/\*([^*]+)\*/);
  return <>{parts.map((p, i) => (i % 2 ? <em class="accent">{p}</em> : p))}</>;
}

export const Arrow = () => (
  <svg class="arrow" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
    <path d="M4 10h11m-4-5 5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
  </svg>
);

export const Eyebrow = ({ children }: { children: any }) => <p class="eyebrow">{children}</p>;

function Hero({ d, ctx }: { d: any; ctx: Ctx }) {
  return (
    <section class="hero">
      <div class="hero-media">
        <Img m={ctx.media.get(d.image_id)} eager sizes="(min-width: 861px) 60vw, 100vw" />
        <span class="hero-stamp" aria-hidden="true">
          <svg viewBox="0 0 120 120" width="120" height="120">
            <defs><path id="stamp-circle" d="M60 60m-44 0a44 44 0 1 1 88 0a44 44 0 1 1-88 0" /></defs>
            <text><textPath href="#stamp-circle">{`${(ctx.settings.labels?.badge || 'Handmade in Winnipeg · Since 2019').toUpperCase()} ·`}</textPath></text>
          </svg>
        </span>
      </div>
      <div class="wrap hero-inner">
        <div class="hero-copy">
          {/* keep each "·" with the word before it, so a wrapped line never starts with a dot */}
          <Eyebrow>{String(d.eyebrow).replace(/ · /g, '\u00a0· ')}</Eyebrow>
          <h1><Accent text={d.title} /></h1>
          <p class="lead">{d.lead}</p>
          <div class="actions">
            <a class="btn btn-primary btn-lg" href={d.primary.href}>{d.primary.label} <Arrow /></a>
            <a class="btn btn-ghost btn-lg" href={d.secondary.href}>{d.secondary.label}</a>
          </div>
          <ul class="facts">
            {(d.facts as string[]).map((f) => <li>{f}</li>)}
          </ul>
        </div>
      </div>
    </section>
  );
}

function Marquee({ items }: { items: Ctx['marquee'] }) {
  if (!items.length) return null;
  const row = (hidden: boolean) => (
    <ul aria-hidden={hidden ? 'true' : undefined}>
      {items.map((i) => <li>{i.text}</li>)}
    </ul>
  );
  return (
    <section class="marquee" aria-label="What we offer">
      <div class="marquee-track">{row(false)}{row(true)}</div>
    </section>
  );
}

export function seatsLabel(left: number, full: boolean) {
  if (full || left <= 0) return 'Class full';
  if (left === 1) return 'Last spot';
  if (left <= 3) return `Only ${left} spots left`;
  return `${left} spots left`;
}

/** Rows of upcoming 6-week (or dated) classes with seats left and a Book button. Used on the homepage and class pages. */
export function CohortList({ cohorts, taxName }: { cohorts: CohortCard[]; taxName: string }) {
  return (
          <ol class="cohort-list">
            {cohorts.map((c) => {
              const left = c.capacity - c.booked;
              const full = c.status === 'closed' || left <= 0;
              const last = addDays(c.start_date, 7 * (c.weeks - 1));
              const sameMonth = last.slice(0, 7) === c.start_date.slice(0, 7);
              return (
                <li class={`cohort${full ? ' is-full' : ''}`}>
                  <div class="cohort-day">
                    <span class="cohort-weekday">{formatDate(c.start_date, { weekday: 'long' })}</span>
                    <span class="cohort-level">{c.level}</span>
                  </div>
                  <dl class="cohort-meta">
                    <div><dt>Starts</dt><dd>{formatDate(c.start_date, { month: 'short', day: 'numeric' })}</dd></div>
                    <div><dt>Time</dt><dd>{formatTime(c.start_time)} – {formatTime(addMinutes(c.start_time, c.duration_minutes))}</dd></div>
                    <div><dt>{c.weeks} weeks</dt><dd>
                      {formatDate(c.start_date, { month: 'short', day: 'numeric' })} – {formatDate(last, sameMonth ? { day: 'numeric' } : { month: 'short', day: 'numeric' })}
                    </dd></div>
                  </dl>
                  <div class="cohort-seats">
                    <span class="seat-dots" aria-hidden="true">
                      {Array.from({ length: c.capacity }, (_, i) => <span class={i < c.booked ? 'taken' : ''}></span>)}
                    </span>
                    <span class="seat-label">{seatsLabel(left, full)}</span>
                  </div>
                  <div class="cohort-buy">
                    <span class="price">{money(c.price_cents)} <small>+{taxName}</small></span>
                    {full ? (
                      <a class="btn btn-ghost" href={`/book/cohort/${c.id}?waitlist=1`}>Join waitlist</a>
                    ) : (
                      <a class="btn btn-primary" href={`/book/cohort/${c.id}`}>Book</a>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
  );
}

function Cohorts({ d, ctx }: { d: any; ctx: Ctx }) {
  const cohorts = ctx.cohorts;
  return (
    <section class="section cohorts" id="upcoming" aria-labelledby="upcoming-h">
      <div class="wrap">
        <div class="section-head split">
          <div>
            <Eyebrow>{d.eyebrow}</Eyebrow>
            <h2 id="upcoming-h"><Accent text={d.title} /></h2>
          </div>
          <p class="section-intro">{d.intro}</p>
        </div>
        {cohorts.length === 0 ? (
          <div class="empty">
            <p>New start dates are being scheduled. <a href="/contact">Ask to be told first</a> when the next 6-week classes open.</p>
          </div>
        ) : (
          <CohortList cohorts={cohorts} taxName={ctx.settings.tax.name} />
        )}
        <p class="section-foot"><a class="link" href="/classes/wheel-throwing">What you’ll learn in six weeks <Arrow /></a></p>
      </div>
    </section>
  );
}

/** Every service, in a few clear groups. Each card opens the page where the customer chooses and books. */
function Services({ d, ctx }: { d: any; ctx: Ctx }) {
  const slugOf = (href: string) => String(href ?? '').replace(/^\//, '');
  return (
    <section class="section svc" id="services" aria-labelledby="svc-h">
      <div class="wrap">
        <div class="section-head center">
          {d.eyebrow && <Eyebrow>{d.eyebrow}</Eyebrow>}
          <h2 id="svc-h"><Accent text={d.title} /></h2>
          {d.intro && <p class="section-intro">{d.intro}</p>}
        </div>
        {(d.groups as any[] ?? []).map((g, gi) => (
          <div class={`svc-group${g.title ? '' : ' is-flat'}`}>
            {g.title && (
              <div class="svc-head">
                <h3><Accent text={g.title} /></h3>
                {g.text && <p>{g.text}</p>}
              </div>
            )}
            <ul class={`svc-grid${(g.cards ?? []).length === 1 ? ' is-one' : ''}`}>
              {(g.cards as any[] ?? []).map((card) => {
                const from = ctx.pagePrices?.get(slugOf(card.href)) ?? null;
                return (
                  <li class="svc-card">
                    <a href={card.href}>
                      <span class="svc-media"><Img m={ctx.media.get(card.image_id)} sizes="(min-width: 960px) 22vw, (min-width: 600px) 30vw, 30vw" /></span>
                      <span class="svc-body">
                        {card.label && <span class="svc-label">{card.label}</span>}
                        <span class="svc-title">{card.title}</span>
                        {card.text && <span class="svc-text">{card.text}</span>}
                        {(card.chips as string[] ?? []).length > 0 && <span class="svc-chips">{(card.chips as string[]).join(' · ')}</span>}
                        <span class="svc-foot">
                          <span>{from != null ? <>From <b>{money(from)}</b> <small>+{ctx.settings.tax.name}</small></> : card.foot || 'Ask for a quote'}</span>
                          <Arrow />
                        </span>
                      </span>
                    </a>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

function Ways({ d, ctx }: { d: any; ctx: Ctx }) {
  return (
    <section class="section ways" aria-labelledby="ways-h">
      <div class="wrap">
        <div class="section-head center">
          <Eyebrow>{d.eyebrow}</Eyebrow>
          <h2 id="ways-h"><Accent text={d.title} /></h2>
          <p class="section-intro">{d.intro}</p>
        </div>
        <ul class="way-grid">
          {(d.cards as any[]).map((card) => {
            const from = card.price_from ? ctx.fromPrices[card.price_from] : null;
            return (
              <li class={`way accent-${card.accent}`}>
                <a href={card.href}>
                  <div class="way-media"><Img m={ctx.media.get(card.image_id)} sizes="(min-width: 960px) 25vw, (min-width: 600px) 50vw, 100vw" /></div>
                  <div class="way-body">
                    <p class="way-label">{card.label}</p>
                    <h3>{card.title}</h3>
                    <p>{card.text}</p>
                    <ul class="chips">{(card.chips as string[]).map((c) => <li>{c}</li>)}</ul>
                    <p class="way-foot">
                      <span>{from != null ? <>From {money(from)} <small>+{ctx.settings.tax.name}</small></> : 'Join the sign-up list'}</span>
                      <Arrow />
                    </p>
                  </div>
                </a>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

function About({ d, ctx }: { d: any; ctx: Ctx }) {
  return (
    <section class="section about" aria-labelledby="about-h">
      <div class="wrap about-grid">
        <div class="arch arch-about"><Img m={ctx.media.get(d.image_id)} sizes="(min-width: 960px) 36vw, 90vw" /></div>
        <div class="about-copy">
          <Eyebrow>{d.eyebrow}</Eyebrow>
          <blockquote id="about-h"><p>“{d.quote}”</p><footer>— Tolu</footer></blockquote>
          <p>{d.body}</p>
          <a class="link" href={d.cta.href}>{d.cta.label} <Arrow /></a>
        </div>
      </div>
    </section>
  );
}

function Gallery({ d, ctx }: { d: any; ctx: Ctx }) {
  return (
    <section class="section gallery" aria-labelledby="gallery-h">
      <div class="wrap">
        <div class="section-head split">
          <div>
            <Eyebrow>{d.eyebrow}</Eyebrow>
            <h2 id="gallery-h"><Accent text={d.title} /></h2>
          </div>
          <a class="link" href={d.cta.href}>{d.cta.label} <Arrow /></a>
        </div>
        <ul class="gallery-grid">
          {(d.media_ids as number[]).map((id) => (
            <li><Img m={ctx.media.get(id)} sizes="(min-width: 960px) 30vw, 50vw" /></li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Gift({ d, ctx }: { d: any; ctx: Ctx }) {
  const amounts = ctx.settings.gift_cards?.amounts ?? [];
  return (
    <section class="section gift" aria-labelledby="gift-h">
      <div class="wrap gift-grid">
        <div class="gift-card" aria-hidden="true">
          <img src="/brand/logo.webp" alt="" width="72" height="72" />
          <p class="gift-card-amount">${amounts[0] ?? 50}</p>
          <p class="gift-card-label">Experience gift card</p>
          <p class="gift-card-studio">{ctx.settings.studio.short_name}</p>
        </div>
        <div class="gift-copy">
          <Eyebrow>{d.eyebrow}</Eyebrow>
          <h2 id="gift-h"><Accent text={d.title} /></h2>
          <p>{d.body}</p>
          <ul class="ticks">{(d.points as string[]).map((p) => <li>{p}</li>)}</ul>
          <ul class="amounts" aria-label="Choose an amount">
            {amounts.map((a) => <li><a href={`/gift-cards?amount=${a}`}>${a}</a></li>)}
            <li><a href="/gift-cards?amount=custom">Custom</a></li>
          </ul>
          <a class="btn btn-light btn-lg" href={d.cta.href}>{d.cta.label} <Arrow /></a>
        </div>
      </div>
    </section>
  );
}

function Visit({ d, ctx }: { d: any; ctx: Ctx }) {
  const { studio, hours } = ctx.settings;
  return (
    <section class="section visit" aria-labelledby="visit-h">
      <div class="wrap visit-grid">
        <div>
          <Eyebrow>{d.eyebrow}</Eyebrow>
          <h2 id="visit-h"><Accent text={d.title} /></h2>
          <p>{d.body}</p>
          <div class="actions">
            <a class="btn btn-primary" href={d.cta.href}>{d.cta.label} <Arrow /></a>
            <a class="btn btn-ghost" href={studio.maps_url}>Get directions</a>
          </div>
        </div>
        <div class="visit-card">
          <h3>Studio hours</h3>
          <dl class="hours">
            {hours.map((h) => <div><dt>{h.label}</dt><dd>{h.value}</dd></div>)}
          </dl>
          <h3>Find us</h3>
          <address>
            {studio.address.line1}<br />{studio.address.city}, {studio.address.region}<br />
            <a href={`mailto:${studio.email}`}>{studio.email}</a><br />
            <a href={`tel:${studio.phone.replace(/[^+\d]/g, '')}`}>{studio.phone}</a>
          </address>
        </div>
      </div>
    </section>
  );
}

const RENDER: Record<string, (p: { d: any; ctx: Ctx }) => any> = {
  hero: Hero,
  marquee: ({ ctx }) => <Marquee items={ctx.marquee} />,
  cohorts: Cohorts,
  cards: Ways,
  services: Services,
  about: About,
  gallery: Gallery,
  giftcard: Gift,
  visit: Visit,
};

/** Booking shortcuts edited in the admin ("Book 6 Weeks Class below — Book now"). Ad visitors see theirs first. */
/** Booking shortcuts edited in the admin. Same job as the old "Book … below / Book now" boxes; ad visitors see theirs first. */
function Shortcuts({ ctx }: { ctx: Ctx }) {
  const { list, pinned, next, media } = ctx.shortcuts;
  if (!list.length) return null;
  return (
    <section class="sc" id="shortcuts" aria-label="Book now">
      <div class="wrap">
        <ul class={`sc-list count-${Math.min(list.length, 4)}`}>
          {list.map((s) => {
            const m = s.image_id ? media.get(s.image_id) : undefined;
            const meta = next.get(s.id) ?? s.detail;
            return (
              <li class={`sc-card${s.slug === pinned ? ' is-pinned' : ''}${m ? '' : ' no-photo'}`}>
                <a href={`/go/${s.slug}/book`}>
                  {m && <span class="sc-photo"><img src={`/media/${m.thumb_key ?? m.r2_key}`} alt="" width="120" height="120" /></span>}
                  <span class="sc-text">
                    {s.slug === pinned && <span class="sc-flag">From our ad</span>}
                    <span class="sc-title">{s.heading}</span>
                    {meta && <span class="sc-meta">{meta}</span>}
                  </span>
                  <span class="sc-go"><span class="sc-go-label">{s.button_label}</span><Arrow /></span>
                </a>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

export function HomePage({ sections, ctx }: { sections: Section[]; ctx: Ctx }) {
  return <><Shortcuts ctx={ctx} />{sections.map((s) => RENDER[s.kind]?.({ d: s.data, ctx }) ?? null)}</>;
}

export function NotFound() {
  return (
    <section class="section">
      <div class="wrap narrow">
        <p class="eyebrow">Page not found</p>
        <h1>We couldn’t find that <em class="accent">page</em></h1>
        <p class="lead">It may have moved when we rebuilt the website. These are the places most people are looking for:</p>
        <p class="nf-links">
          <a class="btn btn-primary" href="/classes">Classes</a> <a class="btn btn-ghost" href="/events">Events & workshops</a>{' '}
          <a class="btn btn-ghost" href="/open-studio">Open studio</a> <a class="btn btn-ghost" href="/contact">Contact us</a>
        </p>
      </div>
    </section>
  );
}
