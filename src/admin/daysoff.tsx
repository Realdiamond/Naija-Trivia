// Admin → Classes → Days off. Closes the whole studio, one employee or one service for a day, a date range or
// certain hours, once or repeating (every year / month / week), plus ready-made Canadian / Manitoba holidays.
// - Owners manage everything. Staff manage only their own days off, and only while the owner allows it
//   (Settings → Days off). A staff login is linked to its staff profile in Settings → Admin users.
// - The reason is for the admin only; customers just see the day or time as not available.
// - Each saved day off lists the bookings already on those days, and warns about 6-week class weeks,
//   which move automatically to the same weekday the following week (later weeks move with them).
import type { Hono } from 'hono';
import type { Env } from '../env';
import type { AdminUser } from '../lib/auth';
import { addDays, formatDate, formatTime, todayIn } from '../lib/format';
import { datesCovered, describe, holiday, HOLIDAYS, nextDate, DATE_RE, type DayOff } from '../lib/daysoff';
import { TIME_RE } from '../booking/time';
import { audit } from './crud';
import { Box, Pill, Shell } from './shell';

type Ctx = { Bindings: Env; Variables: { admin: AdminUser } };
const html = (c: any, node: any, status = 200) => c.html('<!doctype html>' + node, status);
const PAGE = '/admin/days-off';
const COLS = 'id, scope, staff_id, service_id, name, repeats, start_date, end_date, until_date, start_time, end_time, holiday, enabled';
const REPEATS: Record<string, string> = { none: 'Just once', weekly: 'Every week', monthly: 'Every month', yearly: 'Every year' };
const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const MAX_LEN: Record<string, number> = { none: 366, weekly: 6, monthly: 27, yearly: 364 }; // extra days after the first
const FLASH: Record<string, string> = { saved: 'Saved. The booking calendar shows the change straight away.', deleted: 'Deleted.', on: 'Switched on.', off: 'Switched off.' };

const realDate = (d: string) => DATE_RE.test(d) && new Date(d + 'T12:00:00Z').toISOString().slice(0, 10) === d;
const realTime = (t: string) => TIME_RE.test(t) && Number(t.slice(0, 2)) < 24 && Number(t.slice(3)) < 60;
const long = (d: string) => formatDate(d, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });

type Who = { owner: boolean; staffId: number | null; canManage: boolean };
async function who(c: any): Promise<Who> {
  const u = c.get('admin') as AdminUser;
  if (u.role === 'owner') return { owner: true, staffId: null, canManage: true };
  const [row, set] = await Promise.all([
    c.env.DB.prepare('SELECT staff_id FROM admin_users WHERE id = ?').bind(u.id).first() as Promise<{ staff_id: number | null } | null>,
    c.env.DB.prepare("SELECT value FROM settings WHERE key = 'days_off'").first() as Promise<{ value: string } | null>,
  ]);
  let allowed = true;
  try { allowed = set ? JSON.parse(set.value).staff_can_manage !== false : true; } catch { allowed = true; }
  const staffId = row?.staff_id ?? null;
  return { owner: false, staffId, canManage: allowed && staffId != null };
}
/** Can this person change this row? Owners: any. Staff: only their own employee days off. */
const mayEdit = (w: Who, r: Pick<DayOff, 'scope' | 'staff_id' | 'holiday'>) => w.owner || (w.canManage && !r.holiday && r.scope === 'staff' && r.staff_id === w.staffId);
/** Can this person see this row? Staff do not see other employees' days off (the reason can be private). */
const maySee = (w: Who, r: Pick<DayOff, 'scope' | 'staff_id'>) => w.owner || r.scope !== 'staff' || r.staff_id === w.staffId;

async function choices(env: Env) {
  const [staff, services] = await Promise.all([
    env.DB.prepare('SELECT id, name FROM staff WHERE active = 1 ORDER BY name').all<{ id: number; name: string }>().then((r) => r.results),
    env.DB.prepare('SELECT id, name FROM services ORDER BY name').all<{ id: number; name: string }>().then((r) => r.results),
  ]);
  return { staff, services };
}
const getRow = (env: Env, id: number) => env.DB.prepare(`SELECT ${COLS} FROM days_off WHERE id = ?`).bind(id).first<DayOff>();

// ------------------------------------------------------------------ what a day off touches
type Hit = { id: number; date: string; start_time: string; end_time: string; seats: number; status: string; customer: string; what: string; cohort_id: number | null };
type ClassWeek = { cohort: string; week: number; date: string; time: string };
/** Bookings already on the covered days (next 12 months), and 6-week class weeks that fall on them. */
async function affected(env: Env, r: DayOff): Promise<{ hits: Hit[]; weeks: ClassWeek[]; more: boolean }> {
  const today = todayIn(env.TIMEZONE);
  const dates = new Set(datesCovered({ ...r, enabled: 1 }, today, addDays(today, 365)));
  if (!dates.size) return { hits: [], weeks: [], more: false };
  const sorted = [...dates].sort();
  const lo = sorted[0], hi = sorted[sorted.length - 1];
  const overlaps = (from: string, to: string) => !r.start_time || !r.end_time || (r.start_time < to && r.end_time > from);
  const scopeSql = r.scope === 'studio' ? '' : r.scope === 'service' ? ' AND (b.service_id = ? OR co.service_id = ?)' : ' AND (b.staff_id = ? OR co.staff_id = ? OR ev.staff_id = ?)';
  const scopeArgs = r.scope === 'studio' ? [] : r.scope === 'service' ? [r.service_id, r.service_id] : [r.staff_id, r.staff_id, r.staff_id];
  const rows = (await env.DB.prepare(
    `SELECT b.id, b.date, b.start_time, b.end_time, b.seats, b.status, b.cohort_id, cu.name customer,
       COALESCE(s.name, ev.name, cs.name, 'Booking') what
     FROM bookings b JOIN customers cu ON cu.id = b.customer_id
       LEFT JOIN services s ON s.id = b.service_id
       LEFT JOIN cohorts co ON co.id = b.cohort_id LEFT JOIN services cs ON cs.id = co.service_id
       LEFT JOIN event_occurrences eo ON eo.id = b.event_occurrence_id LEFT JOIN events ev ON ev.id = eo.event_id
     WHERE b.date BETWEEN ? AND ? AND b.status IN ('confirmed','held','waitlist')${scopeSql}
     ORDER BY b.date, b.start_time LIMIT 1000`,
  ).bind(lo, hi, ...scopeArgs).all<Hit>()).results;
  const hits = rows.filter((b) => dates.has(b.date) && overlaps(b.start_time, b.end_time));

  // 6-week classes: each weekly class date that lands on a covered day (that week moves to the same
  // weekday the following week, and later weeks move with it)
  const cohortSql = r.scope === 'studio' ? '' : r.scope === 'service' ? ' AND co.service_id = ?' : ' AND co.staff_id = ?';
  const cohorts = (await env.DB.prepare(
    `SELECT co.start_date, co.start_time, co.weeks, s.name, s.duration_minutes FROM cohorts co JOIN services s ON s.id = co.service_id
     WHERE co.status = 'open' AND co.start_date <= ? AND co.start_date >= ?${cohortSql}`,
  ).bind(hi, addDays(lo, -7 * 52), ...(r.scope === 'studio' ? [] : [r.scope === 'service' ? r.service_id : r.staff_id])).all<{ start_date: string; start_time: string; weeks: number; name: string; duration_minutes: number }>()).results;
  const weeks: ClassWeek[] = [];
  for (const co of cohorts) {
    const [h, m] = co.start_time.split(':').map(Number);
    const endMin = h * 60 + m + co.duration_minutes;
    const end = `${String(Math.min(23, Math.floor(endMin / 60))).padStart(2, '0')}:${String(endMin >= 24 * 60 ? 59 : endMin % 60).padStart(2, '0')}`;
    for (let k = 0; k < co.weeks; k++) {
      const d = addDays(co.start_date, 7 * k);
      if (dates.has(d) && overlaps(co.start_time, end)) weeks.push({ cohort: `${co.name} (starts ${formatDate(co.start_date, { month: 'short', day: 'numeric' })})`, week: k + 1, date: d, time: co.start_time });
    }
  }
  weeks.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  return { hits: hits.slice(0, 200), weeks, more: hits.length > 200 };
}

const Affected = ({ a }: { a: Awaited<ReturnType<typeof affected>> }) => (
  <Box title="Bookings on these days (next 12 months)">
    {a.weeks.length > 0 && (
      <div class="wpa-notice is-warning">
        <p><strong>6-week classes meet on these days.</strong> Those weeks move automatically to the same weekday the following week, and later weeks move with them, so the course ends later. The weeks below are the ones that move.</p>
        <ul>{a.weeks.map((w) => <li>{w.cohort}: week {w.week} on {long(w.date)} at {formatTime(w.time)}</li>)}</ul>
      </div>
    )}
    {a.hits.length === 0
      ? <p class="description" data-affected="0">No bookings on these days. New bookings are blocked straight away.</p>
      : (
        <>
          <p class="description" data-affected={a.hits.length}>These bookings were made before the day off and are <strong>not</strong> cancelled. Open each one to move it — when you move it, you’ll see the email to the customer first, with the class and both dates already filled in, and you can change the words before you send it.</p>
          <div class="wpa-table-wrap"><table class="wpa-table">
            <thead><tr><th class="primary">Date</th><th>Time</th><th>Customer</th><th>What</th><th>Status</th><th></th></tr></thead>
            <tbody>{a.hits.map((b) => (
              <tr>
                <td class="primary" data-label="Date"><a href={`/admin/bookings/${b.id}`}>{long(b.date)}</a></td>
                <td data-label="Time">{formatTime(b.start_time)}</td>
                <td data-label="Customer">{b.customer}{b.seats > 1 ? ` (${b.seats})` : ''}</td>
                <td data-label="What">{b.what}</td>
                <td data-label="Status">{b.status}</td>
                <td data-label="Move"><a class="wpa-btn-small" href={`/admin/bookings/${b.id}#move`}>Move</a></td>
              </tr>
            ))}</tbody>
          </table></div>
          {a.more && <p class="description">Only the first 200 are shown.</p>}
        </>
      )}
  </Box>
);

// ------------------------------------------------------------------ form
type Vals = Record<string, string>;
const toVals = (r: DayOff): Vals => ({
  scope: r.scope, staff_id: String(r.staff_id ?? ''), service_id: String(r.service_id ?? ''), name: r.name, repeats: r.repeats,
  // a worked-out holiday keeps placeholder dates in the database: show empty boxes instead
  start_date: r.repeats === 'holiday' ? '' : r.start_date, end_date: r.repeats === 'holiday' ? '' : r.end_date, until_date: r.until_date ?? '', hours: r.start_time ? 'on' : '', start_time: r.start_time ?? '', end_time: r.end_time ?? '',
  enabled: r.enabled ? 'on' : '', auto: r.repeats === 'holiday' ? 'on' : '',
});

function validate(v: Vals, w: Who, isHoliday: boolean, ch: Awaited<ReturnType<typeof choices>>) {
  const e: Record<string, string> = {};
  const scope = w.owner ? (['studio', 'staff', 'service'].includes(v.scope) ? v.scope : '') : 'staff';
  if (!scope) e.scope = 'Choose who is off.';
  const staffId = w.owner ? Number(v.staff_id) : w.staffId;
  const serviceId = Number(v.service_id);
  if (scope === 'staff' && !ch.staff.some((s) => s.id === staffId)) e.staff_id = 'Choose the employee.';
  if (scope === 'service' && !ch.services.some((s) => s.id === serviceId)) e.service_id = 'Choose the service.';
  const auto = isHoliday && v.auto === 'on';
  const repeats = isHoliday ? (auto ? 'holiday' : 'yearly') : (own(REPEATS, v.repeats) ? v.repeats : '');
  if (!repeats) e.repeats = 'Choose how often.';
  let start = v.start_date, end = v.end_date || v.start_date;
  if (auto) { start = '2026-01-01'; end = start; }
  else {
    if (!realDate(start)) e.start_date = 'Enter a date.';
    if (!realDate(end)) e.end_date = 'Enter a date.';
    else if (realDate(start) && end < start) e.end_date = 'Must be on or after the first day.';
    else if (realDate(start) && repeats && (Date.parse(end) - Date.parse(start)) / 86400000 > MAX_LEN[repeats]) {
      e.end_date = repeats === 'none' ? 'At most one year at a time.' : repeats === 'weekly' ? 'For “every week”, at most 7 days in a row.' : repeats === 'monthly' ? 'For “every month”, at most 28 days in a row.' : 'Must be shorter than a year.';
    }
  }
  const until = repeats === 'none' || repeats === 'holiday' ? '' : v.until_date;
  if (until && !realDate(until)) e.until_date = 'Enter a date, or leave empty.';
  else if (until && realDate(start) && until < start) e.until_date = 'Must be after the first day.';
  const hours = v.hours === 'on';
  if (hours) {
    if (!realTime(v.start_time)) e.start_time = 'Enter a time.';
    if (!realTime(v.end_time)) e.end_time = 'Enter a time.';
    else if (realTime(v.start_time) && v.end_time <= v.start_time) e.end_time = 'Must be after the start time.';
  }
  const name = (v.name ?? '').trim().slice(0, 120);
  if (!isHoliday && !name) e.name = 'Add a short reason (only the admin sees it).';
  const row = {
    scope, staff_id: scope === 'staff' ? staffId : null, service_id: scope === 'service' ? serviceId : null, name, repeats,
    start_date: start, end_date: end, until_date: until || null, start_time: hours ? v.start_time : null, end_time: hours ? v.end_time : null,
    enabled: isHoliday ? (v.enabled === 'on' ? 1 : 0) : 1,
  };
  return { errors: e, row };
}

async function formPage(c: any, opts: { row?: DayOff; vals: Vals; errors: Record<string, string>; flash?: string }, status = 200) {
  const env = c.env as Env;
  const w = await who(c);
  const ch = await choices(env);
  const { row, vals: v, errors } = opts;
  const h = row?.holiday ? holiday(row.holiday) : null;
  const editable = !row || mayEdit(w, row);
  const err = (k: string) => (errors[k] ? <p class="wpa-field-error" role="alert">{errors[k]}</p> : null);
  const today = todayIn(env.TIMEZONE);
  const title = row ? (h ? h.name : 'Edit day off') : 'Add day off';
  const staffName = ch.staff.find((s) => s.id === w.staffId)?.name;
  const a = row && !Object.keys(errors).length ? await affected(env, row) : null;
  return html(c, (
    <Shell title={title} user={c.get('admin')} active="days-off" flash={opts.flash}>
      <p><a href={PAGE}>← All days off</a></p>
      {Object.keys(errors).length > 0 && <div class="wpa-notice is-error"><p>Please fix the highlighted fields.</p></div>}
      {!editable && <div class="wpa-notice is-info"><p>Only the studio owner can change this day off.</p></div>}
      {h && <p class="wpa-intro">Ready-made holiday: <strong>{h.rule}</strong>. This year: {long(h.date(Number(today.slice(0, 4))) >= today ? h.date(Number(today.slice(0, 4))) : h.date(Number(today.slice(0, 4)) + 1))}.</p>}
      <form method="post" action={row ? `${PAGE}/${row.id}` : PAGE} novalidate data-dayoff>
        <fieldset disabled={!editable} style="border:0;padding:0;margin:0">
          <div class="wpa-box"><div class="wpa-box-in"><table class="wpa-form-table"><tbody>
            {h && (
              <tr><th>Switched on</th><td><label><input type="checkbox" name="enabled" checked={v.enabled === 'on'} /> Close on this holiday</label></td></tr>
            )}
            {w.owner ? (
              <tr><th>Who is off</th><td>
                {(['studio', 'staff', 'service'] as const).map((s) => (
                  <label style="display:block"><input type="radio" name="scope" value={s} checked={v.scope === s} /> {s === 'studio' ? 'The whole studio (nothing can be booked)' : s === 'staff' ? 'One employee (their classes close when nobody else can teach)' : 'One service only'}</label>
                ))}
                {err('scope')}
              </td></tr>
            ) : (
              <tr><th>Who is off</th><td><strong>{staffName ?? 'You'}</strong><input type="hidden" name="scope" value="staff" /></td></tr>
            )}
            {w.owner && (
              <tr data-for="staff"><th><label for="do-staff">Employee</label></th><td>
                <select id="do-staff" name="staff_id"><option value="">— Choose —</option>{ch.staff.map((s) => <option value={s.id} selected={v.staff_id === String(s.id)}>{s.name}</option>)}</select>{err('staff_id')}
              </td></tr>
            )}
            {w.owner && (
              <tr data-for="service"><th><label for="do-svc">Service</label></th><td>
                <select id="do-svc" name="service_id"><option value="">— Choose —</option>{ch.services.map((s) => <option value={s.id} selected={v.service_id === String(s.id)}>{s.name}</option>)}</select>{err('service_id')}
              </td></tr>
            )}
            {!h && (
              <tr><th><label for="do-name">Reason *</label></th><td>
                <input id="do-name" name="name" value={v.name ?? ''} maxlength={120} placeholder="e.g. Vacation, kiln repair, Christmas" />
                <p class="description">Only the admin sees this. Customers just see the day as not available.</p>{err('name')}
              </td></tr>
            )}
            {h ? (
              <tr><th>Date</th><td>
                <label style="display:block"><input type="radio" name="auto" value="on" checked={v.auto === 'on'} /> Worked out each year ({h.rule})</label>
                <label style="display:block"><input type="radio" name="auto" value="" checked={v.auto !== 'on'} /> Use my own date every year</label>
              </td></tr>
            ) : (
              <tr><th><label for="do-rep">How often</label></th><td>
                <select id="do-rep" name="repeats">{Object.entries(REPEATS).map(([k, label]) => <option value={k} selected={v.repeats === k}>{label}</option>)}</select>
                <p class="description">“Every week” repeats the same weekday(s); “every month” the same day of the month; “every year” the same date.</p>{err('repeats')}
              </td></tr>
            )}
            <tr data-dates><th><label for="do-from">First day *</label></th><td><input id="do-from" type="date" name="start_date" value={v.start_date ?? ''} />{err('start_date')}</td></tr>
            <tr data-dates><th><label for="do-to">Last day</label></th><td><input id="do-to" type="date" name="end_date" value={v.end_date ?? ''} /><p class="description">Leave empty for one day.</p>{err('end_date')}</td></tr>
            {!h && (
              <tr data-until><th><label for="do-until">Stop repeating after</label></th><td><input id="do-until" type="date" name="until_date" value={v.until_date ?? ''} /><p class="description">Leave empty to keep repeating.</p>{err('until_date')}</td></tr>
            )}
            <tr><th>Hours</th><td>
              <label><input type="checkbox" name="hours" checked={v.hours === 'on'} /> Only certain hours (otherwise the whole day)</label>
              <div style="display:flex;gap:8px;align-items:center;margin-top:6px">
                <input type="time" name="start_time" value={v.start_time ?? ''} aria-label="From" style="max-width:140px" /> to <input type="time" name="end_time" value={v.end_time ?? ''} aria-label="Until" style="max-width:140px" />
              </div>{err('start_time')}{err('end_time')}
            </td></tr>
          </tbody></table></div></div>
          {editable && <p><button class="wpa-btn-primary">{row ? 'Save changes' : 'Add day off'}</button></p>}
        </fieldset>
      </form>
      {row && editable && !h && (
        <form method="post" action={`${PAGE}/${row.id}/delete`} data-confirm="Delete this day off? Those days can be booked again straight away."><button class="link-delete">Delete this day off</button></form>
      )}
      {a && <Affected a={a} />}
    </Shell>
  ), status);
}

// ------------------------------------------------------------------ list
async function listPage(c: any) {
  const env = c.env as Env;
  const w = await who(c);
  const view = ['upcoming', 'repeating', 'past', 'holidays'].includes(c.req.query('view') ?? '') ? c.req.query('view') : 'upcoming';
  const today = todayIn(env.TIMEZONE);
  const ch = await choices(env);
  const all = (await env.DB.prepare(`SELECT ${COLS} FROM days_off ORDER BY start_date DESC, id DESC LIMIT 2000`).all<DayOff>()).results.filter((r) => maySee(w, r));
  const holidays = all.filter((r) => r.holiday);
  const own = all.filter((r) => !r.holiday);
  const isPast = (r: DayOff) => (r.repeats === 'none' ? r.end_date < today : !!r.until_date && r.until_date < today);
  const groups = {
    upcoming: all.filter((r) => r.enabled && !isPast(r) && nextDate(r, today)),
    repeating: own.filter((r) => r.repeats !== 'none' && !isPast(r)),
    past: own.filter(isPast),
    holidays,
  };
  const rows = view === 'upcoming'
    ? groups.upcoming.map((r) => ({ r, next: nextDate(r, today)! })).sort((a, b) => a.next.localeCompare(b.next))
    : (groups as any)[view].map((r: DayOff) => ({ r, next: nextDate(r, today) }));
  if (view === 'holidays') rows.sort((a: any, b: any) => HOLIDAYS.findIndex((h) => h.code === a.r.holiday) - HOLIDAYS.findIndex((h) => h.code === b.r.holiday));
  const whoText = (r: DayOff) => (r.scope === 'studio' ? 'Whole studio' : r.scope === 'staff' ? (ch.staff.find((s) => s.id === r.staff_id)?.name ?? 'Employee') : (ch.services.find((s) => s.id === r.service_id)?.name ?? 'Service'));
  const label = (k: string) => ({ upcoming: 'Coming up', repeating: 'Repeating', past: 'Past', holidays: 'Holidays' } as Record<string, string>)[k];
  const canAdd = w.owner || w.canManage;
  return html(c, (
    <Shell title="Days off" user={c.get('admin')} active="days-off" flash={FLASH[c.req.query('done') ?? '']}
      actions={canAdd ? <a class="wpa-btn-secondary" href={`${PAGE}/new`}>Add day off</a> : undefined}>
      <p class="wpa-intro">Days and hours when customers cannot book: the whole studio, one employee or one service. Customers just see those days as not available — the reason is only shown here. Bookings already made are not cancelled; each day off lists them so you can move them. Class weeks move automatically: a week that falls on a day off moves to the same weekday the following week, and later weeks move with them.</p>
      {!w.owner && !w.staffId && <div class="wpa-notice is-info"><p>Your login is not linked to a staff profile yet, so you cannot add days off. Ask the studio owner to link it in Settings → Admin users.</p></div>}
      {!w.owner && w.staffId && !w.canManage && <div class="wpa-notice is-info"><p>The studio owner manages days off. Ask them to add yours.</p></div>}
      <ul class="wpa-subsubsub" style="margin-bottom:12px">
        {(['upcoming', 'repeating', 'past', 'holidays'] as const).map((k, i, arr) => <li><a href={`${PAGE}?view=${k}`} class={view === k ? 'current' : ''}>{label(k)} <span class="count">({groups[k].length})</span></a>{i < arr.length - 1 && ' | '}</li>)}
      </ul>
      {view === 'holidays' && <p class="description">Ready-made Canadian and Manitoba holidays. The date is worked out each year (Easter, Thanksgiving…). Switch on the ones the studio closes for; open one to close only certain hours, close for one service, or use your own date.</p>}
      <div class="wpa-table-wrap"><table class="wpa-table" data-dayoff-list={view}>
        <thead><tr><th class="primary">{view === 'holidays' ? 'Holiday' : 'Reason'}</th><th>When</th><th>Who</th><th>Next</th>{view === 'holidays' && <th>Closed</th>}</tr></thead>
        <tbody>
          {rows.length === 0 && <tr><td colspan={5}>{view === 'upcoming' ? 'No days off coming up.' : 'Nothing here.'}</td></tr>}
          {rows.map(({ r, next }: { r: DayOff; next: string | null }) => (
            <tr data-dayoff={r.id}>
              <td class="primary" data-label="Reason"><a class="row-title" href={`${PAGE}/${r.id}`}><strong>{r.name || '(no reason)'}</strong></a>
                {r.holiday && r.repeats === 'yearly' && <> <Pill tone="blue">own date</Pill></>}
              </td>
              <td data-label="When">{describe(r)}</td>
              <td data-label="Who">{whoText(r)}</td>
              <td data-label="Next">{next ? long(next) : '—'}</td>
              {view === 'holidays' && (
                <td data-label="Closed">
                  {w.owner
                    ? <form method="post" action={`${PAGE}/${r.id}/toggle`}><button class={r.enabled ? 'wpa-btn-small is-on' : 'wpa-btn-small'} aria-pressed={r.enabled ? 'true' : 'false'}>{r.enabled ? 'On' : 'Off'}</button></form>
                    : <Pill tone={r.enabled ? 'green' : 'grey'}>{r.enabled ? 'On' : 'Off'}</Pill>}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table></div>
    </Shell>
  ));
}

// ------------------------------------------------------------------ routes
export function registerDaysOff(admin: Hono<Ctx>) {
  // the old "Closed days" page now lives here
  admin.get('/closures', (c) => c.redirect(PAGE, 301));
  admin.get('/closures/*', (c) => c.redirect(PAGE, 301));

  admin.get('/days-off', (c) => listPage(c));
  admin.get('/days-off/new', async (c) => {
    const w = await who(c);
    if (!w.owner && !w.canManage) return c.redirect(PAGE);
    const d = c.req.query('date');
    const start = d && realDate(d) ? d : todayIn(c.env.TIMEZONE);
    return formPage(c, { vals: { scope: w.owner ? 'studio' : 'staff', repeats: 'none', start_date: start, end_date: '', name: '' }, errors: {} });
  });
  admin.get('/days-off/:id{[0-9]+}', async (c) => {
    const row = await getRow(c.env, Number(c.req.param('id')));
    const w = await who(c);
    if (!row || !maySee(w, row)) return c.redirect(PAGE);
    return formPage(c, { row, vals: toVals(row), errors: {}, flash: FLASH[c.req.query('done') ?? ''] });
  });

  admin.post('/days-off', async (c) => {
    const w = await who(c);
    if (!w.owner && !w.canManage) return c.text('You cannot add days off. Ask the studio owner.', 403);
    const v = Object.fromEntries(Object.entries(await c.req.parseBody()).map(([k, x]) => [k, typeof x === 'string' ? x.trim() : ''])) as Vals;
    const { errors, row } = validate(v, w, false, await choices(c.env));
    if (Object.keys(errors).length) return formPage(c, { vals: v, errors }, 400);
    const res = await c.env.DB.prepare(
      'INSERT INTO days_off (scope, staff_id, service_id, name, repeats, start_date, end_date, until_date, start_time, end_time, enabled, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?) RETURNING id',
    ).bind(row.scope, row.staff_id, row.service_id, row.name, row.repeats, row.start_date, row.end_date, row.until_date, row.start_time, row.end_time, c.get('admin').id).first<{ id: number }>();
    await audit(c, 'create', 'days_off', res!.id, row);
    return c.redirect(`${PAGE}/${res!.id}?done=saved`);
  });

  admin.post('/days-off/:id{[0-9]+}', async (c) => {
    const w = await who(c);
    const old = await getRow(c.env, Number(c.req.param('id')));
    if (!old || !maySee(w, old)) return c.redirect(PAGE); // another employee's day off looks like a missing one
    if (!mayEdit(w, old)) return c.text('Only the studio owner can change this day off.', 403);
    const v = Object.fromEntries(Object.entries(await c.req.parseBody()).map(([k, x]) => [k, typeof x === 'string' ? x.trim() : ''])) as Vals;
    const isHoliday = !!old.holiday;
    const { errors, row } = validate(v, w, isHoliday, await choices(c.env));
    if (isHoliday) row.name = old.name; // holidays keep their name
    if (Object.keys(errors).length) return formPage(c, { row: old, vals: v, errors }, 400);
    // staff rows stay with the same employee when a staff member edits (validate already forces their own id)
    await c.env.DB.prepare(
      'UPDATE days_off SET scope = ?, staff_id = ?, service_id = ?, name = ?, repeats = ?, start_date = ?, end_date = ?, until_date = ?, start_time = ?, end_time = ?, enabled = ? WHERE id = ?',
    ).bind(row.scope, row.staff_id, row.service_id, row.name, row.repeats, row.start_date, row.end_date, row.until_date, row.start_time, row.end_time, isHoliday ? row.enabled : old.enabled, old.id).run();
    await audit(c, 'update', 'days_off', old.id, row);
    return c.redirect(`${PAGE}/${old.id}?done=saved`);
  });

  admin.post('/days-off/:id{[0-9]+}/toggle', async (c) => {
    const w = await who(c);
    if (!w.owner) return c.text('Only the studio owner can switch holidays on or off.', 403);
    const old = await getRow(c.env, Number(c.req.param('id')));
    if (!old?.holiday) return c.redirect(`${PAGE}?view=holidays`);
    const on = old.enabled ? 0 : 1;
    await c.env.DB.prepare('UPDATE days_off SET enabled = ? WHERE id = ?').bind(on, old.id).run();
    await audit(c, on ? 'enable' : 'disable', 'days_off', old.id, { holiday: old.holiday });
    return c.redirect(`${PAGE}?view=holidays&done=${on ? 'on' : 'off'}`);
  });

  admin.post('/days-off/:id{[0-9]+}/delete', async (c) => {
    const w = await who(c);
    const old = await getRow(c.env, Number(c.req.param('id')));
    if (!old || !maySee(w, old)) return c.redirect(PAGE);
    if (old.holiday) return c.text('Ready-made holidays cannot be deleted — switch them off instead.', 400);
    if (!mayEdit(w, old)) return c.text('Only the studio owner can delete this day off.', 403);
    await c.env.DB.prepare('DELETE FROM days_off WHERE id = ?').bind(old.id).run();
    await audit(c, 'delete', 'days_off', old.id, { name: old.name, scope: old.scope, start_date: old.start_date, repeats: old.repeats });
    return c.redirect(`${PAGE}?done=deleted`);
  });
}

