// "From $X" for any page, worked out from what that page actually sells — so a price is right wherever the
// page appears (homepage, list pages, group pages), even when one class is offered on several pages.
import type { Env } from '../env';

type Svc = { slug: string; kind: string; level: string; price_cents: number };
type Ev = { slug: string; family: string; price_cents: number };

/** Minimum price (cents) per page slug; null when the page has nothing priced (enquiry only, sign-up list). */
export async function pagePrices(env: Env, slugs: string[]): Promise<Map<string, number | null>> {
  const out = new Map<string, number | null>();
  if (!slugs.length) return out;
  const [svcRes, evRes, pkg, secRes] = await Promise.all([
    env.DB.prepare('SELECT slug, kind, level, price_cents FROM services WHERE live = 1').all<Svc>(),
    env.DB.prepare('SELECT slug, family, price_cents FROM events WHERE live = 1').all<Ev>(),
    env.DB.prepare('SELECT MIN(price_cents) p FROM packages WHERE live = 1').first<{ p: number | null }>(),
    env.DB.prepare('SELECT page_slug, kind, data FROM page_sections').all<{ page_slug: string; kind: string; data: string }>(),
  ]);
  const svcs = svcRes.results, evs = evRes.results;
  const sections = new Map<string, { kind: string; data: any }[]>();
  for (const s of secRes.results) {
    let data: any = {};
    try { data = JSON.parse(s.data); } catch { /* ignore a broken section */ }
    sections.set(s.page_slug, [...(sections.get(s.page_slug) ?? []), { kind: s.kind, data }]);
  }
  const min = (xs: number[]) => (xs.length ? Math.min(...xs) : null);
  const ofBook = (b: any): number | null => {
    if (!b || !b.type) return null;
    if (b.type === 'enquiry') return b.fromPrice ? Number(b.fromPrice) : null;
    if (b.type === 'events') return min(evs.filter((e) => (b.slugs ? b.slugs.includes(e.slug) : b.family ? e.family === b.family : false)).map((e) => e.price_cents));
    // cohorts / times: an explicit list chosen in the admin, or the older rule (kind / level)
    return min(svcs.filter((s) => (Array.isArray(b.serviceSlugs) ? b.serviceSlugs.includes(s.slug)
      : (b.kinds ? b.kinds.includes(s.kind) : true) && (b.levelLike ? s.level.includes(b.levelLike) : true) && (b.kinds || b.levelLike))).map((s) => s.price_cents));
  };
  const price = (slug: string, depth = 0): number | null => {
    if (out.has(slug)) return out.get(slug)!;
    if (slug === 'open-studio') return pkg?.p ?? null;
    if (slug === 'gift-cards') return null;
    const secs = sections.get(slug) ?? [];
    const list = secs.find((s) => s.kind === 'list');
    if (list && depth < 2) return min((list.data.cards ?? []).map((c: any) => price(String(c.href ?? '').replace(/^\//, ''), depth + 1)).filter((x: number | null): x is number => x != null));
    const withBook = secs.find((s) => s.data && s.data.book);
    if (withBook) return ofBook(withBook.data.book);
    if (slug === 'glaze-lab') return null; // sign-up list
    return null;
  };
  for (const s of slugs) out.set(s, price(s));
  return out;
}
