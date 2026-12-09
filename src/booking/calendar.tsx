// The month calendar on the booking pages (drop-in style classes, events, Open Studio packages).
// The page arrives with the month already drawn (it also works without JavaScript: every day and time is a link).
// /js/book.js then takes over: taps are instant (no page reload), the next month is fetched in the background,
// and the times refresh quietly when the page has been open a while. The final check is at "Continue".
import type { Env } from '../env';
import { addDays, formatDate, formatTime, todayIn } from '../lib/format';
import { bookAheadDays, eventSlots, monthWindow, serviceSlots } from './avail';

/** One month: [time, end, places left] for every date that has times. */
export type MonthData = { m: string; label: string; prev: string | null; next: string | null; from: string; to: string; days: Record<string, [string, string, number][]> };
export type Pick = { date: string; time: string };
export type CalCfg = {
  kind: 'service' | 'package' | 'event'; src: string; month: MonthData; need: number; word: string;
  within: number | null; by: string | null; distinct: boolean; picked: Pick[]; date: string | null;
};

const monthOf = (d: string) => d.slice(0, 7);
const label = (m: string) => formatDate(`${m}-01`, { month: 'long', year: 'numeric' });
const timeSpan = (t: string, e?: string | null) => (e && e !== t ? `${formatTime(t)} – ${formatTime(e)}` : formatTime(t)); // one line: "1 pm – 4 pm"

/** Times for one month of a service (or the session service of a package) or an event. */
export async function monthData(env: Env, what: { event?: number; service?: number; minHours: number }, m: string): Promise<MonthData | null> {
  const win = monthWindow(m, todayIn(env.TIMEZONE), await bookAheadDays(env));
  if (!win) return null;
  const days = what.event != null ? await eventSlots(env, what.event, win.from, win.to) : await serviceSlots(env, what.service!, win.from, win.to, what.minHours);
  return { m, label: label(m), prev: win.prev, next: win.next, from: win.from, to: win.to,
    days: Object.fromEntries([...days].map(([d, sl]) => [d, sl.map((s) => [s.time, s.end, Math.max(0, s.left)] as [string, string, number])])) };
}

/** The month to show first: the one asked for, else the one with the chosen date, else this month (or next, if this one has nothing left). */
export async function firstMonth(env: Env, what: { event?: number; service?: number; minHours: number }, asked: string, date: string | null): Promise<MonthData | null> {
  const today = todayIn(env.TIMEZONE);
  const m = /^\d{4}-\d{2}$/.test(asked) ? asked : date ? monthOf(date) : monthOf(today);
  const md = (await monthData(env, what, m)) ?? (await monthData(env, what, monthOf(today)));
  if (!md || asked || date || hasFree(md) || !md.next) return md;
  return (await monthData(env, what, md.next)) ?? md;
}
const hasFree = (md: MonthData) => Object.values(md.days).some((t) => t.some((x) => x[2] > 0));

/**
 * The days a package's next session may be on, given those already picked: every session within `within` days of
 * the earliest one, and none after `by` (packages that expire).
 */
export function windowRange(cal: CalCfg, picked: Pick[]): { lo: string | null; hi: string | null } {
  const ds = picked.map((p) => p.date).sort();
  let lo: string | null = null, hi: string | null = cal.by;
  if (ds.length && cal.within != null) {
    lo = addDays(ds[ds.length - 1], -cal.within);
    const h = addDays(ds[0], cal.within);
    hi = hi && hi < h ? hi : h;
  }
  return { lo, hi };
}

/** Links keep every choice made so far (so the page also works without JavaScript). */
export function href(cal: CalCfg, o: { m?: string; date?: string | null; picked?: Pick[] }) {
  const p = new URLSearchParams();
  p.set('m', o.m ?? cal.month.m);
  const date = o.date === undefined ? cal.date : o.date;
  if (date) p.set('date', date);
  const picked = o.picked ?? cal.picked;
  if (cal.kind === 'package') for (const x of picked) p.append('s', `${x.date}_${x.time}`);
  else if (picked[0]) p.set('time', picked[0].time);
  return `?${p.toString()}#when`;
}

const WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** The calendar, the times of the chosen day, and (packages) the sessions picked so far. */
export function Calendar({ cal }: { cal: CalCfg }) {
  const md = cal.month;
  const [y, mo] = md.m.split('-').map(Number);
  const firstWd = (new Date(Date.UTC(y, mo - 1, 1)).getUTCDay() + 6) % 7; // Monday first
  const nDays = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const multi = cal.kind === 'package' && cal.need > 1;
  const { lo, hi } = multi ? windowRange(cal, cal.picked) : { lo: null, hi: cal.by };
  const pickedOn = (d: string) => cal.picked.filter((p) => p.date === d).length;
  const done = cal.picked.length >= cal.need;
  const cells = [];
  for (let i = 0; i < firstWd; i++) cells.push(<span class="mc-d is-out" aria-hidden="true" />);
  for (let n = 1; n <= nDays; n++) {
    const d = `${md.m}-${String(n).padStart(2, '0')}`;
    const times = md.days[d] ?? [];
    const free = times.filter((t) => t[2] > 0 && !cal.picked.some((p) => p.date === d && p.time === t[0]));
    const blocked = (lo != null && d < lo) || (hi != null && d > hi) || (cal.distinct && pickedOn(d) > 0);
    const ok = free.length > 0 && !blocked && !done;
    const cls = ['mc-d', pickedOn(d) ? 'is-picked' : ok ? 'is-yes' : 'is-no', d === cal.date ? 'is-sel' : '', ok && free.reduce((a, t) => a + t[2], 0) <= 2 ? 'is-low' : '',
      multi && cal.picked.length && ok ? 'is-win' : ''].filter(Boolean).join(' ');
    const tag = cal.need > 1 && pickedOn(d) ? <span class="mc-tag">{cal.picked.map((p, i) => (p.date === d ? i + 1 : 0)).filter(Boolean).join(',')}</span> : null;
    const aria = `${formatDate(d, { weekday: 'long', month: 'long', day: 'numeric' })}${ok ? '' : pickedOn(d) ? ', picked' : ', not available'}`;
    cells.push(ok || pickedOn(d)
      ? <a class={cls} href={href(cal, { date: d })} data-d={d} aria-label={aria}>{n}{tag}</a>
      : <span class={cls} data-d={d} aria-label={aria}>{n}</span>);
  }
  const day = cal.date ? (md.days[cal.date] ?? []) : [];
  const step = cal.kind === 'package' && cal.need > 1 ? `1 · Pick your ${cal.need === 2 && cal.word === 'session' ? 'two' : cal.need} ${cal.word}s` : '1 · Pick a date';
  return (
    <div class="mc-wrap" id="when">
      <p class="co-step">{step}</p>
      {multi && (
        <ol class="mc-sessions" data-sessions>
          {Array.from({ length: cal.need }, (_, i) => {
            const p = cal.picked[i];
            return (
              <li class={`mc-sess${p ? ' is-done' : i === cal.picked.length ? ' is-now' : ''}`}>
                <span class="mc-n">{p ? '✓' : i + 1}</span>
                <span class="mc-sess-txt">
                  {p ? <b>{formatDate(p.date, { weekday: 'short', month: 'short', day: 'numeric' })} · {formatTime(p.time)}</b> : <b>{cap(cal.word)} {i + 1}</b>}
                  <small>{p ? `${cap(cal.word)} ${i + 1}` : i === cal.picked.length ? windowText(cal, hi) : 'Next'}</small>
                </span>
                {p && <a class="mc-chg" href={href(cal, { date: p.date, picked: cal.picked.filter((x) => x !== p) })} data-remove={`${p.date}_${p.time}`}>Change</a>}
              </li>
            );
          })}
        </ol>
      )}
      <div class="mc" data-cal={cal.src} data-kind={cal.kind} data-need={cal.need} data-word={cal.word} data-within={cal.within ?? ''} data-by={cal.by ?? ''} data-distinct={cal.distinct ? '1' : ''}>
        <div class="mc-head">
          <b class="mc-month">{md.label}</b>
          <span class="mc-arrows">
            {md.prev ? <a class="mc-arrow" href={href(cal, { m: md.prev, date: null })} data-m={md.prev} aria-label="Previous month">‹</a> : <span class="mc-arrow is-off" aria-hidden="true">‹</span>}
            {md.next ? <a class="mc-arrow" href={href(cal, { m: md.next, date: null })} data-m={md.next} aria-label="Next month">›</a> : <span class="mc-arrow is-off" aria-hidden="true">›</span>}
          </span>
        </div>
        <div class="mc-grid">
          {WD.map((w) => <span class="mc-wd" aria-hidden="true">{w}</span>)}
          {cells}
        </div>
        <p class="mc-legend"><span><i class="mc-key is-yes" />Open</span><span><i class="mc-key is-no" />Closed / full</span><span><i class="mc-key is-sel" />{multi ? 'Picked' : 'Your pick'}</span></p>
      </div>
      <div class="mc-times" data-times hidden={!cal.date}>
        {cal.date && <>
          <div class="mc-times-h"><h3>{formatDate(cal.date, { weekday: 'short', month: 'short', day: 'numeric' })}</h3><span>{day.length} time{day.length === 1 ? '' : 's'}{multi && !cal.distinct ? ' · same day is fine' : ''}</span></div>
          <div class="mc-tgrid">
            {day.map(([t, e, left]) => {
              const mine = cal.picked.some((p) => p.date === cal.date && p.time === t);
              const on = !multi && cal.picked[0]?.date === cal.date && cal.picked[0]?.time === t;
              if (mine && multi) return <span class="mc-t is-mine"><b>{timeSpan(t, e)}</b><small>Your {cal.word} {cal.picked.findIndex((p) => p.date === cal.date && p.time === t) + 1}</small></span>;
              if (left <= 0) return <span class="mc-t is-full"><b>{timeSpan(t, e)}</b><small>Full</small></span>;
              if (multi && done) return <span class="mc-t is-full"><b>{timeSpan(t, e)}</b><small>{left} left</small></span>;
              if (cal.distinct && cal.picked.some((p) => p.date === cal.date)) return <span class="mc-t is-full"><b>{timeSpan(t, e)}</b><small>One {cal.word} per day</small></span>;
              const next = multi ? [...cal.picked, { date: cal.date!, time: t }] : [{ date: cal.date!, time: t }];
              return <a class={`mc-t${on ? ' is-sel' : ''}`} href={href(cal, { picked: next })} data-t={t}><b>{timeSpan(t, e)}</b><small>{left <= 3 ? 'Only ' : ''}{left} spot{left === 1 ? '' : 's'} left</small></a>;
            })}
          </div>
        </>}
      </div>
      <p class="co-note mc-note" data-cal-note>Times update by themselves. Your spot is held as soon as you pay.</p>
      <script type="application/json" data-month dangerouslySetInnerHTML={{ __html: JSON.stringify(md).replace(/</g, '\\u003c') }} />
    </div>
  );
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
function windowText(cal: CalCfg, limit: string | null) {
  if (!cal.picked.length) return cal.within != null ? `Then the rest within ${cal.within} days` : cal.by ? `Use all ${cal.need} by ${formatDate(cal.by, { month: 'short', day: 'numeric' })}` : `Pick a day`;
  return limit ? `Pick a day up to ${formatDate(limit, { weekday: 'short', month: 'short', day: 'numeric' })}` : 'Pick a day';
}

