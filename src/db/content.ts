import type { Env } from '../env';
import { todayIn } from '../lib/format';
import { allowAnalytics } from '../lib/security';
import { LABELS } from '../lib/pagedraft';

export type Media = { id: number; r2_key: string; alt: string; width: number | null; height: number | null; thumb_key?: string | null };
export type Section = { key: string; kind: string; data: any };

export type StudioSettings = {
  name: string; short_name: string; established: number; email: string; phone: string;
  address: { line1: string; city: string; region: string; country: string };
  maps_url: string; tagline: string; logo_media_id: number;
  /** Words under the logo and in the footer (editable in the visual editor). */
  brand_sub?: string; footer_text?: string;
};
export type SiteSettings = {
  studio: StudioSettings;
  social: Record<string, string>;
  tax: { name: string; percent: number };
  hours: { label: string; value: string }[];
  banner: { enabled: boolean; text: string; link_label?: string; href?: string };
  gift_cards: { amounts: number[]; custom_min?: number; custom_max?: number; printed_enabled?: boolean; printed_amounts?: number[] };
  /** Visitor statistics and Search Console (Settings → Google). Empty = off. */
  google?: { analytics_id?: string; site_verification?: string };
  /** Menu names, button words and the homepage badge (visual editor → On every page). */
  labels?: Record<string, string>;
};

export async function getSettings(env: Env): Promise<SiteSettings> {
  const { results } = await env.DB.prepare(
    "SELECT key, value FROM settings WHERE key IN ('studio','social','tax','hours','banner','gift_cards','google','labels')",
  ).all<{ key: string; value: string }>();
  const s = Object.fromEntries(results.map((r) => [r.key, JSON.parse(r.value)])) as SiteSettings;
  s.hours = (Array.isArray(s.hours) ? s.hours : []).filter((h) => h && (h.label || h.value)); // empty rows are hidden
  const ga = String(s.google?.analytics_id ?? '').trim();
  s.google = { analytics_id: /^G-[A-Z0-9]{4,20}$/.test(ga) ? ga : '', site_verification: /^[A-Za-z0-9_-]{10,120}$/.test(String(s.google?.site_verification ?? '').trim()) ? String(s.google!.site_verification).trim() : '' };
  allowAnalytics(!!s.google.analytics_id);
  const site = env.VE?.site; // an admin previewing unpublished site-wide words
  if (site) {
    s.banner = { ...s.banner, text: site.banner_text, link_label: site.banner_link_label };
    s.studio = { ...s.studio, brand_sub: site.brand_sub, footer_text: site.footer_text };
    s.labels = { ...s.labels, ...Object.fromEntries(Object.keys(LABELS).filter((k) => (site as any)[k]).map((k) => [k, (site as any)[k]])) };
  }
  return s;
}

export async function getPage(env: Env, slug: string) {
  const page = await env.DB.prepare('SELECT slug, title, meta_description, updated_at FROM pages WHERE slug = ? AND published = 1')
    .bind(slug).first<{ slug: string; title: string; meta_description: string; updated_at: string }>();
  if (!page) return null;
  const draft = env.VE?.slug === slug ? env.VE.page : null;
  if (draft) { // an admin previewing unpublished changes from the visual editor
    const { results } = await env.DB.prepare('SELECT id, key, kind, visible, data FROM page_sections WHERE page_slug = ? ORDER BY sort')
      .bind(slug).all<{ id: number; key: string; kind: string; visible: number; data: string }>();
    const sections = results.map((r) => ({ r, d: draft.sections[r.id] }))
      .filter(({ r, d }) => (d ? d.visible : !!r.visible))
      .map(({ r, d }) => ({ key: r.key, kind: r.kind, data: d ? d.data : JSON.parse(r.data) }));
    return { ...page, title: draft.title, meta_description: draft.meta, sections };
  }
  const { results } = await env.DB.prepare(
    'SELECT key, kind, data FROM page_sections WHERE page_slug = ? AND visible = 1 ORDER BY sort',
  ).bind(slug).all<{ key: string; kind: string; data: string }>();
  return { ...page, sections: results.map((r) => ({ key: r.key, kind: r.kind, data: JSON.parse(r.data) })) as Section[] };
}

export async function getMediaMap(env: Env, ids: unknown[]): Promise<Map<number, Media>> {
  const unique = [...new Set(ids.filter((x): x is number => Number.isInteger(x)))];
  if (!unique.length) return new Map();
  const { results } = await env.DB.prepare(
    `SELECT id, r2_key, alt, width, height, thumb_key FROM media WHERE id IN (${unique.map(() => '?').join(',')})`,
  ).bind(...unique).all<Media>();
  return new Map(results.map((r) => [r.id, r]));
}

export async function getMarquee(env: Env): Promise<{ text: string; href: string | null }[]> {
  const { results } = await env.DB.prepare('SELECT text, href FROM marquee_items WHERE visible = 1 ORDER BY sort')
    .all<{ text: string; href: string | null }>();
  return results;
}

export type CohortCard = {
  id: number; service_name: string; level: string; page_slug: string | null; price_cents: number;
  duration_minutes: number; start_date: string; start_time: string; weeks: number; capacity: number;
  status: string; booked: number; staff_name: string | null;
  /** added by the class page: the service and instructor, so days off can be checked for this class */
  service_id?: number; staff_id?: number | null;
  /** added by the class page: class dates with days off applied (a week on a day off moves a week later) */
  shiftedWeeks?: import('../lib/daysoff').ShiftedWeek[]; weekOffs?: { date: string; name: string; week: number }[];
};

/** Cohorts starting today or later, with seats already taken. */
export async function getUpcomingCohorts(env: Env, limit: number): Promise<CohortCard[]> {
  const today = todayIn(env.TIMEZONE);
  const { results } = await env.DB.prepare(
    `SELECT c.id, s.name AS service_name, s.level, s.page_slug, s.price_cents, s.duration_minutes,
            c.start_date, c.start_time, c.weeks, c.capacity, c.status, st.name AS staff_name,
            COALESCE((SELECT SUM(b.seats) FROM bookings b
                       WHERE b.cohort_id = c.id AND b.status IN ('held','confirmed','attended')), 0) AS booked
       FROM cohorts c
       JOIN services s ON s.id = c.service_id AND s.live = 1
       LEFT JOIN staff st ON st.id = c.staff_id
      WHERE c.start_date >= ? AND c.status IN ('open','closed')
      ORDER BY c.start_date, c.start_time
      LIMIT ?`,
  ).bind(today, limit).all<CohortCard>();
  return results;
}

/** Lowest live price per area, for "from CA$X" labels. */
export async function getFromPrices(env: Env): Promise<Record<string, number | null>> {
  const row = await env.DB.prepare(
    `SELECT
       (SELECT MIN(price_cents) FROM services WHERE live = 1 AND kind IN ('six_week','class','drop_in','private')) AS classes,
       (SELECT MIN(price_cents) FROM events WHERE live = 1) AS events,
       (SELECT MIN(price_cents) FROM packages WHERE live = 1) AS packages`,
  ).first<Record<string, number | null>>();
  return row ?? {};
}
