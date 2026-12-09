// Admin: the guest list for one session (a class week, an event date, or the single bookings at one time),
// opened from the dashboard's "Up next" card and today's session cards. Guests can be marked Came / Did not come
// where that means one visit (events, single bookings, one-day classes); a multi-week class booking covers every week,
// so its list is read-only.
import type { Hono } from 'hono';
import type { Env } from '../env';
import type { AdminUser } from '../lib/auth';
import { formatDate, formatTime, todayIn } from '../lib/format';
import { DATE_RE, TIME_RE, zonedToUtc } from '../booking/time';
import { audit } from './crud';
import { Box, ICONS, Pill, Shell } from './shell';

type Ctx = { Bindings: Env; Variables: { admin: AdminUser } };
type Guest = { id: number; seats: number; status: string; notes: string; customer: string; email: string; phone: string | null };
type Spec = { title: string; when: string; back: string; checkIn: boolean; day: string; time: string; where: string; binds: unknown[]; openHref?: string; openLabel?: string; note?: string };

const ID_RE = /^[0-9]{1,9}$/;
// a real calendar day (2026-02-30 is refused)
const realDate = (d: string) => { if (!DATE_RE.test(d)) return false; const t = new Date(`${d}T12:00:00Z`); return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d; };
const STATUS = ['confirmed', 'attended', 'no_show'] as const;
/** Check-in opens on the day itself; "Didn't come" only once it has started (a no-show frees the seat for others). */
function timing(env: Env, s: Spec) {
  const tz = env.TIMEZONE || 'America/Winnipeg';
  const today = todayIn(tz);
  return { open: s.day <= today, started: s.day < today || (s.day === today && zonedToUtc(s.day, s.time, tz).getTime() <= Date.now()) };
}
const html = (c: any, node: any, status = 200) => c.html('<!doctype html>' + node, status);
const fd = (d: string) => formatDate(d, { weekday: 'long', month: 'long', day: 'numeric' });

/** Reads ?class=&date= / ?event= / ?date=&time=&service= — only well-formed values; anything else is null. */
async function spec(env: Env, q: (k: string) => string | undefined): Promise<Spec | null> {
  const cls = q('class'), ev = q('event'), date = q('date'), time = q('time'), svc = q('service');
  if (cls) {
    if (!ID_RE.test(cls) || (date && !realDate(date))) return null;
    const co = await env.DB.prepare('SELECT c.id, c.start_date, c.start_time, c.weeks, s.name FROM cohorts c JOIN services s ON s.id = c.service_id WHERE c.id = ?').bind(Number(cls))
      .first<{ id: number; start_date: string; start_time: string; weeks: number; name: string }>();
    if (!co) return null;
    const wk = date ? Math.round((Date.parse(`${date}T12:00:00Z`) - Date.parse(`${co.start_date}T12:00:00Z`)) / 604800000) + 1 : 0;
    return {
      title: co.name, when: `${date ? fd(date) : `Starts ${fd(co.start_date)}`}, ${formatTime(co.start_time)}${co.weeks > 1 && wk >= 1 && wk <= co.weeks ? ` · week ${wk} of ${co.weeks}` : ''}`,
      back: `?class=${co.id}${date ? `&date=${date}` : ''}`, checkIn: co.weeks === 1, day: co.start_date, time: co.start_time, where: 'b.cohort_id = ?', binds: [co.id], openHref: `/admin/cohorts/${co.id}`, openLabel: 'Open class',
      note: co.weeks > 1 ? 'Each booking covers every week of this class, so attendance isn’t marked per week here. Open a booking to add a note.' : undefined,
    };
  }
  if (ev) {
    if (!ID_RE.test(ev)) return null;
    const o = await env.DB.prepare('SELECT o.id, o.date, o.start_time, e.name FROM event_occurrences o JOIN events e ON e.id = o.event_id WHERE o.id = ?').bind(Number(ev))
      .first<{ id: number; date: string; start_time: string; name: string }>();
    if (!o) return null;
    return { title: o.name, when: `${fd(o.date)}, ${formatTime(o.start_time)}`, back: `?event=${o.id}`, checkIn: true, day: o.date, time: o.start_time, where: 'b.event_occurrence_id = ?', binds: [o.id], openHref: `/admin/occurrences/${o.id}`, openLabel: 'Open event' };
  }
  if (date && time) {
    if (!realDate(date) || !TIME_RE.test(time) || +time.slice(0, 2) > 23 || +time.slice(3) > 59 || (svc && !ID_RE.test(svc))) return null;
    const name = svc ? (await env.DB.prepare('SELECT name FROM services WHERE id = ?').bind(Number(svc)).first<{ name: string }>())?.name : null;
    if (svc && !name) return null;
    return {
      title: name ?? 'Bookings', when: `${fd(date)}, ${formatTime(time)}`, back: `?date=${date}&time=${time}${svc ? `&service=${svc}` : ''}`, checkIn: true, day: date, time,
      where: `b.date = ? AND b.start_time = ? AND b.cohort_id IS NULL AND b.event_occurrence_id IS NULL AND ${svc ? 'b.service_id = ?' : 'b.service_id IS NULL'}`,
      binds: svc ? [date, time, Number(svc)] : [date, time],
    };
  }
  return null;
}

const guests = async (env: Env, s: Spec) => (await env.DB.prepare(
  // the name and phone typed for this booking (someone booking for a friend), else the customer's saved ones
  `SELECT b.id, b.seats, b.status, b.notes, COALESCE(od.contact_name, cu.name) customer, cu.email, COALESCE(od.contact_phone, cu.phone) phone
     FROM bookings b JOIN customers cu ON cu.id = b.customer_id LEFT JOIN orders od ON od.id = b.order_id
   WHERE ${s.where} AND b.status IN ('held','confirmed','attended','no_show') ORDER BY COALESCE(od.contact_name, cu.name) COLLATE NOCASE, b.id LIMIT 200`).bind(...s.binds).all<Guest>()).results;

const TONE: Record<string, [string, 'green' | 'red' | 'amber' | 'grey']> = {
  confirmed: ['Booked', 'grey'], attended: ['Came', 'green'], no_show: ['Did not come', 'red'], held: ['Waiting for payment', 'amber'],
};

export function registerGuests(admin: Hono<Ctx>) {
  admin.get('/guests', async (c) => {
    const s = await spec(c.env, (k) => c.req.query(k));
    if (!s) return c.redirect('/admin');
    const list = await guests(c.env, s);
    const people = list.reduce((a, g) => a + g.seats, 0);
    const came = list.filter((g) => g.status === 'attended').reduce((a, g) => a + g.seats, 0);
    const flash = c.req.query('done') === '1' ? 'Saved.' : undefined;
    const t = timing(c.env, s);
    const refused = c.req.query('done') === '0';
    return html(c, (
      <Shell title={`Guest list · ${s.title}`} user={c.get('admin')} active="bookings" flash={flash}>
        <p class="wpa-back"><a href="/admin">← Dashboard</a></p>
        <div class="kg-head">
          <div><h2 class="kg-title">{s.title}</h2><p class="kg-when">{ICONS.clock}{s.when}</p></div>
          <p class="kg-stats"><span><b>{list.length}</b> booking{list.length === 1 ? '' : 's'}</span><span><b>{people}</b> {people === 1 ? 'person' : 'people'}</span>{s.checkIn && <span><b>{came}</b> came</span>}</p>
        </div>
        {refused && <div class="wpa-notice is-error" role="alert"><p>Not saved: “Didn’t come” can only be marked once the session has started, and check-in opens on the day.</p></div>}
        {s.note && <div class="wpa-notice is-info"><p>{s.note}</p></div>}
        {s.checkIn && !t.open && <div class="wpa-notice is-info"><p>Check-in opens on the day of the session.</p></div>}
        <Box title="Guests" class="kg-box">
          {list.length === 0 ? <p class="wpa-muted">Nobody is booked yet.</p> : (
            <ul class="kg-list">
              {list.map((g) => {
                const [label, tone] = TONE[g.status] ?? [g.status, 'grey'];
                return (
                  <li class={`kg-row is-${g.status}`}>
                    <a class="kg-who" href={`/admin/bookings/${g.id}`}>
                      <strong>{g.customer}</strong>
                      <small>{g.seats > 1 ? `${g.seats} people · ` : ''}{g.phone ? `${g.phone} · ` : ''}{g.email}</small>
                      {g.notes && <small class="kg-note">{g.notes.slice(0, 140)}</small>}
                    </a>
                    <Pill tone={tone}>{label}</Pill>
                    {s.checkIn && t.open && (STATUS as readonly string[]).includes(g.status) && (
                      <form method="post" action={`/admin/guests${s.back}`} class="kg-acts">
                        <input type="hidden" name="id" value={String(g.id)} />
                        <button name="status" value={g.status === 'attended' ? 'confirmed' : 'attended'} class={`kg-btn${g.status === 'attended' ? ' is-on' : ''}`} aria-pressed={g.status === 'attended' ? 'true' : 'false'}>{ICONS.check}Came</button>
                        <button name="status" value={g.status === 'no_show' ? 'confirmed' : 'no_show'} class={`kg-btn is-no${g.status === 'no_show' ? ' is-on' : ''}`} aria-pressed={g.status === 'no_show' ? 'true' : 'false'} disabled={!t.started && g.status !== 'no_show'} title={t.started ? undefined : 'You can mark this once the session has started'}>{ICONS.close}Didn’t come</button>
                      </form>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Box>
        {s.openHref && <p><a class="wpa-btn-secondary" href={s.openHref}>{s.openLabel}</a></p>}
      </Shell>
    ));
  });

  // mark one guest: only bookings that belong to this guest list, only between Booked / Came / Did not come
  admin.post('/guests', async (c) => {
    const s = await spec(c.env, (k) => c.req.query(k));
    if (!s || !s.checkIn) return c.redirect('/admin');
    const f = await c.req.parseBody().catch(() => ({} as Record<string, unknown>));
    const id = typeof f.id === 'string' && ID_RE.test(f.id) ? Number(f.id) : 0;
    const status = typeof f.status === 'string' && (STATUS as readonly string[]).includes(f.status) ? f.status : '';
    if (!id || !status) return c.redirect(`/admin/guests${s.back}`);
    const t = timing(c.env, s);
    if ((status !== 'confirmed' && !t.open) || (status === 'no_show' && !t.started)) return c.redirect(`/admin/guests${s.back}&done=0`);
    const was = await c.env.DB.prepare('SELECT status FROM bookings WHERE id = ?').bind(id).first<{ status: string }>();
    const r = await c.env.DB.prepare(`UPDATE bookings SET status = ? WHERE id = ? AND status IN ('confirmed','attended','no_show') AND id IN (SELECT b.id FROM bookings b WHERE ${s.where})`)
      .bind(status, id, ...s.binds).run();
    if (r.meta.changes) await audit(c, 'update', 'booking', id, { status, was: was?.status, from: 'guest list' });
    return c.redirect(`/admin/guests${s.back}&done=1`);
  });
}
