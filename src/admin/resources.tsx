// Admin sections built on the generic list/add/edit screens.
import type { Env } from '../env';
import { addDays, formatDate, formatTime, money, prettyPhone, todayIn } from '../lib/format';
import { Pill } from './shell';
import { slugify, type Field, type Option, type Resource } from './crud';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const d = (ymd?: string | null) => (ymd ? formatDate(ymd, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : '—');
const t = (hhmm?: string | null) => (hhmm ? formatTime(hhmm) : '—');
const like = (q: string) => `%${q.replace(/[%_]/g, '')}%`;
/** first day of this month, YYYY-MM-DD (customers.created_at is ISO, so a plain string compare works) */
const firstOfMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`; };

async function all<T>(env: Env, sql: string, ...binds: unknown[]) {
  return (await env.DB.prepare(sql).bind(...binds).all<T>()).results;
}
async function count(env: Env, sql: string, ...binds: unknown[]) {
  return (await env.DB.prepare(sql).bind(...binds).first<{ n: number }>())?.n ?? 0;
}

const serviceOptions = (kinds?: string[]) => async (env: Env): Promise<Option[]> =>
  (await all<{ id: number; name: string }>(env, `SELECT id, name FROM services WHERE live = 1 ${kinds ? `AND kind IN (${kinds.map((k) => `'${k}'`).join(',')})` : ''} ORDER BY sort`)).map((s) => ({ value: s.id, label: s.name }));
const staffOptions = async (env: Env): Promise<Option[]> => (await all<{ id: number; name: string }>(env, 'SELECT id, name FROM staff WHERE active = 1 ORDER BY id')).map((s) => ({ value: s.id, label: s.name }));
const eventOptions = async (env: Env): Promise<Option[]> => (await all<{ id: number; name: string }>(env, 'SELECT id, name FROM events ORDER BY name')).map((s) => ({ value: s.id, label: s.name }));
const weekdayOptions: Option[] = DAYS.map((x, i) => ({ value: i, label: x }));
const statusOptions: Option[] = [{ value: 'open', label: 'Open for booking' }, { value: 'closed', label: 'Closed (full / not bookable)' }, { value: 'cancelled', label: 'Cancelled' }];
const liveField = (label = 'Show on website'): Field => ({ name: 'live', label: 'Website', type: 'checkbox', help: label });

// ------------------------------------------------------------------ class start dates (cohorts)
type CohortRow = { id: number; service: string; start_date: string; start_time: string; weeks: number; capacity: number; booked: number; status: string; staff: string | null };
export const cohorts: Resource<CohortRow> = {
  key: 'cohorts', path: 'cohorts', title: 'Class start dates', singular: 'start date', table: 'cohorts', empty: 'No class start dates yet. Add one when a new class session is planned.', canCreate: true, canDelete: true,
  searchPlaceholder: 'Search classes',
  intro: <p>Each row is one run of a class. A 6-week class repeats every 7 days from the start date. These rows feed the homepage and class pages.</p>,
  filters: async (env, cur) => {
    const today = todayIn(env.TIMEZONE);
    return [
      { label: 'Upcoming', key: '', count: await count(env, 'SELECT COUNT(*) n FROM cohorts WHERE start_date >= ?', today) },
      { label: 'Running or past', key: 'past', count: await count(env, 'SELECT COUNT(*) n FROM cohorts WHERE start_date < ?', today) },
      { label: 'All', key: 'all', count: await count(env, 'SELECT COUNT(*) n FROM cohorts') },
    ];
  },
  list: async (env, { q, filter, limit, offset }) => {
    const today = todayIn(env.TIMEZONE);
    const where = [filter === 'all' ? '1=1' : filter === 'past' ? 'c.start_date < ?' : 'c.start_date >= ?', 's.name LIKE ?'];
    const binds = [...(filter === 'all' ? [] : [today]), like(q)];
    const sql = `FROM cohorts c JOIN services s ON s.id = c.service_id LEFT JOIN staff st ON st.id = c.staff_id WHERE ${where.join(' AND ')}`;
    return {
      total: await count(env, `SELECT COUNT(*) n ${sql}`, ...binds),
      rows: await all<CohortRow>(env, `SELECT c.id, s.name service, c.start_date, c.start_time, c.weeks, c.capacity, c.status, st.name staff,
        COALESCE((SELECT SUM(seats) FROM bookings b WHERE b.cohort_id = c.id AND b.status IN ('held','confirmed','attended')),0) booked
        ${sql} ORDER BY c.start_date ${filter === 'past' ? 'DESC' : 'ASC'}, c.start_time LIMIT ? OFFSET ?`, ...binds, limit, offset),
    };
  },
  columns: [
    { key: 'service', label: 'Class', primary: true, render: (r) => r.service },
    { key: 'start', label: 'Starts', render: (r) => d(r.start_date) },
    { key: 'time', label: 'Time', render: (r) => t(r.start_time) },
    { key: 'weeks', label: 'Runs until', render: (r) => `${d(addDays(r.start_date, 7 * (r.weeks - 1)))} (${r.weeks} wk)` },
    { key: 'seats', label: 'Booked', render: (r) => <span class={r.booked >= r.capacity ? 'wpa-full' : ''}>{r.booked} / {r.capacity}</span> },
    { key: 'staff', label: 'Instructor', render: (r) => r.staff ?? '—' },
    { key: 'status', label: 'Status', render: (r) => <Pill tone={r.status === 'open' ? (r.booked >= r.capacity ? 'amber' : 'green') : r.status === 'closed' ? 'amber' : 'red'}>{r.status === 'open' && r.booked >= r.capacity ? 'Full' : r.status}</Pill> },
  ],
  fields: [
    { name: 'service_id', label: 'Class', type: 'select', required: true, options: serviceOptions(['six_week', 'class']) },
    { name: 'start_date', label: 'First class (week 1)', type: 'date', required: true },
    { name: 'start_time', label: 'Start time', type: 'time', required: true },
    { name: 'weeks', label: 'Number of weeks', type: 'number', required: true, min: 1, max: 52, help: '6 for the 6-week wheel classes, 1 for a single class.' },
    { name: 'capacity', label: 'Seats', type: 'number', required: true, min: 1, max: 50 },
    { name: 'staff_id', label: 'Instructor', type: 'select', options: staffOptions },
    { name: 'short_info', label: 'Short note', type: 'text', help: 'Optional, e.g. “Bring an apron”.' },
    { name: 'status', label: 'Status', type: 'select', required: true, options: statusOptions },
  ],
  defaults: { weeks: 6, capacity: 7, start_time: '18:00', status: 'open', staff_id: 1 },
};

// ------------------------------------------------------------------ classes & services
type ServiceRow = { id: number; name: string; kind: string; level: string; price_cents: number; duration_minutes: number; capacity: number; live: number; bookings: number };
const KINDS: Option[] = [
  { value: 'six_week', label: 'Multi-week class (start dates)' }, { value: 'class', label: 'Dated class (start dates)' },
  { value: 'drop_in', label: 'Drop-in / weekly times' }, { value: 'private', label: 'Private class' },
  { value: 'pass', label: 'Pass' }, { value: 'open_studio_session', label: 'Open studio session (used by packages)' },
];
export const services: Resource<ServiceRow> = {
  key: 'services', path: 'services', title: 'Classes & services', singular: 'service', table: 'services', empty: 'No classes or services yet.', canCreate: true, canDelete: true,
  searchPlaceholder: 'Search services',
  filters: async (env) => [
    { label: 'On website', key: '', count: await count(env, 'SELECT COUNT(*) n FROM services WHERE live = 1') },
    { label: 'Hidden', key: 'hidden', count: await count(env, 'SELECT COUNT(*) n FROM services WHERE live = 0') },
  ],
  list: async (env, { q, filter, limit, offset }) => {
    const where = `live = ${filter === 'hidden' ? 0 : 1} AND name LIKE ?`;
    return {
      total: await count(env, `SELECT COUNT(*) n FROM services WHERE ${where}`, like(q)),
      rows: await all<ServiceRow>(env, `SELECT id, name, kind, level, price_cents, duration_minutes, capacity, live,
        (SELECT COUNT(*) FROM bookings b WHERE b.service_id = services.id) bookings FROM services WHERE ${where} ORDER BY sort, id LIMIT ? OFFSET ?`, like(q), limit, offset),
    };
  },
  columns: [
    { key: 'name', label: 'Service', primary: true, render: (r) => r.name },
    { key: 'kind', label: 'Type', render: (r) => KINDS.find((k) => k.value === r.kind)?.label.replace(/ \(.*\)/, '') ?? r.kind },
    { key: 'level', label: 'Level', render: (r) => r.level || '—' },
    { key: 'duration', label: 'Duration', render: (r) => `${Math.floor(r.duration_minutes / 60)}h ${r.duration_minutes % 60 ? `${r.duration_minutes % 60}min` : ''}` },
    { key: 'capacity', label: 'Capacity', render: (r) => r.capacity },
    { key: 'price', label: 'Price', render: (r) => `${money(r.price_cents)} +GST` },
  ],
  fields: [
    { name: 'name', label: 'Name', type: 'text', required: true },
    { name: 'kind', label: 'Type', type: 'select', required: true, options: KINDS },
    { name: 'category', label: 'Category', type: 'text' },
    { name: 'level', label: 'Level', type: 'text', help: 'e.g. Beginner, Intermediate, All levels.' },
    { name: 'price_cents', label: 'Price (CA$, before GST)', type: 'money', required: true },
    { name: 'deposit_percent', label: 'Deposit', type: 'percent', help: '0 = pay in full. 40 = 40% deposit at booking.' },
    { name: 'duration_minutes', label: 'Duration (minutes)', type: 'number', required: true, min: 15, max: 720 },
    { name: 'capacity', label: 'Capacity (people)', type: 'number', required: true, min: 1, max: 100 },
    { name: 'description', label: 'Short description', type: 'textarea', rows: 3 },
    liveField('Show on the website and allow booking'),
  ],
  defaults: { kind: 'drop_in', deposit_percent: 0, duration_minutes: 150, capacity: 7, live: 1 },
  onInsert: (v) => ({ slug: `${slugify(String(v.name))}-${Date.now().toString(36).slice(-4)}`, sort: 99 }),
};

// ------------------------------------------------------------------ weekly times (availability)
type AvailRow = { id: number; service: string; staff: string | null; weekday: number; start_time: string; end_time: string };
export const availability: Resource<AvailRow> = {
  key: 'availability', path: 'availability', title: 'Weekly times', singular: 'weekly time', table: 'availability', empty: 'No weekly times yet. Add the days and hours people can book.', canCreate: true, canDelete: true,
  searchPlaceholder: 'Search services',
  intro: <p>When drop-in, kids, paint-your-own, private classes and open studio sessions can be booked each week.</p>,
  list: async (env, { q, limit, offset }) => {
    const sql = 'FROM availability a JOIN services s ON s.id = a.service_id LEFT JOIN staff st ON st.id = a.staff_id WHERE s.name LIKE ?';
    return {
      total: await count(env, `SELECT COUNT(*) n ${sql}`, like(q)),
      rows: await all<AvailRow>(env, `SELECT a.id, s.name service, st.name staff, a.weekday, a.start_time, a.end_time ${sql}
        ORDER BY s.sort, CASE a.weekday WHEN 0 THEN 7 ELSE a.weekday END, a.start_time LIMIT ? OFFSET ?`, like(q), limit, offset),
    };
  },
  columns: [
    { key: 'service', label: 'Service', primary: true, render: (r) => r.service },
    { key: 'day', label: 'Day', render: (r) => DAYS[r.weekday] },
    { key: 'time', label: 'Time', render: (r) => `${t(r.start_time)} – ${t(r.end_time)}` },
    { key: 'staff', label: 'Staff', render: (r) => r.staff ?? '—' },
  ],
  fields: [
    { name: 'service_id', label: 'Service', type: 'select', required: true, options: serviceOptions() },
    { name: 'weekday', label: 'Day', type: 'select', required: true, options: weekdayOptions },
    { name: 'start_time', label: 'From', type: 'time', required: true },
    { name: 'end_time', label: 'Until', type: 'time', required: true },
    { name: 'staff_id', label: 'Staff', type: 'select', options: staffOptions },
  ],
  validate: (v): Record<string, string> => (v.start_time && v.end_time && String(v.end_time) <= String(v.start_time) ? { end_time: 'Must be after the start time.' } : {}),
  defaults: { weekday: 1, start_time: '18:00', end_time: '20:00', staff_id: 1 },
};

// ------------------------------------------------------------------ open studio packages
type PackageRow = { id: number; name: string; price_cents: number; sessions: number; sessions_within_days: number | null; shelf_days_after_last: number | null; expires_after_days: number | null; live: number };
export const packages: Resource<PackageRow> = {
  key: 'packages', path: 'packages', title: 'Open studio packages', singular: 'package', table: 'packages', empty: 'No open studio packages yet.', canCreate: true, canDelete: true,
  intro: <p>Prices and rules for open studio. The 4-hour packages use the “second session within” window for both morning and evening. Add a package to offer a new option — for example an evening Access package. A package books into one open studio session, so add that session (Classes &amp; services → Open studio session) and its weekly times first if it does not exist yet.</p>,
  list: async (env, { limit, offset }) => ({
    total: await count(env, 'SELECT COUNT(*) n FROM packages'),
    rows: await all<PackageRow>(env, 'SELECT id, name, price_cents, sessions, sessions_within_days, shelf_days_after_last, expires_after_days, live FROM packages ORDER BY sort LIMIT ? OFFSET ?', limit, offset),
  }),
  columns: [
    { key: 'name', label: 'Package', primary: true, render: (r) => r.name },
    { key: 'price', label: 'Price', render: (r) => `${money(r.price_cents)} +GST` },
    { key: 'sessions', label: 'Sessions', render: (r) => r.sessions },
    { key: 'window', label: 'Use within', render: (r) => (r.sessions_within_days ? `${r.sessions_within_days} days of 1st` : r.expires_after_days ? `${r.expires_after_days} days of purchase` : '—') },
    { key: 'shelf', label: 'Shelf', render: (r) => (r.shelf_days_after_last ? `${r.shelf_days_after_last} days` : '—') },
    { key: 'live', label: 'Website', render: (r) => <Pill tone={r.live ? 'green' : 'grey'}>{r.live ? 'Shown' : 'Hidden'}</Pill> },
  ],
  fields: [
    { name: 'name', label: 'Name', type: 'text', required: true },
    { name: 'line', label: 'Line', type: 'select', required: true, options: [{ value: 'practice', label: 'Practice' }, { value: 'create', label: 'Create' }, { value: 'access', label: 'Access' }] },
    { name: 'time_of_day', label: 'Time of day', type: 'select', required: true, options: [{ value: 'morning', label: 'Morning' }, { value: 'evening', label: 'Evening' }] },
    { name: 'hours', label: 'Hours (total)', type: 'number', required: true, min: 1, max: 100, help: 'Access is 4 hours per day, so 2 days = 8 hours. Practice / Create is 2 or 4 hours.' },
    { name: 'sessions', label: 'Sessions (days for Access)', type: 'number', required: true, min: 1, max: 30, help: 'How many sessions the package buys. For Access this is days.' },
    { name: 'session_service_id', label: 'Books into', type: 'select', required: true, options: serviceOptions(['open_studio_session']), help: 'Which open studio session these hours book into.' },
    { name: 'price_cents', label: 'Price (CA$, before GST)', type: 'money', required: true },
    { name: 'sessions_within_days', label: 'Second session within (days)', type: 'number', min: 1, max: 365, help: 'For 4-hour packages: all sessions must be used within this many days of the first.' },
    { name: 'expires_after_days', label: 'Expires after purchase (days)', type: 'number', min: 1, max: 365 },
    { name: 'shelf_days_after_last', label: 'Shelf storage (days after last session)', type: 'number', min: 0, max: 60 },
    { name: 'description', label: 'Description', type: 'textarea', rows: 3 },
    liveField(),
  ],
  defaults: { line: 'practice', time_of_day: 'morning', hours: 2, sessions: 1, live: 1 },
  onInsert: (v) => ({ slug: `${slugify(String(v.name))}-${Date.now().toString(36).slice(-4)}`, sort: 99 }),
};

// ------------------------------------------------------------------ events & event dates
type EventRow = { id: number; name: string; price_cents: number; deposit_percent: number; capacity: number; recurrence: string | null; recurrence_weekday: number | null; recurrence_time: string | null; live: number; upcoming: number };
export const events: Resource<EventRow> = {
  key: 'events', path: 'events', title: 'Events', singular: 'event', table: 'events', empty: 'No events yet.', canCreate: true, canDelete: true,
  searchPlaceholder: 'Search events',
  list: async (env, { q, limit, offset }) => ({
    total: await count(env, 'SELECT COUNT(*) n FROM events WHERE name LIKE ?', like(q)),
    rows: await all<EventRow>(env, `SELECT id, name, price_cents, deposit_percent, capacity, recurrence, recurrence_weekday, recurrence_time, live,
      (SELECT COUNT(*) FROM event_occurrences o WHERE o.event_id = events.id AND o.date >= ?) upcoming
      FROM events WHERE name LIKE ? ORDER BY family, name LIMIT ? OFFSET ?`, todayIn(env.TIMEZONE), like(q), limit, offset),
  }),
  columns: [
    { key: 'name', label: 'Event', primary: true, render: (r) => r.name },
    { key: 'when', label: 'Repeats', render: (r) => (r.recurrence === 'weekly' && r.recurrence_weekday != null ? `${DAYS[r.recurrence_weekday]}s ${t(r.recurrence_time)}` : r.recurrence === 'monthly' ? `Monthly ${t(r.recurrence_time)}` : 'Single dates') },
    { key: 'price', label: 'Price / person', render: (r) => `${money(r.price_cents)} +GST` },
    { key: 'deposit', label: 'Deposit', render: (r) => (r.deposit_percent ? `${r.deposit_percent}%` : '—') },
    { key: 'cap', label: 'Capacity', render: (r) => r.capacity },
    { key: 'dates', label: 'Upcoming dates', render: (r) => r.upcoming },
    { key: 'live', label: 'Status', render: (r) => <Pill tone={r.live ? 'green' : 'grey'}>{r.live ? 'Open' : 'Hidden'}</Pill> },
  ],
  fields: [
    { name: 'name', label: 'Name', type: 'text', required: true },
    { name: 'family', label: 'Group', type: 'select', required: true, options: [{ value: 'birthday', label: 'Birthday party' }, { value: 'workshop', label: 'Workshop' }, { value: 'glaze_lab', label: 'Glaze Research Lab' }, { value: 'group', label: 'Group event' }] },
    { name: 'price_cents', label: 'Price per person (CA$, before GST)', type: 'money', required: true },
    { name: 'deposit_percent', label: 'Deposit', type: 'percent', help: '40 = customers pay 40% when booking.' },
    { name: 'capacity', label: 'Capacity (guests)', type: 'number', required: true, min: 1, max: 200 },
    { name: 'duration_minutes', label: 'Duration (minutes)', type: 'number', required: true, min: 15, max: 720 },
    { name: 'recurrence', label: 'Repeats', type: 'select', options: [{ value: 'weekly', label: 'Every week' }, { value: 'monthly', label: 'Every month' }] },
    { name: 'recurrence_weekday', label: 'Day', type: 'select', options: weekdayOptions },
    { name: 'recurrence_time', label: 'Time', type: 'time' },
    { name: 'staff_id', label: 'Organizer', type: 'select', options: staffOptions },
    { name: 'description', label: 'Short description', type: 'textarea', rows: 3 },
    { name: 'waitlist', label: 'Waiting list', type: 'checkbox', help: 'Let people join a waiting list when full' },
    liveField('Show on the website and allow booking'),
  ],
  defaults: { family: 'workshop', capacity: 10, duration_minutes: 150, deposit_percent: 0, live: 1, waitlist: 1, staff_id: 1 },
  onInsert: (v) => ({ slug: `${slugify(String(v.name))}-${Date.now().toString(36).slice(-4)}` }),
};

type OccRow = { id: number; event: string; date: string; start_time: string; capacity: number; booked: number; status: string };
export const occurrences: Resource<OccRow> = {
  key: 'occurrences', path: 'occurrences', title: 'Event dates', singular: 'event date', table: 'event_occurrences', empty: 'No event dates yet. Add a date so people can book an event.', canCreate: true, canDelete: true,
  searchPlaceholder: 'Search events',
  intro: <p>Add the actual dates people can book (for example a Nerikomi workshop on Dec 6). Weekly birthday sessions can also be added here one by one.</p>,
  filters: async (env) => [
    { label: 'Upcoming', key: '', count: await count(env, 'SELECT COUNT(*) n FROM event_occurrences WHERE date >= ?', todayIn(env.TIMEZONE)) },
    { label: 'Past', key: 'past', count: await count(env, 'SELECT COUNT(*) n FROM event_occurrences WHERE date < ?', todayIn(env.TIMEZONE)) },
  ],
  list: async (env, { q, filter, limit, offset }) => {
    const sql = `FROM event_occurrences o JOIN events e ON e.id = o.event_id WHERE o.date ${filter === 'past' ? '<' : '>='} ? AND e.name LIKE ?`;
    const binds = [todayIn(env.TIMEZONE), like(q)];
    return {
      total: await count(env, `SELECT COUNT(*) n ${sql}`, ...binds),
      rows: await all<OccRow>(env, `SELECT o.id, e.name event, o.date, o.start_time, o.capacity, o.status,
        COALESCE((SELECT SUM(seats) FROM bookings b WHERE b.event_occurrence_id = o.id AND b.status IN ('held','confirmed','attended')),0) booked
        ${sql} ORDER BY o.date ${filter === 'past' ? 'DESC' : 'ASC'}, o.start_time LIMIT ? OFFSET ?`, ...binds, limit, offset),
    };
  },
  columns: [
    { key: 'event', label: 'Event', primary: true, render: (r) => r.event },
    { key: 'date', label: 'Date & time', render: (r) => `${d(r.date)} at ${t(r.start_time)}` },
    { key: 'booked', label: 'Booked', render: (r) => `${r.booked} / ${r.capacity}` },
    { key: 'status', label: 'Status', render: (r) => <Pill tone={r.status === 'open' ? 'green' : r.status === 'closed' ? 'amber' : 'red'}>{r.status}</Pill> },
  ],
  fields: [
    { name: 'event_id', label: 'Event', type: 'select', required: true, options: eventOptions },
    { name: 'date', label: 'Date', type: 'date', required: true },
    { name: 'start_time', label: 'Start time', type: 'time', required: true },
    { name: 'capacity', label: 'Places', type: 'number', required: true, min: 1, max: 200 },
    { name: 'status', label: 'Status', type: 'select', required: true, options: statusOptions },
  ],
  defaults: { start_time: '14:00', capacity: 10, status: 'open' },
};

// ------------------------------------------------------------------ customers
type CustomerRow = { id: number; name: string; email: string; phone: string | null; bookings: number; last: string | null; created_at: string };
export const customers: Resource<CustomerRow> = {
  key: 'customers', path: 'customers', title: 'Customers', singular: 'customer', table: 'customers', empty: 'No customers yet. They appear here when someone books.', canCreate: true, canDelete: true,
  searchPlaceholder: 'Search name, email or phone',
  filters: async (env) => {
    const month = firstOfMonth();
    const [all, booked, fresh] = await Promise.all([
      count(env, 'SELECT COUNT(*) n FROM customers'),
      count(env, 'SELECT COUNT(*) n FROM customers WHERE (SELECT COUNT(*) FROM bookings WHERE customer_id = customers.id) > 0'),
      count(env, 'SELECT COUNT(*) n FROM customers WHERE created_at >= ?', month),
    ]);
    return [
      { label: 'All', key: '', count: all },
      { label: 'With bookings', key: 'booked', count: booked },
      { label: 'No bookings yet', key: 'no-bookings', count: all - booked },
      { label: 'New this month', key: 'new', count: fresh },
    ];
  },
  exportHref: (q, filter) => {
    const p = new URLSearchParams();
    if (q) p.set('q', q);
    if (filter) p.set('filter', filter);
    const s = p.toString();
    return `/admin/customers/export${s ? `?${s}` : ''}`;
  },
  list: async (env, { q, filter, limit, offset }) => {
    const month = firstOfMonth();
    const extra = filter === 'booked' ? 'AND (SELECT COUNT(*) FROM bookings WHERE customer_id = customers.id) > 0'
      : filter === 'no-bookings' ? 'AND (SELECT COUNT(*) FROM bookings WHERE customer_id = customers.id) = 0'
      : filter === 'new' ? 'AND created_at >= ?' : '';
    const w = `WHERE (name LIKE ? OR email LIKE ? OR phone LIKE ?) ${extra}`;
    const b = [like(q), like(q), like(q), ...(filter === 'new' ? [month] : [])];
    return {
      total: await count(env, `SELECT COUNT(*) n FROM customers ${w}`, ...b),
      rows: await all<CustomerRow>(env, `SELECT id, name, email, phone, created_at, (SELECT COUNT(*) FROM bookings WHERE customer_id = customers.id) bookings,
        (SELECT MAX(date) FROM bookings WHERE customer_id = customers.id) last FROM customers ${w} ORDER BY name LIMIT ? OFFSET ?`, ...b, limit, offset),
    };
  },
  columns: [
    { key: 'name', label: 'Name', primary: true, render: (r) => r.name },
    { key: 'email', label: 'Email', render: (r) => <a href={`mailto:${r.email}`}>{r.email}</a> },
    { key: 'phone', label: 'Phone', render: (r) => prettyPhone(r.phone) || '—' },
    { key: 'bookings', label: 'Bookings', render: (r) => r.bookings },
    { key: 'last', label: 'Last booking', render: (r) => d(r.last) },
  ],
  fields: [
    { name: 'name', label: 'Name', type: 'text', required: true },
    { name: 'email', label: 'Email', type: 'email', required: true },
    { name: 'phone', label: 'Phone', type: 'tel', nullable: true },
    { name: 'notes', label: 'Private notes', type: 'textarea', rows: 4, help: 'Only you can see these.' },
  ],
  side: async (c, id) => {
    const env: Env = c.env;
    const cu = await env.DB.prepare('SELECT name, email, phone FROM customers WHERE id = ?').bind(id).first<{ name: string; email: string; phone: string | null }>();
    if (!cu) return null;
    // names and phones typed on this customer's paid bookings that are not the saved ones (booked for a friend, a new
    // name, a new number). The saved details only change when the studio presses "Use these details".
    const { results } = await env.DB.prepare(
      `SELECT contact_name name, contact_phone phone, COUNT(*) n, MAX(created_at) last FROM orders
        WHERE customer_id = ? AND contact_name IS NOT NULL AND status IN ('paid','part_paid','part_refunded','refunded')
        GROUP BY contact_name, contact_phone ORDER BY MAX(created_at) DESC LIMIT 10`).bind(id).all<{ name: string; phone: string | null; n: number; last: string }>();
    const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
    const other = results.filter((o) => !same(o.name, cu.name) || (!!o.phone && o.phone !== cu.phone));
    return (
      <>
        {other.length > 0 && (
          <div class="wpa-box wpa-also"><h2 class="wpa-box-h">Also booked as</h2><div class="wpa-box-in">
            <p class="wpa-muted">Details typed on this customer’s bookings that differ from the saved ones. They may have booked for a friend, so nothing changes unless you choose.</p>
            <ul class="wpa-also-list">
              {other.map((o) => (
                <li>
                  <span><strong>{o.name}</strong>{o.phone && <> · {prettyPhone(o.phone)}</>}<small>{o.n} booking{o.n === 1 ? '' : 's'}, last on {d(o.last.slice(0, 10))}</small></span>
                  <form method="post" action={`/admin/customers/${id}/use-details`}><input type="hidden" name="name" value={o.name} /><input type="hidden" name="phone" value={o.phone ?? ''} /><button class="wpa-btn-small">Use these details</button></form>
                </li>
              ))}
            </ul>
          </div></div>
        )}
        {c.get('admin').role === 'owner' && <div class="wpa-box"><h2 class="wpa-box-h">Site log</h2><div class="wpa-box-in"><p>See everything that happened for this customer: bookings, payments, emails and any problems.</p><p><a class="wpa-btn-small" href={`/admin/site-log?q=${encodeURIComponent(cu.email)}`}>Open the site log</a></p></div></div>}
      </>
    );
  },
};

// ------------------------------------------------------------------ finance
type PaymentRow = { id: number; created_at: string; customer: string; amount_cents: number; provider: string; status: string; refunded_cents: number };
export const payments: Resource<PaymentRow> = {
  key: 'payments', path: 'payments', title: 'Payments', singular: 'payment', table: 'payments',
  intro: <p>Every payment from the website (cards, Apple Pay and Google Pay through Square, and gift cards). Refund a card payment with its Refund button.</p>,
  empty: 'No payments yet.',
  list: async (env, { limit, offset }) => ({
    total: await count(env, 'SELECT COUNT(*) n FROM payments'),
    rows: await all<PaymentRow>(env, `SELECT p.id, p.created_at, c.name customer, p.amount_cents, p.provider, p.status, p.refunded_cents FROM payments p
      JOIN orders o ON o.id = p.order_id JOIN customers c ON c.id = o.customer_id ORDER BY p.created_at DESC LIMIT ? OFFSET ?`, limit, offset),
  }),
  columns: [
    { key: 'date', label: 'Date', primary: true, render: (r) => r.created_at.slice(0, 10) },
    { key: 'customer', label: 'Customer', render: (r) => r.customer },
    { key: 'amount', label: 'Amount', render: (r) => money(r.amount_cents) },
    { key: 'method', label: 'Method', render: (r) => r.provider },
    { key: 'refunded', label: 'Refunded', render: (r) => (r.refunded_cents ? money(r.refunded_cents) : '—') },
    { key: 'status', label: 'Status', render: (r) => <Pill tone={r.status === 'completed' ? 'green' : r.status === 'failed' ? 'red' : 'amber'}>{r.status.replace('_', ' ')}</Pill> },
    { key: 'act', label: '', render: (r) => (r.provider === 'square' && r.refunded_cents < r.amount_cents ? <a class="wpa-btn-small" href={`/admin/payments/${r.id}/refund`}>Refund…</a> : null) },
  ],
};

type GiftRow = { id: number; code: string; kind: string; recipient_email: string | null; recipient_name: string | null; deliver_on: string | null; message: string | null; buyer: string | null; buyer_email: string | null; initial_cents: number; balance_cents: number; status: string; expires_at: string | null; created_at: string; printed: number; needs_activation: number; handed_to: string | null };
export const giftCards: Resource<GiftRow> = {
  key: 'gift-cards', path: 'gift-cards', title: 'Gift cards', singular: 'gift card', table: 'gift_cards',
  searchPlaceholder: 'Search code, name or email', empty: 'No gift cards yet. Existing cards are moved over on launch day.',
  filters: async (env) => {
    const by = (await all<{ status: string; n: number }>(env, 'SELECT status, COUNT(*) n FROM gift_cards GROUP BY status'));
    const n = (s: string) => by.find((x) => x.status === s)?.n ?? 0;
    return [
      { label: 'All', key: '', count: by.reduce((a, x) => a + x.n, 0) },
      { label: 'Active', key: 'active', count: n('active') }, { label: 'Used', key: 'used', count: n('used') },
      { label: 'Expired', key: 'expired', count: n('expired') }, { label: 'Disabled', key: 'void', count: n('void') },
    ];
  },
  list: async (env, { q, filter, limit, offset }) => {
    const w = `WHERE (g.code LIKE ? OR IFNULL(g.recipient_email,'') LIKE ? OR IFNULL(g.recipient_name,'') LIKE ? OR g.purchaser_customer_id IN (SELECT id FROM customers WHERE name LIKE ? OR email LIKE ?)) ${filter ? 'AND g.status = ?' : ''}`;
    const b = [like(q), like(q), like(q), like(q), like(q), ...(filter ? [filter] : [])];
    return {
      total: await count(env, `SELECT COUNT(*) n FROM gift_cards g ${w}`, ...b),
      rows: await all<GiftRow>(env, `SELECT g.id, g.code, g.kind, g.recipient_email, g.recipient_name, g.deliver_on, g.message, g.initial_cents, g.balance_cents, g.status, g.expires_at, g.created_at, g.printed, g.needs_activation, g.handed_to, cu.name buyer, cu.email buyer_email
        FROM gift_cards g LEFT JOIN customers cu ON cu.id = g.purchaser_customer_id ${w} ORDER BY g.created_at DESC LIMIT ? OFFSET ?`, ...b, limit, offset),
    };
  },
  columns: [
    { key: 'code', label: 'Gift card', primary: true, render: (r) => r.code },
    { key: 'type', label: 'Type', render: (r) => (r.printed ? <a href={`/admin/printed-cards?card=${encodeURIComponent(r.code)}`}>Printed card</a> : r.kind === 'reward' ? '6-week reward code' : r.kind === 'purchased' ? 'Purchased' : 'Manual') },
    { key: 'buyer', label: 'Bought by', render: (r) => (r.buyer ? <>{r.buyer}<br /><small class="wpa-muted">{r.buyer_email}</small></> : r.handed_to ?? '—') },
    { key: 'recipient', label: 'For', render: (r) => {
      if (!r.recipient_email) return '—';
      if (r.buyer_email && r.recipient_email.toLowerCase() === r.buyer_email.toLowerCase()) return <Pill tone="blue">Themselves</Pill>;
      return <>{r.recipient_name ?? 'Someone else'}<br /><small class="wpa-muted">{r.recipient_email}{r.deliver_on ? ` · sends ${r.deliver_on}` : ''}</small>{r.message ? <><br /><small class="wpa-muted">“{r.message.slice(0, 80)}{r.message.length > 80 ? '…' : ''}”</small></> : null}</>;
    } },
    { key: 'balance', label: 'Balance', render: (r) => <>{money(r.balance_cents)}<br /><small class="wpa-muted">of {money(r.initial_cents)}</small></> },
    { key: 'status', label: 'Status', render: (r) => (r.status === 'active' && r.needs_activation ? <Pill tone="amber">not activated</Pill> : <Pill tone={r.status === 'active' ? 'green' : r.status === 'used' ? 'grey' : 'red'}>{r.status === 'void' ? 'cancelled' : r.status}</Pill>) },
    { key: 'expires', label: 'Expires', render: (r) => (r.expires_at ? r.expires_at.slice(0, 10) : 'Never') },
  ],
  fields: [
    { name: 'status', label: 'Status', type: 'select', required: true, options: [{ value: 'active', label: 'Active' }, { value: 'used', label: 'Used' }, { value: 'expired', label: 'Expired' }, { value: 'void', label: 'Disabled' }] },
    { name: 'expires_at', label: 'Expires on', type: 'date', help: 'Leave empty: never expires (purchased cards).' },
    { name: 'recipient_email', label: 'Recipient email', type: 'email' },
  ],
};

type CouponRow = { id: number; code: string; percent_off: number | null; amount_off_cents: number | null; used: number; max_uses: number | null; expires_at: string | null; active: number };
export const coupons: Resource<CouponRow> = {
  key: 'coupons', path: 'coupons', title: 'Coupons', singular: 'coupon', table: 'coupons', canCreate: true, canDelete: true,
  searchPlaceholder: 'Search codes', empty: 'No coupons yet.',
  list: async (env, { q, limit, offset }) => ({
    total: await count(env, 'SELECT COUNT(*) n FROM coupons WHERE code LIKE ?', like(q)),
    rows: await all<CouponRow>(env, 'SELECT id, code, percent_off, amount_off_cents, used, max_uses, expires_at, active FROM coupons WHERE code LIKE ? ORDER BY id DESC LIMIT ? OFFSET ?', like(q), limit, offset),
  }),
  columns: [
    { key: 'code', label: 'Code', primary: true, render: (r) => r.code },
    { key: 'discount', label: 'Discount', render: (r) => (r.percent_off ? `${r.percent_off}%` : r.amount_off_cents ? money(r.amount_off_cents) : '—') },
    { key: 'usage', label: 'Used', render: (r) => `${r.used}${r.max_uses ? ` / ${r.max_uses}` : ''}` },
    { key: 'expires', label: 'Expires', render: (r) => (r.expires_at ? r.expires_at.slice(0, 10) : 'Never') },
    { key: 'active', label: 'Status', render: (r) => <Pill tone={r.active ? 'green' : 'grey'}>{r.active ? 'Active' : 'Off'}</Pill> },
  ],
  fields: [
    { name: 'code', label: 'Code', type: 'text', required: true, help: 'What customers type at checkout, e.g. SPRING10.' },
    { name: 'percent_off', label: 'Percent off', type: 'percent', help: 'Use either a percent or an amount, not both.' },
    { name: 'amount_off_cents', label: 'Amount off (CA$)', type: 'money' },
    { name: 'max_uses', label: 'Maximum uses', type: 'number', min: 1, help: 'Leave empty for unlimited.' },
    { name: 'starts_at', label: 'Starts', type: 'date' },
    { name: 'expires_at', label: 'Expires', type: 'date' },
    { name: 'active', label: 'Active', type: 'checkbox', help: 'Can be used at checkout' },
  ],
  defaults: { active: 1 },
  validate: (v) => {
    const e: Record<string, string> = {};
    if (v.code) v.code = String(v.code).toUpperCase().replace(/\s+/g, '');
    if ((v.percent_off == null) === (v.amount_off_cents == null)) e.percent_off = 'Fill in a percent OR an amount.';
    if (v.percent_off === 0) e.percent_off = 'Must be more than 0.';
    return e;
  },
};

// ------------------------------------------------------------------ website: marquee, portfolio
type MarqueeRow = { id: number; text: string; sort: number; visible: number };
export const marquee: Resource<MarqueeRow> = {
  key: 'marquee', path: 'marquee', title: 'Marquee items', singular: 'marquee item', table: 'marquee_items', empty: 'No marquee words yet. Add a few short phrases for the homepage strip.', canCreate: true, canDelete: true,
  intro: <p>The words that scroll across the terracotta strip on the homepage.</p>,
  list: async (env, { limit, offset }) => ({
    total: await count(env, 'SELECT COUNT(*) n FROM marquee_items'),
    rows: await all<MarqueeRow>(env, 'SELECT id, text, sort, visible FROM marquee_items ORDER BY sort, id LIMIT ? OFFSET ?', limit, offset),
  }),
  columns: [
    { key: 'text', label: 'Text', primary: true, render: (r) => r.text },
    { key: 'sort', label: 'Order', render: (r) => r.sort },
    { key: 'visible', label: 'Shown', render: (r) => <Pill tone={r.visible ? 'green' : 'grey'}>{r.visible ? 'Yes' : 'No'}</Pill> },
  ],
  fields: [
    { name: 'text', label: 'Text', type: 'text', required: true },
    { name: 'sort', label: 'Order', type: 'number', required: true, min: 0, max: 999, help: 'Lower numbers show first.' },
    { name: 'visible', label: 'Shown', type: 'checkbox', help: 'Show on the homepage' },
  ],
  defaults: { sort: 50, visible: 1 },
};

type PortfolioRow = { id: number; title: string; key: string; sort: number; visible: number };
export const portfolio: Resource<PortfolioRow> = {
  key: 'portfolio', path: 'portfolio', title: 'Portfolio', singular: 'photo', table: 'portfolio_items', empty: 'No photos in the portfolio yet. Open the Media library and press “Add to portfolio” on a photo.', canDelete: true,
  intro: <p>The photos on the website’s Portfolio page, in the order shown here. To add one, open the Media library and press “Add to portfolio” on a photo.</p>,
  topAction: { href: '/admin/media', label: 'Add photos' },
  gallery: {
    img: (r) => `/media/${r.key}`,
    title: (r) => r.title || <em class="wpa-muted">No title yet</em>,
    meta: (r) => <Pill tone={r.visible ? 'green' : 'grey'}>{r.visible ? 'Shown' : 'Hidden'}</Pill>,
  },
  list: async (env, { limit, offset }) => ({
    total: await count(env, 'SELECT COUNT(*) n FROM portfolio_items'),
    rows: await all<PortfolioRow>(env, 'SELECT p.id, p.title, COALESCE(m.thumb_key, m.r2_key) key, p.sort, p.visible FROM portfolio_items p JOIN media m ON m.id = p.media_id ORDER BY p.sort LIMIT ? OFFSET ?', limit, offset),
  }),
  columns: [
    { key: 'img', label: 'Image', width: '90px', render: (r) => <img src={`/media/${r.key}`} alt="" width="64" height="64" class="wpa-thumb" loading="lazy" /> },
    { key: 'title', label: 'Title', primary: true, render: (r) => r.title || <em class="wpa-muted">(no title)</em> },
    { key: 'sort', label: 'Order', render: (r) => r.sort },
    { key: 'visible', label: 'Shown', render: (r) => <Pill tone={r.visible ? 'green' : 'grey'}>{r.visible ? 'Yes' : 'No'}</Pill> },
  ],
  fields: [
    { name: 'title', label: 'Title', type: 'text', help: 'e.g. “Braided bowls”. Also used as the image description.' },
    { name: 'sort', label: 'Order', type: 'number', required: true, min: 0, max: 999 },
    { name: 'visible', label: 'Shown', type: 'checkbox', help: 'Show in the portfolio' },
  ],
};

// ------------------------------------------------------------------ staff & notifications
type StaffRow = { id: number; name: string; email: string | null; active: number; services: number; photo_key: string | null };
export const staff: Resource<StaffRow> = {
  key: 'staff', path: 'staff', title: 'Staff', singular: 'staff member', table: 'staff', empty: 'No staff yet.', canCreate: true,
  list: async (env, { limit, offset }) => ({
    total: await count(env, 'SELECT COUNT(*) n FROM staff'),
    rows: await all<StaffRow>(env, 'SELECT id, name, email, active, (SELECT COUNT(*) FROM service_staff WHERE staff_id = staff.id) services, (SELECT COALESCE(m.thumb_key, m.r2_key) FROM media m WHERE m.id = staff.photo_id) photo_key FROM staff ORDER BY id LIMIT ? OFFSET ?', limit, offset),
  }),
  columns: [
    { key: 'photo', label: 'Photo', render: (r) => r.photo_key ? <img src={`/media/${r.photo_key}`} alt="" width="56" height="56" class="wpa-thumb" loading="lazy" /> : '—' },
    { key: 'name', label: 'Name', primary: true, render: (r) => r.name },
    { key: 'email', label: 'Email', render: (r) => r.email ?? '—' },
    { key: 'services', label: 'Teaches', render: (r) => `${r.services} service${r.services === 1 ? '' : 's'}` },
    { key: 'active', label: 'Status', render: (r) => <Pill tone={r.active ? 'green' : 'grey'}>{r.active ? 'Active' : 'Inactive'}</Pill> },
  ],
  fields: [
    { name: 'name', label: 'Name', type: 'text', required: true },
    { name: 'email', label: 'Email', type: 'email' },
    { name: 'bio', label: 'Bio', type: 'textarea', rows: 5, help: 'Shown on class pages under “Your instructor”.' },
    { name: 'photo_id', label: 'Photo', type: 'photo', help: 'Shown on class pages under “Your instructor”. Choose a photo from the Media library.' },
    { name: 'active', label: 'Active', type: 'checkbox', help: 'Can be assigned to classes' },
  ],
  defaults: { active: 1 },
};

export const RESOURCES = [cohorts, services, availability, packages, events, occurrences, customers, payments, giftCards, coupons, marquee, portfolio, staff];
