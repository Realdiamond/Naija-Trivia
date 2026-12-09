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

/** Change against last month: "▲ 12%" (or nothing when there's nothing to compare with). */
function Delta({ now, before, label }: { now: number; before: number; label: string }) {
  if (before <= 0) return now > 0 ? <span class="kh-delta is-up">{ICONS.up}New this month</span> : <span class="kh-delta">{label}</span>;
  const d = Math.round(((now - before) / before) * 100);
  const cls = d > 0 ? 'is-up' : d < 0 ? 'is-down' : '';
  return <span class={`kh-delta ${cls}`}>{d > 0 ? ICONS.up : d < 0 ? ICONS.down : null}{d === 0 ? 'Same as' : `${Math.abs(d)}% ${d > 0 ? 'above' : 'below'}`} {label}</span>;
}

type TodayItem = { time: string; end?: string; title: string; sub: string; href: string; kind: 'class' | 'event' | 'booking'; booked?: number; cap?: number; held?: boolean };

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
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(now));
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  const [rev, revPrev, revMonths, week, perDay, seats, custNew, custPrev, unreadN, todays, cohortsNear, occToday, latest, pays] = await Promise.all([
    first<{ s: number }>(env, `SELECT COALESCE(SUM(amount_cents - refunded_cents),0) s FROM payments WHERE ${PAID} AND substr(created_at,1,7) = ?`, month),
    first<{ s: number }>(env, `SELECT COALESCE(SUM(amount_cents - refunded_cents),0) s FROM payments WHERE ${PAID} AND substr(created_at,1,7) = ? AND substr(created_at,9,2) <= ?`, prevMonth, dom),
    rows<{ m: string; s: number }>(env, `SELECT substr(created_at,1,7) m, COALESCE(SUM(amount_cents - refunded_cents),0) s FROM payments WHERE ${PAID} AND created_at >= ? GROUP BY substr(created_at,1,7)`, sixAgo),
    first<{ n: number; s: number }>(env, "SELECT COUNT(*) n, COALESCE(SUM(seats),0) s FROM bookings WHERE date BETWEEN ? AND ? AND status IN ('confirmed','held')", today, in7),
    rows<{ date: string; s: number }>(env, "SELECT date, COALESCE(SUM(seats),0) s FROM bookings WHERE date BETWEEN ? AND ? AND status IN ('confirmed','held','attended') GROUP BY date", today, in7),
    first<{ booked: number; cap: number; n: number }>(env, `SELECT COUNT(*) n, COALESCE(SUM((SELECT COALESCE(SUM(seats),0) FROM bookings b WHERE b.cohort_id = c.id AND b.status IN ('held','confirmed','attended'))),0) booked, COALESCE(SUM(capacity),0) cap FROM cohorts c WHERE start_date >= ? AND status <> 'cancelled'`, today),
    first<{ n: number }>(env, 'SELECT COUNT(*) n FROM customers WHERE substr(created_at,1,7) = ?', month),
    first<{ n: number }>(env, 'SELECT COUNT(*) n FROM customers WHERE substr(created_at,1,7) = ? AND substr(created_at,9,2) <= ?', prevMonth, dom),
    first<{ n: number }>(env, 'SELECT COUNT(*) n FROM messages WHERE read_at IS NULL'),
    rows<{ id: number; start_time: string; end_time: string; seats: number; status: string; customer: string; what: string }>(env,
      `SELECT b.id, b.start_time, b.end_time, b.seats, b.status, cu.name customer, COALESCE(s.name, 'Booking') what
       FROM bookings b JOIN customers cu ON cu.id = b.customer_id LEFT JOIN services s ON s.id = b.service_id
       WHERE b.date = ? AND b.status IN ('confirmed','held','attended') AND b.cohort_id IS NULL AND b.event_occurrence_id IS NULL ORDER BY b.start_time LIMIT 30`, today),
    rows<{ id: number; name: string; start_date: string; start_time: string; weeks: number; capacity: number; booked: number }>(env,
      `SELECT c.id, s.name, c.start_date, c.start_time, c.weeks, c.capacity,
       COALESCE((SELECT SUM(seats) FROM bookings b WHERE b.cohort_id = c.id AND b.status IN ('held','confirmed','attended')),0) booked
       FROM cohorts c JOIN services s ON s.id = c.service_id WHERE c.status <> 'cancelled' AND c.start_date BETWEEN ? AND ? ORDER BY c.start_date, c.start_time`, addDays(today, -7 * 52), in7),
    rows<{ id: number; name: string; start_time: string; capacity: number; booked: number }>(env,
      `SELECT o.id, e.name, o.start_time, o.capacity,
       COALESCE((SELECT SUM(seats) FROM bookings b WHERE b.event_occurrence_id = o.id AND b.status IN ('held','confirmed','attended')),0) booked
       FROM event_occurrences o JOIN events e ON e.id = o.event_id WHERE o.date = ? AND o.status <> 'cancelled' ORDER BY o.start_time`, today),
    rows<{ id: number; form: string; name: string | null; body: string; created_at: string; read_at: string | null }>(env, 'SELECT id, form, name, body, created_at, read_at FROM messages ORDER BY created_at DESC LIMIT 5'),
    rows<{ id: number; amount_cents: number; refunded_cents: number; provider: string; status: string; created_at: string; customer: string | null }>(env,
      `SELECT p.id, p.amount_cents, p.refunded_cents, p.provider, p.status, p.created_at, cu.name customer
       FROM payments p JOIN orders o ON o.id = p.order_id LEFT JOIN customers cu ON cu.id = o.customer_id ORDER BY p.id DESC LIMIT 5`),
  ]);
  const shortcuts = await listShortcuts(env);
  const calBroken = await env.DB.prepare("SELECT google_email FROM calendar_connections WHERE status = 'broken'").all<{ google_email: string }>().then((r) => r.results).catch(() => []);
  const mail = await mailHealth(env);
  const health = owner ? await siteHealth(env) : null;
  const failed24 = owner ? (await first<{ n: number }>(env, "SELECT COUNT(*) n FROM login_attempts WHERE ok = 0 AND (result IS NULL OR result <> 'code_needed') AND created_at > ?", new Date(Date.now() - 86400_000).toISOString()))?.n ?? 0 : 0;
  const unread = unreadN?.n ?? 0;

  // today's schedule: class weeks that fall today, event dates today, and single bookings
  const items: TodayItem[] = [];
  const weekOf = (start: string, d: string) => Math.round((Date.parse(`${d}T12:00:00Z`) - Date.parse(`${start}T12:00:00Z`)) / 86400000);
  for (const co of cohortsNear) {
    const days = weekOf(co.start_date, today);
    if (days >= 0 && days % 7 === 0 && days / 7 < co.weeks) items.push({ time: co.start_time, title: co.name, sub: `Week ${days / 7 + 1} of ${co.weeks}`, href: `/admin/cohorts/${co.id}`, kind: 'class', booked: co.booked, cap: co.capacity });
  }
  for (const o of occToday) items.push({ time: o.start_time, title: o.name, sub: 'Event', href: `/admin/occurrences/${o.id}`, kind: 'event', booked: o.booked, cap: o.capacity });
  for (const b of todays) items.push({ time: b.start_time, end: b.end_time, title: b.customer, sub: `${b.what}${b.seats > 1 ? ` · ${b.seats} people` : ''}`, href: `/admin/bookings/${b.id}`, kind: 'booking', held: b.status === 'held' });
  items.sort((a, b) => a.time.localeCompare(b.time));
  const nowHm = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);

  // the next 7 days
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i)).map((d) => ({ d, s: perDay.find((x) => x.date === d)?.s ?? 0 }));
  const peak = Math.max(1, ...days.map((x) => x.s));
  const upcoming = cohortsNear.filter((c2) => c2.start_date >= today).slice(0, 5);
  const moreUpcoming = await rows<{ id: number; name: string; start_date: string; start_time: string; capacity: number; booked: number }>(env,
    `SELECT c.id, s.name, c.start_date, c.start_time, c.capacity,
     COALESCE((SELECT SUM(seats) FROM bookings b WHERE b.cohort_id = c.id AND b.status IN ('held','confirmed','attended')),0) booked
     FROM cohorts c JOIN services s ON s.id = c.service_id WHERE c.status <> 'cancelled' AND c.start_date > ? ORDER BY c.start_date, c.start_time LIMIT 5`, in7);
  const classes = [...upcoming, ...moreUpcoming].slice(0, 5);

  // revenue: the last 6 months as small bars
  const months = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(Date.parse(`${month}-15T12:00:00Z`)); d.setUTCMonth(d.getUTCMonth() - (5 - i));
    const m = d.toISOString().slice(0, 7);
    return { m, s: revMonths.find((x) => x.m === m)?.s ?? 0, label: formatDate(`${m}-15`, { month: 'short' }) };
  });
  const revPeak = Math.max(1, ...months.map((x) => x.s));
  const fill = pct(seats?.booked ?? 0, seats?.cap ?? 0);
  const longDate = formatDate(today, { weekday: 'long', month: 'long', day: 'numeric' });
  const anyAttention = !mail.ready || mail.failed || mail.retrying || !user.totp || (health && (health.errors1 >= 5 || health.cronLate)) || calBroken.length || !squareReady(env) || unread;

  return (
    <div class="kh">
      <section class="kh-hello">
        <div>
          <p class="kh-date">{longDate}</p>
          <h1 class="kh-h1">{greet}, {user.name.split(' ')[0]}<span class="kh-wave" aria-hidden="true">.</span></h1>
          <p class="kh-lede">{items.length ? `${items.length} thing${items.length === 1 ? '' : 's'} on today’s schedule` : 'Nothing on the schedule today'} · {week?.n ?? 0} booking{(week?.n ?? 0) === 1 ? '' : 's'} this week</p>
        </div>
        <div class="kh-quick">
          <a class="wpa-btn-primary" href="/admin/bookings/new">{ICONS.plus}New booking</a>
          <a class="wpa-btn-secondary" href="/admin/cohorts/new">{ICONS.classes}Add class date</a>
          <a class="wpa-btn-secondary" href="/admin/calendar">{ICONS.calendar}Calendar</a>
          <a class="wpa-btn-secondary" href="/admin/gift-cards">{ICONS.gift}Gift cards</a>
        </div>
      </section>

      <section class="kh-attn" aria-label="Needs attention">
        {anyAttention ? <h2 class="kh-h2">{ICONS.alert}Needs attention</h2> : <p class="kh-clear">{ICONS.check}All clear — nothing needs you right now.</p>}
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
        </div>
      </section>

      <section class="kh-kpis" aria-label="Key numbers">
        <a class="kh-kpi is-hero" href="/admin/payments">
          <span class="kh-kpi-label">Revenue this month</span>
          <strong class="kh-num" data-count={rev?.s ?? 0} data-money="1">{money(rev?.s ?? 0)}</strong>
          <Delta now={rev?.s ?? 0} before={revPrev?.s ?? 0} label="last month so far" />
          <span class="kh-bars" aria-hidden="true">{months.map((m, i) => <span class={i === 5 ? 'is-now' : ''} style={`--h:${Math.max(4, pct(m.s, revPeak))}%`}><i /><b>{m.label}</b></span>)}</span>
        </a>
        <a class="kh-kpi" href="/admin/bookings">
          <span class="kh-kpi-ico">{ICONS.bookings}</span>
          <span class="kh-kpi-label">Bookings · next 7 days</span>
          <strong class="kh-num" data-count={week?.n ?? 0}>{week?.n ?? 0}</strong>
          <span class="kh-kpi-sub">{week?.s ?? 0} {(week?.s ?? 0) === 1 ? 'person' : 'people'} coming</span>
        </a>
        <a class="kh-kpi" href="/admin/cohorts">
          <span class="kh-kpi-ico">{ICONS.classes}</span>
          <span class="kh-kpi-label">Class seats filled</span>
          <strong class="kh-num"><span data-count={fill}>{fill}</span>%</strong>
          <span class="kh-meter" role="img" aria-label={`${seats?.booked ?? 0} of ${seats?.cap ?? 0} seats booked`}><i style={`width:${fill}%`} /></span>
          <span class="kh-kpi-sub">{seats?.booked ?? 0} of {seats?.cap ?? 0} seats · {seats?.n ?? 0} upcoming start date{(seats?.n ?? 0) === 1 ? '' : 's'}</span>
        </a>
        <a class="kh-kpi" href="/admin/customers">
          <span class="kh-kpi-ico">{ICONS.customers}</span>
          <span class="kh-kpi-label">New customers this month</span>
          <strong class="kh-num" data-count={custNew?.n ?? 0}>{custNew?.n ?? 0}</strong>
          <Delta now={custNew?.n ?? 0} before={custPrev?.n ?? 0} label="last month so far" />
        </a>
      </section>

      <div class="kh-grid">
        <div class="kh-col">
          <Box title="Today" class="kh-today">
            {items.length === 0 ? (
              <div class="kh-empty"><span class="kh-empty-ico">{ICONS.spark}</span><p><strong>A quiet studio day.</strong><br />Nothing is booked for today.</p><a class="wpa-btn-secondary" href="/admin/bookings/new">Add a booking</a></div>
            ) : (
              <ol class="kh-timeline">
                {items.map((it) => {
                  const past = (it.end ?? it.time) < nowHm && it.time < nowHm;
                  return (
                    <li class={`kh-t is-${it.kind}${past ? ' is-past' : ''}`}>
                      <span class="kh-t-time">{formatTime(it.time)}</span>
                      <a class="kh-t-card" href={it.href}>
                        <span class="kh-t-title">{it.title}{it.held && <> <Pill tone="amber">Waiting for payment</Pill></>}</span>
                        <span class="kh-t-sub">{it.sub}{it.end ? ` · until ${formatTime(it.end)}` : ''}</span>
                        {it.cap ? <span class="kh-fill"><span class="kh-meter"><i style={`width:${pct(it.booked ?? 0, it.cap)}%`} /></span><small>{it.booked}/{it.cap} booked</small></span> : null}
                      </a>
                    </li>
                  );
                })}
              </ol>
            )}
            <p class="wpa-box-foot"><a href="/admin/calendar">Open the calendar</a> · <a href="/admin/bookings">All bookings</a></p>
          </Box>

          <Box title="The next 7 days" class="kh-week">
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
          <Box title="Latest messages" class="kh-msgs">
            {latest.length === 0 ? <p class="wpa-muted">No messages yet.</p> : (
              <ul class="kh-rows">
                {latest.map((m) => (
                  <li class={m.read_at ? '' : 'is-unread'}><a href={`/admin/messages/${m.id}`}>
                    <span class="wpa-avatar is-soft" aria-hidden="true">{initials(m.name ?? FORM_LABEL[m.form] ?? '?')}</span>
                    <span class="kh-row-main"><strong>{m.name ?? FORM_LABEL[m.form]}{!m.read_at && <span class="kh-new">New</span>}</strong><small>{FORM_LABEL[m.form]} · {m.body.slice(0, 70)}</small></span>
                    <span class="kh-when">{ago(m.created_at, tz)}</span>
                  </a></li>
                ))}
              </ul>
            )}
            <p class="wpa-box-foot"><a href="/admin/messages">All messages</a></p>
          </Box>

          <Box title="Recent payments" class="kh-pays">
            {pays.length === 0 ? <p class="wpa-muted">No payments yet. They’ll show here as customers pay.</p> : (
              <ul class="kh-rows">
                {pays.map((p) => (
                  <li><a href="/admin/payments">
                    <span class="kh-row-main"><strong>{money(p.amount_cents)}</strong><small>{p.customer ?? 'Customer'} · {p.provider === 'square' ? 'Card' : p.provider === 'gift_card' ? 'Gift card' : p.provider === 'cash' ? 'Cash' : 'Other'}</small></span>
                    <Pill tone={p.status === 'completed' ? 'green' : p.status === 'failed' ? 'red' : p.status === 'pending' ? 'amber' : 'grey'}>{p.status === 'completed' ? 'paid' : p.status.replace('_', ' ')}</Pill>
                    <span class="kh-when">{ago(p.created_at, tz)}</span>
                  </a></li>
                ))}
              </ul>
            )}
            <p class="wpa-box-foot"><a href="/admin/payments">All payments</a> · <a href="/admin/gift-cards">Gift cards</a></p>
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
