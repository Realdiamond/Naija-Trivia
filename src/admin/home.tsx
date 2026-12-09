// Admin home ("Kiln"): greeting and quick actions, what needs attention, four key numbers, today's schedule,
// the next 7 days, class fill, messages, payments, shortcuts and (owner) website health. Plus the admin search.
// Every query here is a plain read; nothing on this page changes data.
import type { Env } from '../env';
import { addDays, formatDate, formatTime, money, todayIn } from '../lib/format';
import { listShortcuts } from '../db/shortcuts';
import { siteHealth } from '../lib/watch';
import { squareReady } from '../booking/square';
import { MailWarning, mailHealth } from './mail';
import { Box, ICONS, Pill } from './shell';

export const FORM_LABEL: Record<string, string> = { contact: 'Contact form', feedback: 'Anonymous feedback', glaze_lab: 'Glaze Lab sign-up', mentorship: 'Mentorship waiting list' };

type Row = Record<string, any>;
const first = async <T extends Row>(env: Env, sql: string, ...b: unknown[]) => (await env.DB.prepare(sql).bind(...b).first<T>()) ?? null;
const rows = async <T extends Row>(env: Env, sql: string, ...b: unknown[]) => (await env.DB.prepare(sql).bind(...b).all<T>()).results;
const PAID = "status IN ('completed','part_refunded') AND provider <> 'gift_card'"; // money that came in (a gift card spent was counted when it was sold)

/** "2 h ago", "Yesterday", "Dec 3" — for lists of recent things. */
function ago(iso: string, tz: string, now = Date.now()) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const min = Math.round((now - t) / 60000);
  if (min < 1) return 'Just now';
  if (min < 60) return `${min} min ago`;
  if (min < 60 * 12) return `${Math.round(min / 60)} h ago`;
  const day = todayIn(tz, new Date(t)), today = todayIn(tz, new Date(now));
  if (day === today) return formatTime(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(t)));
  if (day === addDays(today, -1)) return 'Yesterday';
  return formatDate(day, { month: 'short', day: 'numeric' });
}
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';
const pct = (a: number, b: number) => (b > 0 ? Math.min(100, Math.round((a / b) * 100)) : 0);

/** Minutes after midnight for "HH:MM". */
const mins = (hm: string) => { const [h, m] = hm.split(':').map(Number); return (h || 0) * 60 + (m || 0); };
const hm = (n: number) => `${String(Math.floor(n / 60) % 24).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
/** The UTC instant of local midnight on a date in a time zone (for "taken today"). */
function localMidnightUtc(ymd: string, tz: string) {
  const guess = Date.parse(`${ymd}T00:00:00Z`);
  const p = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(guess));
  const g = (t: string) => Number(p.find((x) => x.type === t)?.value);
  const off = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute')) - guess; // local minus UTC
  return new Date(guess - off).toISOString();
}

/** One thing happening at the studio on a day: a class week, an event date, or the single bookings at one time for one thing. */
type Session = {
  date: string; time: string; end: string; title: string; sub: string; href: string; guests: string; kind: 'class' | 'event' | 'booking';
  booked: number; cap?: number; count?: number; held?: number; checkIn: boolean;
};

/** Up or down chip for a number against an earlier one. */
function Chip({ now, before, money: isMoney }: { now: number; before: number; money?: boolean }) {
  if (before <= 0) return now > 0 ? <span class="kh-chip is-up">{ICONS.up}New</span> : <span class="kh-chip">—</span>;
  const d = isMoney ? now - before : Math.round(((now - before) / before) * 100);
  const cls = d > 0 ? 'is-up' : d < 0 ? 'is-down' : '';
  return <span class={`kh-chip ${cls}`}>{d > 0 ? ICONS.up : d < 0 ? ICONS.down : null}{d === 0 ? 'Same' : isMoney ? money(Math.abs(d)) : `${Math.abs(d)}%`}</span>;
}

export async function homeBody(c: any) {
  const env: Env = c.env;
  const user = c.get('admin');
  const owner = user.role === 'owner';
  const tz = env.TIMEZONE;
  const now = new Date();
  const today = todayIn(tz, now);
  const in7 = addDays(today, 6);
  const month = today.slice(0, 7);
  const prevMonth = addDays(`${month}-01`, -1).slice(0, 7);
  const dom = today.slice(8, 10);
  const sixAgo = addDays(`${month}-01`, -160).slice(0, 7) + '-01';
  const nowHm = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
  const hour = Number(nowHm.slice(0, 2));
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const dayStart = localMidnightUtc(today, tz), dayEnd = localMidnightUtc(addDays(today, 1), tz);
  const lastWkStart = localMidnightUtc(addDays(today, -7), tz), lastWkNow = new Date(now.getTime() - 7 * 86400_000).toISOString();
  const LIVE = "('held','confirmed','attended')";

  const [rev, revPrev, revMonths, week, weekBefore, perDay, seats, custNew, custPrev, unreadN, singles, cohortsNear, occs, latest, pays, takenToday, takenLastWk, goalRow, heldN, slow] = await Promise.all([
    owner ? first<{ s: number }>(env, `SELECT COALESCE(SUM(amount_cents - refunded_cents),0) s FROM payments WHERE ${PAID} AND substr(created_at,1,7) = ?`, month) : null,
    owner ? first<{ s: number }>(env, `SELECT COALESCE(SUM(amount_cents - refunded_cents),0) s FROM payments WHERE ${PAID} AND substr(created_at,1,7) = ? AND substr(created_at,9,2) <= ?`, prevMonth, dom) : null,
    !owner ? [] : rows<{ m: string; s: number }>(env, `SELECT substr(created_at,1,7) m, COALESCE(SUM(amount_cents - refunded_cents),0) s FROM payments WHERE ${PAID} AND created_at >= ? GROUP BY substr(created_at,1,7)`, sixAgo),
    first<{ n: number; s: number }>(env, "SELECT COUNT(*) n, COALESCE(SUM(seats),0) s FROM bookings WHERE date BETWEEN ? AND ? AND status IN ('confirmed','held')", today, in7),
    first<{ n: number }>(env, "SELECT COUNT(*) n FROM bookings WHERE date BETWEEN ? AND ? AND status IN ('confirmed','held','attended','no_show')", addDays(today, -7), addDays(today, -1)),
    rows<{ date: string; s: number }>(env, `SELECT date, COALESCE(SUM(seats),0) s FROM bookings WHERE date BETWEEN ? AND ? AND status IN ${LIVE} GROUP BY date`, today, in7),
    first<{ booked: number; cap: number; n: number }>(env, `SELECT COUNT(*) n, COALESCE(SUM((SELECT COALESCE(SUM(seats),0) FROM bookings b WHERE b.cohort_id = c.id AND b.status IN ${LIVE})),0) booked, COALESCE(SUM(capacity),0) cap FROM cohorts c WHERE start_date >= ? AND status <> 'cancelled'`, today),
    first<{ n: number }>(env, 'SELECT COUNT(*) n FROM customers WHERE substr(created_at,1,7) = ?', month),
    first<{ n: number }>(env, 'SELECT COUNT(*) n FROM customers WHERE substr(created_at,1,7) = ? AND substr(created_at,9,2) <= ?', prevMonth, dom),
    first<{ n: number }>(env, 'SELECT COUNT(*) n FROM messages WHERE read_at IS NULL'),
    // single bookings (not a class or an event) over the next 7 days
    rows<{ id: number; date: string; start_time: string; end_time: string; seats: number; status: string; customer: string; service_id: number | null; what: string }>(env,
      `SELECT b.id, b.date, b.start_time, b.end_time, b.seats, b.status, COALESCE(od.contact_name, cu.name) customer, b.service_id, COALESCE(s.name, 'Booking') what
       FROM bookings b JOIN customers cu ON cu.id = b.customer_id LEFT JOIN services s ON s.id = b.service_id LEFT JOIN orders od ON od.id = b.order_id
       WHERE b.date BETWEEN ? AND ? AND b.status IN ${LIVE} AND b.cohort_id IS NULL AND b.event_occurrence_id IS NULL ORDER BY b.date, b.start_time, b.id LIMIT 300`, today, in7),
    rows<{ id: number; name: string; start_date: string; start_time: string; weeks: number; capacity: number; booked: number; dur: number }>(env,
      `SELECT c.id, s.name, c.start_date, c.start_time, c.weeks, c.capacity, s.duration_minutes dur,
       COALESCE((SELECT SUM(seats) FROM bookings b WHERE b.cohort_id = c.id AND b.status IN ${LIVE}),0) booked
       FROM cohorts c JOIN services s ON s.id = c.service_id WHERE c.status <> 'cancelled' AND c.start_date BETWEEN ? AND ? ORDER BY c.start_date, c.start_time`, addDays(today, -7 * 52), in7),
    rows<{ id: number; name: string; date: string; start_time: string; capacity: number; booked: number; dur: number }>(env,
      `SELECT o.id, e.name, o.date, o.start_time, o.capacity, e.duration_minutes dur,
       COALESCE((SELECT SUM(seats) FROM bookings b WHERE b.event_occurrence_id = o.id AND b.status IN ${LIVE}),0) booked
       FROM event_occurrences o JOIN events e ON e.id = o.event_id WHERE o.date BETWEEN ? AND ? AND o.status <> 'cancelled' ORDER BY o.date, o.start_time`, today, in7),
    rows<{ id: number; form: string; name: string | null; body: string; created_at: string; read_at: string | null }>(env, 'SELECT id, form, name, body, created_at, read_at FROM messages ORDER BY created_at DESC LIMIT 5'),
    !owner ? [] : rows<{ id: number; amount_cents: number; refunded_cents: number; provider: string; status: string; created_at: string; customer: string | null }>(env,
      `SELECT p.id, p.amount_cents, p.refunded_cents, p.provider, p.status, p.created_at, cu.name customer
       FROM payments p JOIN orders o ON o.id = p.order_id LEFT JOIN customers cu ON cu.id = o.customer_id ORDER BY p.id DESC LIMIT 5`),
    owner ? first<{ s: number }>(env, `SELECT COALESCE(SUM(amount_cents - refunded_cents),0) s FROM payments WHERE ${PAID} AND created_at >= ? AND created_at < ?`, dayStart, dayEnd) : null,
    owner ? first<{ s: number }>(env, `SELECT COALESCE(SUM(amount_cents - refunded_cents),0) s FROM payments WHERE ${PAID} AND created_at >= ? AND created_at < ?`, lastWkStart, lastWkNow) : null,
    owner ? first<{ value: string }>(env, "SELECT value FROM settings WHERE key = 'dashboard'") : null,
    first<{ n: number }>(env, "SELECT COUNT(*) n FROM bookings WHERE status = 'held' AND date >= ?", today),
    // classes starting in the next 3 weeks that are under half full
    rows<{ id: number; name: string; start_date: string; capacity: number; booked: number }>(env,
      `SELECT c.id, s.name, c.start_date, c.capacity, COALESCE((SELECT SUM(seats) FROM bookings b WHERE b.cohort_id = c.id AND b.status IN ${LIVE}),0) booked
       FROM cohorts c JOIN services s ON s.id = c.service_id WHERE c.status = 'open' AND c.start_date BETWEEN ? AND ? ORDER BY c.start_date LIMIT 20`, addDays(today, 1), addDays(today, 21)),
  ]);
  const shortcuts = await listShortcuts(env);
  const calBroken = await env.DB.prepare("SELECT google_email FROM calendar_connections WHERE status = 'broken'").all<{ google_email: string }>().then((r) => r.results).catch(() => []);
  const mail = await mailHealth(env);
  const health = owner ? await siteHealth(env) : null;
  const failed24 = owner ? (await first<{ n: number }>(env, "SELECT COUNT(*) n FROM login_attempts WHERE ok = 0 AND (result IS NULL OR result <> 'code_needed') AND created_at > ?", new Date(Date.now() - 86400_000).toISOString()))?.n ?? 0 : 0;
  const unread = unreadN?.n ?? 0;
  let goalCents = 0;
  try { const g = Number(JSON.parse(goalRow?.value ?? '{}').monthly_goal); if (Number.isFinite(g) && g > 0) goalCents = Math.round(g * 100); } catch { /* no goal */ }

  // ---- everything happening at the studio, today and the next 6 days
  const sessions: Session[] = [];
  const weekOf = (start: string, d: string) => Math.round((Date.parse(`${d}T12:00:00Z`) - Date.parse(`${start}T12:00:00Z`)) / 86400000);
  for (let i = 0; i < 7; i++) {
    const d = addDays(today, i);
    for (const co of cohortsNear) {
      const days = weekOf(co.start_date, d);
      if (days < 0 || days % 7 !== 0 || days / 7 >= co.weeks) continue;
      sessions.push({ date: d, time: co.start_time, end: hm(mins(co.start_time) + (co.dur || 120)), title: co.name, sub: co.weeks > 1 ? `Week ${days / 7 + 1} of ${co.weeks}` : 'Class',
        href: `/admin/cohorts/${co.id}`, guests: `/admin/guests?class=${co.id}&date=${d}`, kind: 'class', booked: co.booked, cap: co.capacity, checkIn: co.weeks === 1 });
    }
  }
  for (const o of occs) sessions.push({ date: o.date, time: o.start_time, end: hm(mins(o.start_time) + (o.dur || 150)), title: o.name, sub: 'Event', href: `/admin/occurrences/${o.id}`, guests: `/admin/guests?event=${o.id}`, kind: 'event', booked: o.booked, cap: o.capacity, checkIn: true });
  // single bookings at the same time for the same thing become one card
  const groups = new Map<string, typeof singles>();
  for (const b of singles) { const k = `${b.date}|${b.start_time}|${b.service_id ?? 'x'}|${b.what}`; groups.set(k, [...(groups.get(k) ?? []), b]); }
  for (const list of groups.values()) {
    const b = list[0]!;
    const people = list.reduce((a, x) => a + x.seats, 0);
    const one = list.length === 1;
    sessions.push({ date: b.date, time: b.start_time, end: list.reduce((a, x) => (x.end_time > a ? x.end_time : a), b.end_time), title: b.what,
      sub: one ? `${b.customer}${b.seats > 1 ? ` · ${b.seats} people` : ''}` : `${list.length} bookings · ${people} people`,
      href: one ? `/admin/bookings/${b.id}` : `/admin/guests?date=${b.date}&time=${b.start_time}${b.service_id ? `&service=${b.service_id}` : ''}`,
      guests: `/admin/guests?date=${b.date}&time=${b.start_time}${b.service_id ? `&service=${b.service_id}` : ''}`,
      kind: 'booking', booked: people, count: list.length, held: list.filter((x) => x.status === 'held').length, checkIn: true });
  }
  sessions.sort((a, z) => (a.date + a.time).localeCompare(z.date + z.time));
  const todays = sessions.filter((x) => x.date === today);
  const next = todays.find((x) => x.end > nowHm) ?? sessions.find((x) => x.date > today) ?? null;
  const happening = !!next && next.date === today && next.time <= nowHm;
  const guestsToday = todays.reduce((a, x) => a + x.booked, 0);
  let nextNames: string[] = [];
  if (next) {
    const where = next.kind === 'class' ? ['b.cohort_id = ?', Number(next.href.split('/').pop())] : next.kind === 'event' ? ['b.event_occurrence_id = ?', Number(next.href.split('/').pop())] : null;
    nextNames = where
      ? (await rows<{ name: string }>(env, `SELECT COALESCE(od.contact_name, cu.name) name FROM bookings b JOIN customers cu ON cu.id = b.customer_id LEFT JOIN orders od ON od.id = b.order_id WHERE ${where[0]} AND b.status IN ${LIVE} ORDER BY b.id LIMIT 4`, where[1])).map((x) => x.name)
      : singles.filter((b) => b.date === next.date && b.start_time === next.time && b.what === next.title).slice(0, 4).map((b) => b.customer);
  }
  const startsIn = (() => {
    if (!next) return '';
    if (happening) return `Happening now · until ${formatTime(next.end)}`;
    if (next.date !== today) return `${next.date === addDays(today, 1) ? 'Tomorrow' : formatDate(next.date, { weekday: 'long' })} · ${formatTime(next.time)}`;
    const m = mins(next.time) - mins(nowHm);
    return m < 60 ? `Starts in ${m} min` : m < 180 ? `Starts in ${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ''}`.trim() : `Today at ${formatTime(next.time)}`;
  })();

  // the next 7 days
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i)).map((d) => ({ d, s: perDay.find((x) => x.date === d)?.s ?? 0 }));
  const peak = Math.max(1, ...days.map((x) => x.s));
  const upcoming = cohortsNear.filter((c2) => c2.start_date >= today).slice(0, 5);
  const moreUpcoming = await rows<{ id: number; name: string; start_date: string; start_time: string; capacity: number; booked: number }>(env,
    `SELECT c.id, s.name, c.start_date, c.start_time, c.capacity,
     COALESCE((SELECT SUM(seats) FROM bookings b WHERE b.cohort_id = c.id AND b.status IN ${LIVE}),0) booked
     FROM cohorts c JOIN services s ON s.id = c.service_id WHERE c.status <> 'cancelled' AND c.start_date > ? ORDER BY c.start_date, c.start_time LIMIT 5`, in7);
  const classes = [...upcoming, ...moreUpcoming].slice(0, 5);

  // money: this month, the goal, and the last 6 months as small bars (when there is no goal)
  const months = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(Date.parse(`${month}-15T12:00:00Z`)); d.setUTCMonth(d.getUTCMonth() - (5 - i));
    const m = d.toISOString().slice(0, 7);
    return { m, s: revMonths.find((x) => x.m === m)?.s ?? 0, label: formatDate(`${m}-15`, { month: 'short' }) };
  });
  const revPeak = Math.max(1, ...months.map((x) => x.s));
  const revNow = rev?.s ?? 0;
  const goalPct = goalCents ? Math.min(100, Math.round((revNow / goalCents) * 100)) : 0;
  const lastDay = Number(addDays(`${addDays(`${month}-28`, 4).slice(0, 7)}-01`, -1).slice(8, 10));
  const daysLeft = lastDay - Number(dom) + 1;
  const toGo = Math.max(0, goalCents - revNow);
  const R = 52, C = 2 * Math.PI * R;
  const fill = pct(seats?.booked ?? 0, seats?.cap ?? 0);
  const longDate = formatDate(today, { weekday: 'long', month: 'long', day: 'numeric' });
  const monthName = formatDate(today, { month: 'long' });
  const prevMonthName = formatDate(`${prevMonth}-15`, { month: 'short' });
  const lastWeekday = formatDate(addDays(today, -7), { weekday: 'long' });
  const site = env.PUBLIC_URL || new URL(c.req.url).origin;
  const slowClasses = slow.filter((x) => x.capacity > 0 && x.booked / x.capacity < 0.5).slice(0, 2);
  const anyAttention = !mail.ready || mail.failed || mail.retrying || !user.totp || (health && (health.errors1 >= 5 || health.cronLate)) || calBroken.length || !squareReady(env) || unread || (heldN?.n ?? 0) || slowClasses.length;
  const kindLabel = (k: Session['kind']) => (k === 'class' ? 'class' : k === 'event' ? 'event' : 'booking');

  return (
    <div class="kh">
      <section class="kh-hello">
        <div>
          <p class="kh-date">{longDate}</p>
          <h1 class="kh-h1">{greet}, <em>{user.name.split(' ')[0]}.</em></h1>
          <p class="kh-lede">{todays.length ? `${todays.length} session${todays.length === 1 ? '' : 's'} today · ${guestsToday} ${guestsToday === 1 ? 'guest' : 'guests'} coming in` : 'Nothing on the schedule today'}{owner && ` · ${money(takenToday?.s ?? 0)} taken so far`}</p>
        </div>
        <div class="kh-quick">
          <button type="button" class="wpa-btn-secondary" data-copy={`${site}/classes`} title="Copies the link to the Classes page, where people book">{ICONS.link}<span data-copy-label aria-live="polite">Copy booking link</span></button>
          <a class="wpa-btn-primary" href="/admin/bookings/new">{ICONS.plus}New booking</a>
        </div>
      </section>

      <section class={owner ? 'kh-top' : 'kh-top is-solo'}>
        {next ? (
          <article class={`kh-next is-${next.kind}`}>
            <p class="kh-next-tag"><span class="kh-dot" aria-hidden="true" />{happening ? 'NOW' : 'UP NEXT'} · {startsIn}</p>
            <h2 class="kh-next-h">{next.title}</h2>
            <p class="kh-next-when"><span>{ICONS.clock}{formatTime(next.time)} – {formatTime(next.end)}</span><span>{next.kind === 'class' ? ICONS.classes : next.kind === 'event' ? ICONS.events : ICONS.bookings}{next.sub}</span></p>
            <div class="kh-next-seats">
              <div><strong>{next.cap ? `${next.booked} / ${next.cap}` : next.booked}</strong><small>{next.cap ? 'seats booked' : next.booked === 1 ? 'person coming' : 'people coming'}</small></div>
              {next.cap ? <span class="kh-next-meter" role="img" aria-label={`${next.booked} of ${next.cap} seats booked`}><i style={`width:${pct(next.booked, next.cap)}%`} /></span> : <span class="kh-next-meter is-none" />}
              {nextNames.length > 0 && <span class="kh-stack" aria-hidden="true">{nextNames.slice(0, 3).map((n) => <span>{initials(n)}</span>)}{next.booked > 3 && <span>+{next.booked - 3}</span>}</span>}
            </div>
            <div class="kh-next-acts">
              <a class="kh-btn-white" href={next.kind === 'booking' && next.count === 1 ? next.href : next.guests}>{ICONS.check}{next.checkIn ? 'Check guests in' : 'Guest list'}</a>
              <a class="kh-btn-ghost" href={next.href}>Open {kindLabel(next.kind)}{ICONS.arrow}</a>
            </div>
          </article>
        ) : (
          <article class="kh-next is-quiet">
            <p class="kh-next-tag"><span class="kh-dot" aria-hidden="true" />UP NEXT</p>
            <h2 class="kh-next-h">Nothing booked for the next 7 days</h2>
            <p class="kh-next-when"><span>A good time to share a class or add a start date.</span></p>
            <div class="kh-next-acts">
              <a class="kh-btn-white" href="/admin/cohorts/new">{ICONS.plus}Add class date</a>
              <a class="kh-btn-ghost" href="/admin/shortcuts">Booking shortcuts{ICONS.arrow}</a>
            </div>
          </article>
        )}

        {owner && <article class="kh-goal">
          <p class="kh-goal-h"><span>{monthName} takings</span>{owner && <a href="/admin/settings?tab=dashboard">{goalCents ? 'Change goal' : 'Set a goal'}</a>}</p>
          <div class="kh-goal-main">
            {goalCents ? (
              <svg class="kh-ring" viewBox="0 0 124 124" role="img" aria-label={`${goalPct}% of the monthly goal`}>
                <circle cx="62" cy="62" r={R} fill="none" stroke="currentColor" stroke-opacity=".14" stroke-width="12" />
                <circle class="kh-ring-bar" cx="62" cy="62" r={R} fill="none" stroke="url(#kh-g)" stroke-width="12" stroke-linecap="round" stroke-dasharray={`${(C * goalPct / 100).toFixed(1)} ${C.toFixed(1)}`} transform="rotate(-90 62 62)" />
                <defs><linearGradient id="kh-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFB08C" /><stop offset="1" stop-color="#E4501E" /></linearGradient></defs>
                <text x="62" y="69" text-anchor="middle">{goalPct}%</text>
              </svg>
            ) : (
              <span class="kh-bars" aria-hidden="true">{months.map((m, i) => <span class={i === 5 ? 'is-now' : ''} style={`--h:${Math.max(4, pct(m.s, revPeak))}%`}><i /><b>{m.label}</b></span>)}</span>
            )}
            <div class="kh-goal-num">
              <a class="kh-num" href="/admin/payments" data-count={revNow} data-money="1">{money(revNow)}</a>
              <small>{goalCents ? `of your ${money(goalCents)} goal` : 'taken this month'}</small>
              <span class="kh-goal-chip"><Chip now={revNow} before={revPrev?.s ?? 0} /> <em>vs {prevMonthName} so far</em></span>
            </div>
          </div>
          <div class="kh-goal-foot">
            {goalCents ? (
              <><div>To go<b>{money(toGo)}</b></div><div>Days left<b>{daysLeft}</b></div><div>Per day<b>{money(Math.ceil(toGo / Math.max(1, daysLeft) / 100) * 100)}</b></div></>
            ) : (
              <><div>Today<b>{money(takenToday?.s ?? 0)}</b></div><div>{months[4]!.label}<b>{money(months[4]!.s)}</b></div><div>6 months<b>{money(months.reduce((a, x) => a + x.s, 0))}</b></div></>
            )}
          </div>
        </article>}
      </section>

      <section class="kh-kpis" aria-label="Key numbers">
        <a class="kh-kpi" href="/admin/bookings">
          <span class="kh-kpi-ico is-orange">{ICONS.bookings}</span>
          <span class="kh-kpi-label">Bookings · next 7 days</span>
          <strong class="kh-num" data-count={week?.n ?? 0}>{week?.n ?? 0}</strong>
          <span class="kh-kpi-foot"><Chip now={week?.n ?? 0} before={weekBefore?.n ?? 0} /><small>vs the last 7 days</small></span>
        </a>
        {owner ? (
          <a class="kh-kpi" href="/admin/payments">
            <span class="kh-kpi-ico is-green">{ICONS.money}</span>
            <span class="kh-kpi-label">Taken today</span>
            <strong class="kh-num">{money(takenToday?.s ?? 0)}</strong>
            <span class="kh-kpi-foot"><Chip now={takenToday?.s ?? 0} before={takenLastWk?.s ?? 0} money /><small>vs last {lastWeekday}</small></span>
          </a>
        ) : (
          <a class="kh-kpi" href="/admin/messages">
            <span class="kh-kpi-ico is-green">{ICONS.messages}</span>
            <span class="kh-kpi-label">Unread messages</span>
            <strong class="kh-num">{unread}</strong>
            <span class="kh-kpi-foot"><small>{unread ? 'waiting for a reply' : 'all read'}</small></span>
          </a>
        )}
        <a class="kh-kpi" href="/admin/customers">
          <span class="kh-kpi-ico is-purple">{ICONS.customers}</span>
          <span class="kh-kpi-label">New customers</span>
          <strong class="kh-num" data-count={custNew?.n ?? 0}>{custNew?.n ?? 0}</strong>
          <span class="kh-kpi-foot"><Chip now={custNew?.n ?? 0} before={custPrev?.n ?? 0} /><small>this month</small></span>
        </a>
        <a class="kh-kpi" href="/admin/cohorts">
          <span class="kh-kpi-ico is-amber">{ICONS.classes}</span>
          <span class="kh-kpi-label">Class seats filled</span>
          <strong class="kh-num"><span data-count={fill}>{fill}</span>%</strong>
          <span class="kh-meter" role="img" aria-label={`${seats?.booked ?? 0} of ${seats?.cap ?? 0} seats booked`}><i style={`width:${fill}%`} /></span>
          <span class="kh-kpi-sub">{seats?.booked ?? 0} of {seats?.cap ?? 0} seats · {seats?.n ?? 0} start date{(seats?.n ?? 0) === 1 ? '' : 's'}</span>
        </a>
      </section>

      <section class="kh-today" aria-labelledby="kh-today-h">
        <div class="kh-sec-h"><h2 id="kh-today-h">Today’s sessions</h2><a href="/admin/calendar">Open calendar{ICONS.arrow}</a></div>
        {todays.length === 0 ? (
          <div class="kh-empty kh-empty-row"><span class="kh-empty-ico">{ICONS.spark}</span><p><strong>A quiet studio day.</strong> Nothing is booked for today.</p><a class="wpa-btn-secondary" href="/admin/bookings/new">Add a booking</a></div>
        ) : (
          <ul class="kh-cards">
            {todays.map((x) => {
              const isNext = next === x;
              const past = x.end <= nowHm;
              const full = !!x.cap && x.booked >= x.cap;
              const left = x.cap ? x.cap - x.booked : 0;
              return (
                <li class={`kh-sc is-${x.kind}${isNext ? ' is-next' : ''}${past ? ' is-past' : ''}${full ? ' is-full' : ''}`}>
                  <a href={x.href}>
                    {isNext && <span class="kh-sc-tag">{happening ? 'NOW' : 'UP NEXT'}</span>}
                    <span class="kh-sc-time">{formatTime(x.time)}</span>
                    <strong class="kh-sc-title"><span class="kh-k" aria-hidden="true" />{x.title}</strong>
                    <small class="kh-sc-sub">{x.sub}</small>
                    {x.cap ? <span class="kh-sc-bar"><i style={`width:${pct(x.booked, x.cap)}%`} /></span> : null}
                    <span class="kh-sc-foot">
                      <span>{x.cap ? `${x.booked}/${x.cap} booked` : `${x.booked} ${x.booked === 1 ? 'person' : 'people'}`}</span>
                      {x.held ? <Pill tone="amber">Waiting for payment</Pill>
                        : x.cap ? <span class={`kh-pill ${full ? 'is-full' : left <= 2 ? 'is-low' : 'is-ok'}`}>{full ? 'Full' : `${left} spot${left === 1 ? '' : 's'} left`}</span>
                        : <span class="kh-pill is-priv">{(x.count ?? 1) > 1 ? `${x.count} bookings` : 'Booking'}</span>}
                    </span>
                  </a>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <div class="kh-grid">
        <div class="kh-col">
          <section class="wpa-box kh-attn" aria-labelledby="kh-attn-h">
            <h2 class="wpa-box-h" id="kh-attn-h">{anyAttention ? 'Needs your attention' : 'All clear'}</h2>
            <div class="wpa-box-in">
              {!anyAttention && <p class="kh-clear">{ICONS.check}Nothing needs you right now.</p>}
              <div class="kh-attn-list">
                <MailWarning h={mail} owner={owner} />
                {!user.totp && <div class="wpa-notice is-warning"><p><strong>Protect your account:</strong> switch on 2-step login, so a stolen password alone can't open the admin. It takes two minutes with a free app on your phone. <a href="/admin/account">Set it up</a></p></div>}
                {health && (health.errors1 >= 5 || health.cronLate) && (
                  <div class="wpa-notice is-error"><p><strong>The website needs attention.</strong>{' '}
                    {health.errors1 >= 5 && `${health.errors1} errors in the last hour or two. `}
                    {health.cronLate && (health.cronLastRun ? `The scheduled job (reminders, emails, releasing unpaid seats) last ran ${new Date(health.cronLastRun).toLocaleString('en-CA', { timeZone: tz, dateStyle: 'medium', timeStyle: 'short' })}. It should run every 5 minutes. ` : 'The scheduled job (reminders, emails, releasing unpaid seats) has not run yet. ')}
                    Please tell your web developer.</p></div>
                )}
                {calBroken.length > 0 && <div class="wpa-notice is-error"><p><strong>Google Calendar needs reconnecting</strong> ({calBroken.map((x) => x.google_email).join(', ')}). Bookings are safe here, but they are not reaching that calendar.{owner ? <> <a href="/admin/google-calendar">Open Google Calendar settings</a></> : ' Please tell the owner.'}</p></div>}
                {!squareReady(env) && <div class="wpa-notice is-info"><p><strong>Card payments are not switched on yet.</strong> Customers can’t pay online until the Square keys are added.{owner && <> <a href="/admin/connections">Open Connections</a></>}</p></div>}
                {unread > 0 && <div class="wpa-notice is-info"><p><strong>{unread} new message{unread === 1 ? '' : 's'}</strong> from the website’s forms. <a href="/admin/messages">Read {unread === 1 ? 'it' : 'them'}</a></p></div>}
                {(heldN?.n ?? 0) > 0 && <div class="wpa-notice is-warning"><p><strong>{heldN!.n} booking{heldN!.n === 1 ? ' is' : 's are'} waiting for payment.</strong> The seats are held for a short time, then released. <a href="/admin/bookings">See bookings</a></p></div>}
                {slowClasses.map((x) => <div class="wpa-notice is-warning"><p><strong>{x.name} ({formatDate(x.start_date, { month: 'short', day: 'numeric' })}) is only {pct(x.booked, x.capacity)}% full.</strong> {x.booked} of {x.capacity} seats, starts in {weekOf(today, x.start_date)} day{weekOf(today, x.start_date) === 1 ? '' : 's'}. <a href={`/admin/cohorts/${x.id}`}>Open it</a></p></div>)}
              </div>
            </div>
          </section>

          <Box title="Seats booked · next 7 days" class="kh-week">
            <div class="kh-days">
              {days.map((x, i) => (
                <a class={`kh-day${i === 0 ? ' is-today' : ''}`} href={`/admin/calendar?month=${x.d.slice(0, 7)}`} aria-label={`${formatDate(x.d, { weekday: 'long', month: 'long', day: 'numeric' })}: ${x.s} ${x.s === 1 ? 'person' : 'people'} booked`}>
                  <span class="kh-day-n">{x.s || ''}</span>
                  <span class="kh-day-bar"><i style={`--h:${x.s ? Math.max(8, pct(x.s, peak)) : 0}%`} /></span>
                  <span class="kh-day-w">{i === 0 ? 'Today' : formatDate(x.d, { weekday: 'short' })}</span>
                  <span class="kh-day-d">{formatDate(x.d, { day: 'numeric' })}</span>
                </a>
              ))}
            </div>
          </Box>

          <Box title="Upcoming class start dates" class="kh-classes">
            {classes.length === 0 ? <p class="wpa-muted">No start dates yet. <a href="/admin/cohorts/new">Add one</a>.</p> : (
              <ul class="kh-rows">
                {classes.map((u) => {
                  const f = pct(u.booked, u.capacity);
                  return (
                    <li><a href={`/admin/cohorts/${u.id}`}>
                      <span class="kh-row-main"><strong>{u.name}</strong><small>{formatDate(u.start_date, { weekday: 'short', month: 'short', day: 'numeric' })} · {formatTime(u.start_time)}</small></span>
                      <span class={`kh-fill${f >= 100 ? ' is-full' : f >= 75 ? ' is-hot' : ''}`}><span class="kh-meter"><i style={`width:${f}%`} /></span><small>{u.booked >= u.capacity ? 'Full' : `${u.booked}/${u.capacity}`}</small></span>
                    </a></li>
                  );
                })}
              </ul>
            )}
            <p class="wpa-box-foot"><a href="/admin/cohorts">All start dates</a> · <a href="/admin/cohorts/new">Add start date</a></p>
          </Box>
        </div>

        <div class="kh-col">
          {owner && <Box title="Latest payments" class="kh-pays">
            {pays.length === 0 ? <p class="wpa-muted">No payments yet. They’ll show here as customers pay.</p> : (
              <ul class="kh-rows">
                {pays.map((p) => (
                  <li><a href="/admin/payments">
                    <span class="wpa-avatar is-soft" aria-hidden="true">{initials(p.customer ?? 'Customer')}</span>
                    <span class="kh-row-main"><strong>{p.customer ?? 'Customer'}</strong><small>{p.provider === 'square' ? 'Card' : p.provider === 'gift_card' ? 'Gift card' : p.provider === 'cash' ? 'Cash' : 'Other'} · {ago(p.created_at, tz)}</small></span>
                    <span class="kh-amt"><strong>{money(p.amount_cents)}</strong>{p.status === 'completed' ? <small>Paid</small> : <Pill tone={p.status === 'failed' ? 'red' : p.status === 'pending' ? 'amber' : 'grey'}>{p.status.replace('_', ' ')}</Pill>}</span>
                  </a></li>
                ))}
              </ul>
            )}
            <p class="wpa-box-foot"><a href="/admin/payments">All payments</a> · <a href="/admin/gift-cards">Gift cards</a></p>
          </Box>}

          <Box title="Messages" class="kh-msgs">
            {latest.length === 0 ? <p class="wpa-muted">No messages yet.</p> : (
              <ul class="kh-rows">
                {latest.map((m) => (
                  <li class={m.read_at ? '' : 'is-unread'}><a href={`/admin/messages/${m.id}`}>
                    <span class="wpa-avatar is-teal" aria-hidden="true">{initials(m.name ?? FORM_LABEL[m.form] ?? '?')}</span>
                    <span class="kh-row-main"><strong>{m.name ?? FORM_LABEL[m.form]}{!m.read_at && <span class="kh-new">New</span>}</strong><small>{FORM_LABEL[m.form]} · {m.body.slice(0, 70)}</small></span>
                    <span class="kh-when">{ago(m.created_at, tz)}</span>
                  </a></li>
                ))}
              </ul>
            )}
            <p class="wpa-box-foot"><a href="/admin/messages">All messages</a></p>
          </Box>

          <Box title="Booking shortcuts & ads" class="kh-short">
            {shortcuts.length === 0 ? <p class="wpa-muted">No shortcuts yet. <a href="/admin/shortcuts/new">Make one</a> for an ad or a poster.</p> : (
              <ul class="kh-rows">
                {shortcuts.slice(0, 5).map((s) => (
                  <li><a href={`/admin/shortcuts/${s.id}`}>
                    <span class="kh-row-main"><strong>{s.heading}</strong><small>{s.ad_visits} visit{s.ad_visits === 1 ? '' : 's'} · {s.book_clicks} tap{s.book_clicks === 1 ? '' : 's'} on Book</small></span>
                    <span class="kh-when">{s.ad_visits ? `${pct(s.book_clicks, s.ad_visits)}%` : ''}</span>
                  </a></li>
                ))}
              </ul>
            )}
            <p class="wpa-box-foot"><a href="/admin/shortcuts">Manage shortcuts</a></p>
          </Box>

          {health && (
            <Box title="Website health & security" class="sec-health kh-health">
              <ul>
                <li>Errors in the last 24 hours: <strong>{health.errors24}</strong>{health.lastError && <> (latest on {health.lastError.path})</>}</li>
                <li>Pages slower than 4 seconds: <strong>{health.slow24}</strong></li>
                <li>Scheduled job: {health.cronLastRun ? <>last ran {new Date(health.cronLastRun).toLocaleString('en-CA', { timeZone: tz, timeStyle: 'short', dateStyle: 'medium' })}{health.cronLate ? <strong> — late</strong> : ' ✓'}</> : <strong>not run yet</strong>}</li>
                <li>Failed sign-ins in the last 24 hours: <strong>{failed24}</strong></li>
              </ul>
              <p class="wpa-box-foot"><a href="/admin/activity">Activity log</a> · <a href="/admin/activity?tab=signins&failed=1">Failed sign-ins</a> · <a href="/admin/users">Who has 2-step login</a></p>
            </Box>
          )}
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ search (the box in the top bar)
const like = (q: string) => `%${q.replace(/[%_\\]/g, '')}%`;

export async function searchBody(c: any) {
  const env: Env = c.env;
  const q = String(c.req.query('q') ?? '').trim().slice(0, 100);
  const form = (
    <form class="kh-search" method="get" action="/admin/search" role="search">
      <span class="wpa-find-ico">{ICONS.search}</span>
      <input type="search" name="q" value={q} placeholder="Name, email, phone, gift card code…" aria-label="Search" autofocus maxlength={100} />
      <button class="wpa-btn-primary">Search</button>
    </form>
  );
  if (q.replace(/[%_\\\s]/g, '').length < 2) return <>{form}<p class="wpa-muted">Type at least two letters: a customer’s name, email or phone, or a gift card code.</p></>;
  const L = like(q);
  const [cust, bks, cards] = await Promise.all([
    rows<{ id: number; name: string; email: string; phone: string | null }>(env, 'SELECT id, name, email, phone FROM customers WHERE name LIKE ? OR email LIKE ? OR phone LIKE ? ORDER BY name LIMIT 8', L, L, L),
    rows<{ id: number; date: string; start_time: string; status: string; customer: string; what: string }>(env,
      `SELECT b.id, b.date, b.start_time, b.status, cu.name customer, COALESCE(s.name, e.name, 'Booking') what
       FROM bookings b JOIN customers cu ON cu.id = b.customer_id LEFT JOIN services s ON s.id = b.service_id
       LEFT JOIN event_occurrences o ON o.id = b.event_occurrence_id LEFT JOIN events e ON e.id = o.event_id
       WHERE cu.name LIKE ? OR cu.email LIKE ? OR b.public_id = ? ORDER BY b.date DESC, b.start_time LIMIT 8`, L, L, q),
    rows<{ id: number; code: string; balance_cents: number; status: string; recipient_name: string | null }>(env,
      'SELECT id, code, balance_cents, status, recipient_name FROM gift_cards WHERE code LIKE ? OR recipient_name LIKE ? OR recipient_email LIKE ? ORDER BY id DESC LIMIT 8', L, L, L),
  ]);
  const none = !cust.length && !bks.length && !cards.length;
  return (
    <>
      {form}
      {none && <div class="kh-empty"><span class="kh-empty-ico">{ICONS.search}</span><p><strong>Nothing found for “{q}”.</strong><br />Try part of a name, or the email address.</p></div>}
      <div class="kh-results">
        {cust.length > 0 && <Box title={`Customers (${cust.length})`}><ul class="kh-rows">{cust.map((x) => <li><a href={`/admin/customers/${x.id}`}><span class="wpa-avatar is-soft" aria-hidden="true">{initials(x.name)}</span><span class="kh-row-main"><strong>{x.name}</strong><small>{x.email}{x.phone ? ` · ${x.phone}` : ''}</small></span></a></li>)}</ul></Box>}
        {bks.length > 0 && <Box title={`Bookings (${bks.length})`}><ul class="kh-rows">{bks.map((x) => <li><a href={`/admin/bookings/${x.id}`}><span class="kh-row-main"><strong>{x.customer}</strong><small>{x.what} · {formatDate(x.date, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}, {formatTime(x.start_time)}</small></span><Pill tone={x.status === 'confirmed' || x.status === 'attended' ? 'green' : x.status === 'cancelled' ? 'grey' : 'amber'}>{x.status.replace('_', ' ')}</Pill></a></li>)}</ul></Box>}
        {cards.length > 0 && <Box title={`Gift cards (${cards.length})`}><ul class="kh-rows">{cards.map((x) => <li><a href={`/admin/gift-cards/${x.id}`}><span class="kh-row-main"><strong><code>{x.code}</code></strong><small>{x.recipient_name ?? 'Gift card'} · {money(x.balance_cents)} left</small></span><Pill tone={x.status === 'active' ? 'green' : 'grey'}>{x.status}</Pill></a></li>)}</ul></Box>}
      </div>
    </>
  );
}
