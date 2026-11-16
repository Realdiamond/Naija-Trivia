import type { Env } from '../env';
import { todayIn } from '../lib/format';

export type Shortcut = {
  id: number; slug: string; heading: string; detail: string; button_label: string; target_url: string;
  starts_on: string | null; ends_on: string | null; sort: number; visible: number;
  ad_visits: number; book_clicks: number; updated_at: string; image_id: number | null;
};

const COLS = 'id, slug, heading, detail, button_label, target_url, starts_on, ends_on, sort, visible, ad_visits, book_clicks, updated_at, image_id';

export type ShortcutStatus = 'showing' | 'scheduled' | 'ended' | 'hidden';

export function shortcutStatus(s: Shortcut, today: string): ShortcutStatus {
  if (!s.visible) return 'hidden';
  if (s.starts_on && s.starts_on > today) return 'scheduled';
  if (s.ends_on && s.ends_on < today) return 'ended';
  return 'showing';
}

export async function listShortcuts(env: Env): Promise<Shortcut[]> {
  const { results } = await env.DB.prepare(`SELECT ${COLS} FROM shortcuts ORDER BY sort, id`).all<Shortcut>();
  return results;
}

/** Shortcuts to show on the homepage today. The one an ad pointed to (if any) comes first. */
export async function activeShortcuts(env: Env, pinnedSlug?: string): Promise<{ list: Shortcut[]; pinned: string | null }> {
  const today = todayIn(env.TIMEZONE);
  const { results } = await env.DB.prepare(
    `SELECT ${COLS} FROM shortcuts
      WHERE visible = 1 AND (starts_on IS NULL OR starts_on <= ?) AND (ends_on IS NULL OR ends_on >= ?)
      ORDER BY sort, id`,
  ).bind(today, today).all<Shortcut>();
  const slug = pinnedSlug?.toLowerCase();
  const i = slug ? results.findIndex((s) => s.slug === slug) : -1;
  if (i > 0) results.unshift(...results.splice(i, 1));
  return { list: results, pinned: i >= 0 ? slug! : null };
}

export async function getShortcut(env: Env, id: number) {
  return env.DB.prepare(`SELECT ${COLS} FROM shortcuts WHERE id = ?`).bind(id).first<Shortcut>();
}

export async function getShortcutBySlug(env: Env, slug: string) {
  return env.DB.prepare(`SELECT ${COLS} FROM shortcuts WHERE slug = ?`).bind(slug).first<Shortcut>();
}

export async function countVisit(env: Env, id: number, field: 'ad_visits' | 'book_clicks') {
  await env.DB.prepare(`UPDATE shortcuts SET ${field} = ${field} + 1 WHERE id = ?`).bind(id).run();
}

export type ShortcutInput = {
  slug: string; heading: string; detail: string; button_label: string; target_url: string;
  starts_on: string | null; ends_on: string | null; visible: number; image_id: number | null;
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Validates form input; returns field errors keyed by field name. */
export function validateShortcut(form: Record<string, unknown>): { value: ShortcutInput; errors: Record<string, string> } {
  const str = (k: string) => (typeof form[k] === 'string' ? (form[k] as string).trim() : '');
  const value: ShortcutInput = {
    slug: str('slug').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, ''),
    heading: str('heading'),
    detail: str('detail'),
    button_label: str('button_label') || 'Book now',
    target_url: str('target_url'),
    starts_on: str('starts_on') || null,
    ends_on: str('ends_on') || null,
    visible: form.visible === 'on' || form.visible === '1' ? 1 : 0,
    image_id: /^\d+$/.test(str('image_id')) ? Number(str('image_id')) : null,
  };
  const errors: Record<string, string> = {};
  if (!value.heading) errors.heading = 'Write the text people will see.';
  else if (value.heading.length > 80) errors.heading = 'Keep it under 80 characters.';
  if (value.detail.length > 140) errors.detail = 'Keep it under 140 characters.';
  if (value.button_label.length > 30) errors.button_label = 'Keep it under 30 characters.';
  if (value.slug.length < 2 || value.slug.length > 40 || !/^[a-z0-9]/.test(value.slug)) errors.slug = 'Use 2–40 letters, numbers or dashes, e.g. spring-wheel.';
  const t = value.target_url;
  if (!t) errors.target_url = 'Choose where the button should go.';
  else if (!((t.startsWith('/') && !t.startsWith('//')) || /^https:\/\/[^\s]+$/.test(t))) errors.target_url = 'Use a page on this site (starting with /) or a full https:// link.';
  if (value.starts_on && !DATE.test(value.starts_on)) errors.starts_on = 'Pick a date.';
  if (value.ends_on && !DATE.test(value.ends_on)) errors.ends_on = 'Pick a date.';
  if (value.starts_on && value.ends_on && value.ends_on < value.starts_on) errors.ends_on = 'The end date is before the start date.';
  return { value, errors };
}

export async function saveShortcut(env: Env, id: number | null, v: ShortcutInput): Promise<{ id: number } | { slugTaken: true }> {
  const clash = await env.DB.prepare('SELECT id FROM shortcuts WHERE slug = ? AND id IS NOT ?').bind(v.slug, id).first();
  if (clash) return { slugTaken: true };
  if (id) {
    await env.DB.prepare(
      `UPDATE shortcuts SET slug=?, heading=?, detail=?, button_label=?, target_url=?, starts_on=?, ends_on=?, visible=?, image_id=?,
              updated_at=strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id=?`,
    ).bind(v.slug, v.heading, v.detail, v.button_label, v.target_url, v.starts_on, v.ends_on, v.visible, v.image_id, id).run();
    return { id };
  }
  const row = await env.DB.prepare(
    `INSERT INTO shortcuts (slug, heading, detail, button_label, target_url, starts_on, ends_on, visible, image_id, sort)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, (SELECT COALESCE(MAX(sort), -1) + 1 FROM shortcuts)) RETURNING id`,
  ).bind(v.slug, v.heading, v.detail, v.button_label, v.target_url, v.starts_on, v.ends_on, v.visible, v.image_id).first<{ id: number }>();
  return { id: row!.id };
}

export async function deleteShortcut(env: Env, id: number) {
  await env.DB.prepare('DELETE FROM shortcuts WHERE id = ?').bind(id).run();
}

/** Swap with the neighbour above/below, then renumber 0..n so sort stays tidy. */
export async function moveShortcut(env: Env, id: number, dir: 'up' | 'down') {
  const all = await listShortcuts(env);
  const i = all.findIndex((s) => s.id === id);
  const j = dir === 'up' ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= all.length) return;
  [all[i], all[j]] = [all[j], all[i]];
  await env.DB.batch(all.map((s, n) => env.DB.prepare('UPDATE shortcuts SET sort = ? WHERE id = ?').bind(n, s.id)));
}

/** Pages offered in the "where does the button go" picker. */
export async function linkChoices(env: Env): Promise<{ label: string; url: string }[]> {
  const fixed = [
    { label: '6-week wheel throwing classes', url: '/classes/wheel-throwing' },
    { label: 'Intermediate wheel throwing', url: '/classes/wheel-throwing-intermediate' },
    { label: 'Hand building class', url: '/classes/hand-building' },
    { label: 'Homepage — 6-week start dates', url: '/#upcoming' },
    { label: 'All classes', url: '/classes' },
    { label: 'Open studio', url: '/open-studio' },
    { label: 'Events & workshops', url: '/events' },
    { label: 'Gift cards', url: '/gift-cards' },
    { label: 'Glaze Research Lab', url: '/glaze-lab' },
    { label: 'Contact', url: '/contact' },
  ];
  const { results } = await env.DB.prepare(
    `SELECT name AS label, '/' || page_slug AS url FROM services WHERE live = 1 AND page_slug IS NOT NULL AND kind <> 'six_week'
     UNION SELECT name, '/' || page_slug FROM events WHERE live = 1 AND page_slug IS NOT NULL ORDER BY 1`,
  ).all<{ label: string; url: string }>();
  const seen = new Set(fixed.map((f) => f.url));
  return [...fixed, ...results.filter((r) => !seen.has(r.url) && seen.add(r.url))];
}

/** For shortcuts that point at a class or event page: the next start date and seats left, shown on the card. */
export async function nextDates(env: Env, list: Shortcut[]): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  const today = todayIn(env.TIMEZONE);
  for (const s of list) {
    const page = s.target_url.replace(/^\/|[#?].*$/g, '').replace(/\/$/, '');
    if (!page) continue;
    const row = await env.DB.prepare(
      `SELECT c.start_date, c.start_time, c.capacity,
              COALESCE((SELECT SUM(seats) FROM bookings b WHERE b.cohort_id = c.id AND b.status IN ('held','confirmed','attended')),0) booked
         FROM cohorts c JOIN services sv ON sv.id = c.service_id
        WHERE sv.page_slug = ? AND sv.live = 1 AND c.start_date >= ? AND c.status = 'open'
        ORDER BY c.start_date, c.start_time LIMIT 1`,
    ).bind(page, today).first<{ start_date: string; start_time: string; capacity: number; booked: number }>();
    if (!row) continue;
    const left = row.capacity - row.booked;
    const d = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(`${row.start_date}T12:00:00Z`));
    out.set(s.id, `Next start ${d}${left > 0 && left <= 3 ? ` · ${left} left` : ''}`);
  }
  return out;
}

export async function mediaChoices(env: Env) {
  const { results } = await env.DB.prepare(
    `SELECT id, COALESCE(thumb_key, r2_key) k FROM media WHERE content_type = 'image/webp' AND (r2_key LIKE '2026/%' OR r2_key LIKE '2025/%') ORDER BY id DESC LIMIT 80`,
  ).all<{ id: number; k: string }>();
  return results;
}
