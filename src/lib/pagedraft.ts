// Page drafts from the visual editor. A draft is never trusted: it is merged into the published page so that only
// words, lists, photos, links and section visibility can change. Keys can't be added, and what a page sells, its
// structure and its internal ids stay exactly as they are.

export const LINK = /^(\/(?!\/)[A-Za-z0-9/_#?=&.%-]*|https:\/\/[^\s"<>]+|mailto:[^\s"<>]+|tel:[+\d][\d\s()-]*)$/;
const PHOTO_KEYS = new Set(['image_id', 'inset_image_id']);
const PHOTO_LISTS = new Set(['image_ids', 'media_ids']);
const LIST_KEYS = new Set(['overview', 'included', 'paragraphs', 'policy', 'how', 'focus', 'story', 'chips', 'points', 'facts_text', 'more', 'lines', 'images', 'instructorBio']);
/** Structure the editor never changes: what a page sells, layout switches, ids and slugs. */
export const FIXED = /^(book|parent|type|kind|kinds|family|levelLike|limit|fromPrice|accent|price_from)$|(_id|_ids|slug|slugs)$/;
const MAX_TEXT = 8000;
const MAX_ITEMS = 60;

export type MergeCtx = { media: Set<number> };
export type Section = { id: number; key: string; kind: string; visible: boolean; data: any };
/** base: when the live page was last saved when this draft was made (a draft never applies to a newer page). */
export type PageDraft = { title: string; meta: string; sections: Record<string, { visible: boolean; data: any }>; base?: string; rev?: number };
export type SiteText = { banner_text: string; banner_link_label: string; brand_sub: string; footer_text: string } & Partial<Record<LabelKey, string>>;
/** Menu names, the header button and the homepage badge — words only; where they go is fixed. */
export const LABELS = {
  nav_classes: 'Classes', nav_events: 'Events & Workshops', nav_open_studio: 'Open Studio', nav_glaze_lab: 'Glaze Lab', nav_gift_cards: 'Gift Cards',
  nav_about: 'About', nav_about_tolu: 'About Tolu', nav_portfolio: 'Portfolio', nav_feedback: 'Feedback', nav_contact: 'Contact',
  cta: 'Book a class', badge: 'Handmade in Winnipeg · Since 2019',
} as const;
export type LabelKey = keyof typeof LABELS;
/** Boxes on a class or event page that can be hidden without deleting their words. */
export const BOXES = ['facts', 'details', 'included', 'staff', 'note'] as const;

/** Plain text only: no control characters, trimmed, capped. */
export const cleanText = (s: string, max = MAX_TEXT) =>
  s.replace(/\r/g, '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, max);

/** A copy of a list item with its words emptied (photos and links kept), used for new items. */
export const blank = (x: any): any => {
  if (typeof x === 'string') return '';
  if (Array.isArray(x)) return x.map(blank);
  if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, k === 'href' || FIXED.test(k) ? v : blank(v)]));
  return x;
};

/** Is this array a free list of lines (paragraphs, list items, tags) rather than a fixed pair like [label, value]? */
export const isLineList = (arr: unknown[], key: string) => arr.every((x) => typeof x === 'string') && (LIST_KEYS.has(key) || arr.length > 2);

/** The published value with the draft's allowed changes applied. */
export function mergeValue(pub: any, dft: any, key: string, ctx: MergeCtx): any {
  if (PHOTO_KEYS.has(key)) {
    if (dft === null) return null;
    return Number.isInteger(dft) && ctx.media.has(dft) ? dft : pub;
  }
  if (PHOTO_LISTS.has(key)) {
    if (!Array.isArray(dft)) return pub;
    return dft.filter((x) => Number.isInteger(x) && ctx.media.has(x)).slice(0, 40);
  }
  if (key === 'hide') return Array.isArray(dft) ? BOXES.filter((b) => dft.includes(b)) : pub;
  if (FIXED.test(key)) return pub;
  if (typeof pub === 'string') {
    if (typeof dft !== 'string') return pub;
    if (key === 'href') { const v = dft.trim(); return LINK.test(v) ? v : pub; }
    if (/^\s*(javascript|data|vbscript):/i.test(dft)) return pub; // never a script link, whatever the field
    return cleanText(dft);
  }
  if (Array.isArray(pub)) {
    if (!Array.isArray(dft)) return pub;
    if (isLineList(pub, key)) return dft.filter((x) => typeof x === 'string').map((x) => cleanText(x)).filter(Boolean).slice(0, MAX_ITEMS);
    if (pub.length && pub.every((x) => x && typeof x === 'object' && !Array.isArray(x))) {
      // cards and other repeatable items: each draft item says which published item it came from (_src);
      // new items start as an empty copy of the last one
      const out: any[] = [];
      const used = new Set<number>(); // each published item can appear once (no copying one item many times)
      for (const item of dft.slice(0, 40)) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
        const known = Number.isInteger(item._src) && item._src >= 0 && item._src < pub.length && !used.has(item._src);
        if (known) used.add(item._src);
        const merged = mergeValue(known ? pub[item._src] : blank(pub[pub.length - 1]), item, '', ctx);
        out.push(known ? { ...merged, _src: item._src } : merged); // drafts remember where each item came from
      }
      return out;
    }
    // fixed shapes, e.g. fact boxes [label, value]: same length, each place merged on its own
    return pub.map((x, i) => mergeValue(x, dft[i], String(i), ctx));
  }
  if (pub && typeof pub === 'object') {
    if (!dft || typeof dft !== 'object' || Array.isArray(dft)) return pub;
    const out: any = {};
    for (const [k, v] of Object.entries(pub)) out[k] = mergeValue(v, dft[k], k, ctx);
    return out;
  }
  return pub; // numbers, true/false, null
}

/** A whole page draft merged into the published page. Sections can only be shown or hidden on pages with several. */
export function mergeDraft(pub: { title: string; meta: string; sections: Section[] }, draft: any, ctx: MergeCtx): PageDraft {
  const d = draft && typeof draft === 'object' ? draft : {};
  const title = typeof d.title === 'string' && cleanText(d.title, 120) ? cleanText(d.title, 120) : pub.title;
  const meta = typeof d.meta === 'string' ? cleanText(d.meta, 300) : pub.meta;
  const canHide = pub.sections.length > 1;
  const sections: PageDraft['sections'] = {};
  for (const s of pub.sections) {
    const ds = d.sections && typeof d.sections === 'object' ? d.sections[s.id] : undefined;
    sections[s.id] = {
      visible: canHide && ds && typeof ds.visible === 'boolean' ? ds.visible : s.visible,
      data: ds && typeof ds === 'object' && 'data' in ds ? mergeValue(s.data, ds.data, '', ctx) : s.data,
    };
  }
  return { title, meta, sections };
}

/** Drafts mark list items with _src (where they came from); published data never keeps it. */
export const stripSrc = (x: any): any => {
  if (Array.isArray(x)) return x.map(stripSrc);
  if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).filter(([k]) => k !== '_src').map(([k, v]) => [k, stripSrc(v)]));
  return x;
};

type SiteWords = 'banner_text' | 'banner_link_label' | 'brand_sub' | 'footer_text';
const SITE_MAX: Record<SiteWords, number> = { banner_text: 200, banner_link_label: 60, brand_sub: 60, footer_text: 400 };
/** Site-wide words (announcement bar, line under the logo, footer). Empty is allowed only for the button word. */
export function mergeSite(pub: SiteText, draft: any): SiteText {
  const out = { ...pub };
  if (!draft || typeof draft !== 'object') return out;
  for (const k of Object.keys(SITE_MAX) as SiteWords[]) {
    if (typeof draft[k] !== 'string') continue;
    const v = cleanText(draft[k], SITE_MAX[k]);
    if (v || k === 'banner_link_label') out[k] = v;
  }
  for (const k of Object.keys(LABELS) as LabelKey[]) {
    if (typeof draft[k] !== 'string') continue;
    const v = cleanText(draft[k], 60);
    if (v) out[k] = v;
  }
  return out;
}
