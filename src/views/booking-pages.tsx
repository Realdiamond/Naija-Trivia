// Open studio, gift cards and the Classes / Events list pages, in the same booking-card style as class pages.
import type { Media, SiteSettings } from '../db/content';
import type { PackageRow, ServiceRow, Window } from '../db/catalog';
import { formatTime, money } from '../lib/format';
import { Arrow, Img } from './home';

const SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const clean = (s: string) => String(s ?? '').replace(/\*/g, '');

export function PageHead({ crumb, title, sub }: { crumb?: string; title: string; sub?: string }) {
  return (
    <header class="ph">
      {crumb && <p class="ph-crumb">{crumb}</p>}
      <h1>{clean(title)}</h1>
      {sub && <p class="ph-sub">{sub}</p>}
    </header>
  );
}

function times(ws: Window[]) {
  const g = new Map<string, number[]>();
  for (const w of ws) { const k = `${formatTime(w.start_time)}–${formatTime(w.end_time)}`; g.set(k, [...(g.get(k) ?? []), w.weekday]); }
  return [...g].map(([t, ds]) => ({ days: ds.map((d) => SHORT[d]).join(', '), t }));
}

// ------------------------------------------------------------------ Classes / Events list
export type ListCard2 = { label: string; title: string; chips: string[]; href: string; image_id: number; from?: number | null; next?: string | null };

export function ListPage2({ band, cards, media, settings }: { band: any; cards: ListCard2[]; media: Map<number, Media>; settings: SiteSettings }) {
  return (
    <section class="lp">
      <div class="wrap">
        <PageHead title={band.heading} sub={band.intro} />
        <ul class="lp-grid">
          {cards.map((c) => (
            <li>
              <a class="lp-card" href={c.href}>
                <span class="lp-photo">
                  <Img m={media.get(c.image_id)} sizes="(min-width: 960px) 33vw, (min-width: 600px) 50vw, 100vw" />
                  <span class="lp-label">{c.label}</span>
                </span>
                <span class="lp-body">
                  <span class="lp-title">{c.title}</span>
                  <span class="lp-chips">{c.chips.join(' · ')}</span>
                  {c.next && <span class="lp-next">{c.next}</span>}
                  <span class="lp-foot">
                    <span>{c.from != null ? <>From <b>{money(c.from)}</b> <small>+{settings.tax.name}</small></> : 'Ask for a quote'}</span>
                    <span class="lp-go"><Arrow /></span>
                  </span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ Open studio
type Pick = { slug: string; line: string; tod: string; size: string; price: string; rules: string[]; title: string };

export function OpenStudioPage2({ c, packages, windows, pass, minHours, settings }: {
  c: any; packages: PackageRow[]; windows: { morning: Window[]; evening: Window[]; access: Window[] }; pass: ServiceRow | null; minHours: number; settings: SiteSettings;
}) {
  const sizeOf = (p: PackageRow) => (p.line === 'access' ? `${p.sessions} days` : `${p.hours} hours`);
  // the access times come from that package's own session, so an evening access package says evenings, not mornings
  const accessTimeText = (p: PackageRow) => {
    const t = times(windows.access.filter((w) => w.service_id === p.session_service_id));
    return t.length ? t.map((x) => x.t).join(' or ') : null;
  };
  const accessHasMorning = windows.access.some((w) => w.start_time < '12:00');
  const accessHasEvening = windows.access.some((w) => w.start_time >= '12:00');
  const accessHeading = accessHasMorning && accessHasEvening ? 'Access' : accessHasEvening ? 'Access evenings' : 'Access mornings';
  const accessHint = accessHasMorning && accessHasEvening ? 'Mornings or evenings, 4 hours' : accessHasEvening ? 'Full evenings, 4 hours' : 'Full mornings, 10–2';
  const rulesOf = (p: PackageRow) => [
    p.line === 'access' ? (accessTimeText(p) ? `${p.sessions} × 4-hour ${p.time_of_day} sessions, ${accessTimeText(p)}` : `${p.sessions} × 4-hour ${p.time_of_day} sessions`) : p.sessions === 1 ? 'One 2-hour session' : `${p.sessions} × 2-hour sessions`,
    ...(p.sessions_within_days ? [`Second session within ${p.sessions_within_days} days of the first`] : []),
    ...(p.shelf_days_after_last ? [`Shelf space for ${p.shelf_days_after_last} days after your ${p.sessions > 1 ? 'last ' : ''}session`] : []),
    ...(p.line === 'practice' ? ['Pieces are not kept'] : p.line === 'create' ? ['Keep what you make'] : ['Bring your own clay or buy it here']),
    ...(p.expires_after_days && !p.sessions_within_days ? [`Use within ${p.expires_after_days} days`] : []),
  ];
  const picks: Pick[] = packages.map((p) => ({ slug: p.slug, line: p.line, tod: p.time_of_day, size: sizeOf(p), price: money(p.price_cents), rules: rulesOf(p), title: `${p.line[0].toUpperCase()}${p.line.slice(1)} · ${sizeOf(p)} · ${p.time_of_day}` }));
  const LINES: { key: string; label: string; hint?: string }[] = [
    { key: 'practice', label: 'Practice' },
    { key: 'create', label: 'Create', hint: 'Make & keep, shelf included' },
    { key: 'access', label: 'Access', hint: accessHint },
  ].filter((l) => picks.some((p) => p.line === l.key));
  const first = picks.find((p) => p.line === 'practice' && p.tod === 'evening') ?? picks[0];
  const lineText = c.lines ?? {};
  return (
    <section class="dp os2">
      <div class="wrap">
        <div class="dp-grid">
          <div class="dp-main">
            <div class="dp-head">
              <PageHead crumb="Studio rental" title={clean(c.heading).replace(/\s*\(Studio Rental\)/i, '')} sub={c.intro} />
              <dl class="dp-facts">
                <div><dt>Sessions</dt><dd>2 hours</dd></div>
                <div><dt>Book</dt><dd>{minHours} h ahead</dd></div>
                <div class="is-price"><dt>From</dt><dd>{money(Math.min(...packages.map((p) => p.price_cents)))}</dd></div>
              </dl>
            </div>
            <div class="os2-times">
              <h2>When you can come</h2>
              <div class="os2-times-grid">
                {(['morning', 'evening', 'access'] as const).map((k) => windows[k].length > 0 && (
                  <div class="os2-time">
                    <p class="os2-time-h">{k === 'access' ? accessHeading : k === 'morning' ? 'Morning sessions' : 'Evening sessions'}</p>
                    {times(windows[k]).map((x) => <p><b>{x.days}</b><span>{x.t}</span></p>)}
                  </div>
                ))}
              </div>
            </div>
            <div class="dp-about">
              <h2>Which option is right for me?</h2>
              {(['practice', 'create', 'access'] as const).map((k) => lineText[k] && (
                <details class="dp-more">
                  <summary>{clean(lineText[k].title).replace('Studio rental | ', '')}</summary>
                  <div>
                    <p>{lineText[k].text}</p>
                    {(lineText[k].more ?? []).map((p: string) => <p>{p}</p>)}
                  </div>
                </details>
              ))}
            </div>
            <div class="os2-compare">
              <h2>All prices</h2>
              <table>
                <thead><tr><th>Package</th><th>Morning</th><th>Evening</th></tr></thead>
                <tbody>
                  {LINES.flatMap((l) => [...new Set(picks.filter((p) => p.line === l.key).map((p) => p.size))].map((size) => {
                    const m = picks.find((p) => p.line === l.key && p.size === size && p.tod === 'morning');
                    const e = picks.find((p) => p.line === l.key && p.size === size && p.tod === 'evening');
                    return <tr><th>{l.label} · {size}</th><td>{m ? <a href={`/book/package/${m.slug}`}>{m.price}</a> : '—'}</td><td>{e ? <a href={`/book/package/${e.slug}`}>{e.price}</a> : '—'}</td></tr>;
                  }))}
                  {pass && <tr><th><a href="/classes/open-studio-pass">Open Studio Pass · 4 weeks</a></th><td colspan={2}><a href="/classes/open-studio-pass">{money(pass.price_cents)}</a></td></tr>}
                </tbody>
              </table>
              <p class="os2-tax">Prices before {settings.tax.name}.</p>
            </div>
            {c.policy && (
              <div class="dp-note os2-policy">
                <p class="os2-policy-h">{clean(c.policy.title)}</p>
                <p>{c.policy.lead}</p>
                <ul>{c.policy.items.map(([k, v]: [string, string]) => <li><b>{k}.</b> {v}{k === 'How to reschedule' && <> <a href={`mailto:${settings.studio.email}`}>{settings.studio.email}</a></>}</li>)}</ul>
              </div>
            )}
          </div>
          <aside class="dp-side" aria-label="Book open studio">
            <div class="bk" id="book" data-os data-picks={JSON.stringify(picks)}>
              <p class="bk-label">Type</p>
              <div class="bk-pills os2-lines" data-group="line">
                {LINES.map((l) => <a class={`bk-pill os2-line${l.key === first.line ? ' is-on' : ''}`} href={`/book/package/${picks.find((p) => p.line === l.key)!.slug}`} data-v={l.key}><span class="bk-pill-big">{l.label}</span>{l.hint && <span class="os2-hint">{l.hint}</span>}</a>)}
              </div>
              <p class="bk-label os2-gap">Length</p>
              <div class="bk-pills" data-group="size" />
              <p class="bk-label os2-gap">Time of day</p>
              <div class="bk-pills" data-group="tod" />
              <div class="bk-sum" aria-live="polite">
                <p class="bk-sum-title" data-f="title">{first.title}</p>
                <ul data-f="lines">{first.rules.map((r) => <li>{r}</li>)}</ul>
              </div>
              <a class="bk-cta" href={`/book/package/${first.slug}`} data-f="cta"><span>Book</span><span class="bk-cta-price"><span data-f="price">{first.price}</span> <small>+{settings.tax.name}</small></span></a>
              <p class="bk-foot">Questions first? <a href="/contact">Message the studio</a></p>
            </div>
          </aside>
        </div>
      </div>
    </section>
  );
}



// ------------------------------------------------------------------ Gift cards
export function GiftCardsPage2({ c, settings }: { c: any; settings: SiteSettings }) {
  const amounts = settings.gift_cards?.amounts ?? [50, 75, 100, 150, 200];
  const first = amounts.includes(100) ? 100 : amounts[0];
  const printed = settings.gift_cards?.printed_enabled === false ? [] : (settings.gift_cards?.printed_amounts ?? [50, 100, 200]);
  return (
    <section class="dp gc2">
      <div class="wrap">
        <div class="dp-grid">
          <div class="dp-main">
            <div class="dp-head">
              <PageHead crumb="Gift cards" title={c.heading} sub={c.intro} />
            </div>
            <div class="gc2-card" aria-hidden="true">
              <div class="gc2-card-in">
                <img src="/brand/logo.webp" alt="" width="56" height="56" />
                <p class="gc2-amount" data-preview>${first}</p>
                <p class="gc2-name">Experience gift card</p>
                <p class="gc2-studio">{settings.studio.short_name}</p>
              </div>
            </div>
            <ol class="gc2-steps">
              {c.steps.map(([t, x]: [string, string], i: number) => <li><span>{i + 1}</span><div><b>{t}</b><p>{x}</p></div></li>)}
            </ol>
            <div class="dp-about">
              <h2>Questions</h2>
              {c.faq.map(([q, a]: [string, string]) => <details class="dp-more"><summary>{q}</summary><div><p>{a}</p></div></details>)}
            </div>
          </div>
          <aside class="dp-side" aria-label="Buy a gift card">
            <form class="bk" id="book" method="get" action="/book/gift-card" data-gc>
              <p class="bk-label">Amount</p>
              <div class="bk-pills gc2-amounts">
                {amounts.map((a) => <label class={`bk-pill${a === first ? ' is-on' : ''}`}><input type="radio" name="amount" value={a} checked={a === first} /><span class="bk-pill-big">${a}</span></label>)}
                <label class="bk-pill"><input type="radio" name="amount" value="custom" /><span class="bk-pill-big">Other</span></label>
              </div>
              <label class="gc2-custom" hidden>Your amount (CA$)<input type="number" name="custom" min={String(settings.gift_cards?.custom_min ?? 25)} max={String(settings.gift_cards?.custom_max ?? 1000)} step="1" inputmode="numeric" placeholder="e.g. 120" /></label>
              <div class="bk-sum">
                <ul>
                  <li>Use it for any class, workshop or open studio</li>
                  <li>Emailed straight away, or on a date you choose{printed.length ? <> — or a printed card to collect at the studio (${printed.join(", $")})</> : null}</li>
                  <li>Never expires · no {settings.tax.name} on gift cards</li>
                </ul>
              </div>
              <button class="bk-cta" type="submit"><span>Buy gift card</span><span class="bk-cta-price" data-total>${first}</span></button>
              <p class="bk-foot">Next you choose who it’s for — someone else or yourself.</p>
            </form>
          </aside>
        </div>
      </div>
    </section>
  );
}


