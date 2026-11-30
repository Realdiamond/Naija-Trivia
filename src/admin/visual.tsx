// Admin → Website → Pages → Edit: the visual editor. The real page is shown on the left; clicking words or a photo
// opens them in the panel on the right. Changes are kept as a draft (only admins see it, in the preview) until
// "Publish". The draft is always merged into the published page (src/lib/pagedraft.ts), so the editor can only change
// words, lists, photos, links and which sections show — never what a page sells, or its design.
import type { Hono } from 'hono';
import type { Env } from '../env';
import type { AdminUser } from '../lib/auth';
import { LABELS, mergeDraft, mergeSite, stripSrc, type LabelKey, type PageDraft, type Section, type SiteText } from '../lib/pagedraft';
import { audit } from './crud';
import { rateLimited } from '../lib/security';

type Ctx = { Bindings: Env; Variables: { admin: AdminUser } };
const SLUG = '[a-z0-9/-]+';
const DEFAULT_SUB = 'Ceramic arts studio';
const DEFAULT_FOOTER = 'A professional ceramic studio offering immersive pottery experiences, structured learning and a creative community for artists of every level.';
const MAX_BODY = 600_000;
const MAX_DRAFT = 500_000;

async function published(env: Env, slug: string) {
  const page = await env.DB.prepare('SELECT slug, title, meta_description, updated_at FROM pages WHERE slug = ?').bind(slug).first<{ slug: string; title: string; meta_description: string; updated_at: string }>();
  if (!page) return null;
  const { results } = await env.DB.prepare('SELECT id, key, kind, visible, data FROM page_sections WHERE page_slug = ? ORDER BY sort')
    .bind(slug).all<{ id: number; key: string; kind: string; visible: number; data: string }>();
  const sections: Section[] = results.map((r) => ({ id: r.id, key: r.key, kind: r.kind, visible: !!r.visible, data: JSON.parse(r.data) }));
  return { title: page.title, meta: page.meta_description ?? '', sections, base: page.updated_at };
}
async function siteText(env: Env): Promise<SiteText> {
  const { results } = await env.DB.prepare("SELECT key, value FROM settings WHERE key IN ('banner','studio','labels')").all<{ key: string; value: string }>();
  const get = (k: string) => JSON.parse(results.find((r) => r.key === k)?.value ?? '{}');
  const banner = get('banner'), studio = get('studio'), labels = get('labels');
  const words = Object.fromEntries((Object.keys(LABELS) as LabelKey[]).map((k) => [k, typeof labels[k] === 'string' && labels[k] ? labels[k] : LABELS[k]]));
  return { banner_text: banner.text ?? '', banner_link_label: banner.link_label ?? '', brand_sub: studio.brand_sub || DEFAULT_SUB, footer_text: studio.footer_text || DEFAULT_FOOTER, ...words };
}
async function drafts(env: Env, slug: string) {
  const { results } = await env.DB.prepare("SELECT page_slug, data, updated_at FROM page_drafts WHERE page_slug IN (?, '__site')").bind(slug).all<{ page_slug: string; data: string; updated_at: string }>();
  const row = (k: string) => results.find((r) => r.page_slug === k);
  return { page: row(slug) ? (JSON.parse(row(slug)!.data) as PageDraft) : null, site: row('__site') ? (JSON.parse(row('__site')!.data) as SiteText) : null, at: row(slug)?.updated_at ?? row('__site')?.updated_at ?? null };
}
const mediaIds = async (env: Env) => new Set((await env.DB.prepare('SELECT id FROM media').all<{ id: number }>()).results.map((m) => m.id));
const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const asDraft = (p: { title: string; meta: string; sections: Section[] }): PageDraft =>
  ({ title: p.title, meta: p.meta, sections: Object.fromEntries(p.sections.map((s) => [s.id, { visible: s.visible, data: s.data }])) });
/** JSON inside a <script> tag: nothing in it can close the tag. */
const safeJson = (x: unknown) => JSON.stringify(x).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const json = async (c: any) => {
  if (!String(c.req.header('Content-Type') ?? '').startsWith('application/json')) return null;
  if (Number(c.req.header('Content-Length') ?? 0) > MAX_BODY) return null;
  const text = await c.req.text();
  if (text.length > MAX_BODY) return null;
  try { return JSON.parse(text); } catch { return null; }
};

export function registerVisual(admin: Hono<Ctx>) {
  admin.get(`/pages/:slug{${SLUG}}/visual`, async (c) => {
    const slug = c.req.param('slug');
    const env = c.env;
    const pub = await published(env, slug);
    if (!pub) return c.redirect('/admin/pages');
    const owner = c.get('admin').role === 'owner';
    // a draft made from an older version of the page (it was saved in the form editor since) can't be applied safely
    const old = await env.DB.prepare('SELECT data FROM page_drafts WHERE page_slug = ?').bind(slug).first<{ data: string }>();
    const setAside = !!old && JSON.parse(old.data).base !== pub.base;
    if (setAside) await env.DB.prepare('DELETE FROM page_drafts WHERE page_slug = ?').bind(slug).run();
    const [d, site, pages, media] = await Promise.all([
      drafts(env, slug), siteText(env),
      env.DB.prepare("SELECT slug, title FROM pages ORDER BY CASE slug WHEN 'home' THEN 0 ELSE 1 END, slug").all<{ slug: string; title: string }>().then((r) => r.results),
      env.DB.prepare('SELECT id, r2_key, thumb_key, alt FROM media ORDER BY id DESC LIMIT 600').all<{ id: number; r2_key: string; thumb_key: string | null; alt: string }>().then((r) => r.results),
    ]);
    const draft = d.page ?? asDraft(pub);
    const boot = {
      slug, url: slug === 'home' ? '/' : `/${slug}`, owner,
      canHide: pub.sections.length > 1,
      sells: pub.sections.some((s) => s.data && s.data.book),
      title: draft.title, meta: draft.meta,
      sections: pub.sections.map((s) => ({ id: s.id, key: s.key, kind: s.kind, visible: draft.sections[s.id]?.visible ?? s.visible, data: draft.sections[s.id]?.data ?? s.data })),
      published: { title: pub.title, meta: pub.meta, sections: pub.sections.map((s) => ({ id: s.id, visible: s.visible, data: s.data })), site },
      site: owner ? (d.site ?? site) : null,
      draftAt: d.at, fromDraft: !!d.page, base: pub.base, setAside, rev: d.page?.rev ?? 0, me: c.get('admin').name || c.get('admin').email,
      pages, media: media.map((m) => ({ id: m.id, key: m.r2_key, thumb: m.thumb_key || m.r2_key, alt: m.alt || '' })),
    };
    const pageTitle = pages.find((p) => p.slug === slug)?.title ?? slug;
    return c.html('<!doctype html>' + (
      <html lang="en-CA">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <meta name="robots" content="noindex, nofollow" />
          <title>{`Editing ${pageTitle} — Pottery by Tolu`}</title>
          <link rel="icon" href="/brand/logo.webp" type="image/webp" />
          <link rel="stylesheet" href="/editor.css" />
        </head>
        <body class="ve">
          <header class="ve-top">
            <a class="ve-back" href="/admin/pages" title="Back to all pages" aria-label="Back to all pages">
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 4.5 7 10l5.5 5.5" /></svg>
            </a>
            <img class="ve-mark" src="/brand/logo.webp" alt="" width="30" height="30" />
            <div class="ve-where">
              <span class="ve-studio">Pottery by Tolu</span>
              <label class="ve-pagepick"><span class="ve-sr">Page</span>
                <select id="ve-page">{pages.map((p) => <option value={p.slug} selected={p.slug === slug}>{p.title}</option>)}</select>
              </label>
            </div>
            <div class="ve-device" role="group" aria-label="Preview size">
              <button type="button" data-device="desktop" aria-pressed="true" title="Computer"><svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2.5" y="3.5" width="15" height="10" rx="1.5" /><path d="M7 17h6M10 13.5V17" /></svg><span>Computer</span></button>
              <button type="button" data-device="phone" aria-pressed="false" title="Phone"><svg viewBox="0 0 20 20" aria-hidden="true"><rect x="6" y="2.5" width="8" height="15" rx="1.8" /><path d="M9 15h2" /></svg><span>Phone</span></button>
            </div>
            <div class="ve-actions">
              <span class="ve-status" id="ve-status" aria-live="polite"></span>
              <button type="button" class="ve-icon" id="ve-undo" title="Undo (Ctrl+Z)" aria-label="Undo" disabled><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7.5 5 4 8.5 7.5 12" /><path d="M4 8.5h8a4.5 4.5 0 0 1 0 9H9" /></svg></button>
              <button type="button" class="ve-icon" id="ve-redo" title="Redo (Ctrl+Shift+Z)" aria-label="Redo" disabled><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 5 16 8.5 12.5 12" /><path d="M16 8.5H8a4.5 4.5 0 0 0 0 9h3" /></svg></button>
              <a class="ve-icon" id="ve-open" href={`${boot.url}${boot.url.includes('?') ? '&' : '?'}ve=1`} target="_blank" rel="noopener" title="Open the preview in a new tab" aria-label="Open the preview in a new tab"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M11 3.5h5.5V9M16.5 3.5 9 11" /><path d="M14 12v3.5a1 1 0 0 1-1 1H4.5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1H8" /></svg></a>
              <button type="button" class="ve-ghost" id="ve-discard" hidden>Discard</button>
              <button type="button" class="ve-publish" id="ve-publish">Publish</button>
            </div>
          </header>
          <main class="ve-main">
            <section class="ve-canvas" aria-label="Page preview">
              <div class="ve-sheet" id="ve-sheet">
                <iframe class="ve-frame is-on" id="ve-frame-a" title="Page preview" src={`${boot.url}?ve=1`}></iframe>
                <iframe class="ve-frame" id="ve-frame-b" title="Page preview" tabindex={-1} aria-hidden="true"></iframe>
                <div class="ve-loading" id="ve-loading"><span></span>Loading the page…</div>
              </div>
            </section>
            <aside class="ve-panel" id="ve-panel" aria-label="Edit"></aside>
          </main>
          <div class="ve-toast" id="ve-toast" role="status" hidden></div>
          <script type="application/json" id="ve-boot" dangerouslySetInnerHTML={{ __html: safeJson(boot) }}></script>
          <script src="/js/editor.js" defer></script>
        </body>
      </html>
    ));
  });

  // Save the draft (called a moment after each change). Returns how many things differ from the live page.
  admin.post(`/pages/:slug{${SLUG}}/draft`, async (c) => {
    const slug = c.req.param('slug');
    if (await rateLimited(c.env, `draft:${c.get('admin').id}`, 240, 600)) return c.json({ error: 'Too many saves. Wait a minute.' }, 429);
    const body = await json(c);
    if (!body || typeof body !== 'object') return c.json({ error: 'Could not read the changes.' }, 400);
    const pub = await published(c.env, slug);
    if (!pub) return c.json({ error: 'This page no longer exists.' }, 404);
    // the draft was made from an older version of the page (someone saved it in the form editor since)
    if (body.base !== pub.base) return c.json({ error: 'This page was changed elsewhere. Reload to continue.' }, 409);
    // someone else (or another tab) saved this draft since this editor last loaded or saved it
    const stored = await c.env.DB.prepare('SELECT data, updated_by FROM page_drafts WHERE page_slug = ?').bind(slug).first<{ data: string; updated_by: string | null }>();
    const storedRev = stored ? Number(JSON.parse(stored.data).rev ?? 0) : 0;
    if (Number(body.rev ?? 0) !== storedRev) return c.json({ error: 'Someone else changed this draft.', conflict: true, by: stored?.updated_by ?? null }, 409);
    const merged: PageDraft = { ...mergeDraft(pub, body, { media: await mediaIds(c.env) }), base: pub.base, rev: storedRev + 1 };
    if (JSON.stringify(merged).length > MAX_DRAFT) return c.json({ error: 'This page has become too long to save.' }, 413);
    const stmts: D1PreparedStatement[] = [];
    const upsert = (key: string, data: unknown) => c.env.DB.prepare(
      "INSERT INTO page_drafts (page_slug, data, updated_by) VALUES (?, ?, ?) ON CONFLICT(page_slug) DO UPDATE SET data = excluded.data, updated_by = excluded.updated_by, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ','now')",
    ).bind(key, JSON.stringify(data), c.get('admin').email);
    const unchanged = sameJson(stripSrc({ ...merged, base: undefined, rev: undefined }), asDraft(pub));
    stmts.push(unchanged ? c.env.DB.prepare('DELETE FROM page_drafts WHERE page_slug = ?').bind(slug) : upsert(slug, merged));
    if (c.get('admin').role === 'owner' && body.site) { // site-wide words: owner only, like Settings
      const live = await siteText(c.env);
      const site = mergeSite(live, body.site);
      stmts.push(sameJson(site, live) ? c.env.DB.prepare("DELETE FROM page_drafts WHERE page_slug = '__site'") : upsert('__site', site));
    }
    await c.env.DB.batch(stmts);
    return c.json({ ok: true, unchanged, rev: unchanged ? 0 : storedRev + 1 });
  });

  // Publish: the saved draft is merged once more into what is live now (someone may have changed it meanwhile).
  admin.post(`/pages/:slug{${SLUG}}/publish`, async (c) => {
    const slug = c.req.param('slug');
    const pub = await published(c.env, slug);
    if (!pub) return c.json({ error: 'This page no longer exists.' }, 404);
    const d = await drafts(c.env, slug);
    const owner = c.get('admin').role === 'owner';
    if (!d.page && !(owner && d.site)) return c.json({ ok: true, nothing: true, base: pub.base });
    if (d.page && d.page.base !== pub.base) return c.json({ error: 'This page was changed elsewhere after the draft was made. Reload to continue.' }, 409);
    const stmts: D1PreparedStatement[] = [];
    if (d.page) {
      const m = mergeDraft(pub, d.page, { media: await mediaIds(c.env) });
      stmts.push(c.env.DB.prepare("UPDATE pages SET title = ?, meta_description = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE slug = ?").bind(m.title, m.meta, slug));
      for (const s of pub.sections) {
        const x = m.sections[s.id];
        stmts.push(c.env.DB.prepare('UPDATE page_sections SET data = ?, visible = ? WHERE id = ? AND page_slug = ?').bind(JSON.stringify(stripSrc(x.data)), x.visible ? 1 : 0, s.id, slug));
      }
      stmts.push(c.env.DB.prepare('DELETE FROM page_drafts WHERE page_slug = ?').bind(slug));
    }
    if (owner && d.site) {
      const s = mergeSite(await siteText(c.env), d.site);
      stmts.push(
        c.env.DB.prepare("UPDATE settings SET value = json_set(value, '$.text', ?, '$.link_label', ?), updated_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE key = 'banner'").bind(s.banner_text, s.banner_link_label),
        c.env.DB.prepare("UPDATE settings SET value = json_set(value, '$.brand_sub', ?, '$.footer_text', ?), updated_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE key = 'studio'").bind(s.brand_sub, s.footer_text),
        c.env.DB.prepare("INSERT INTO settings (key, value) VALUES ('labels', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ','now')")
          .bind(JSON.stringify(Object.fromEntries((Object.keys(LABELS) as LabelKey[]).filter((k) => s[k] && s[k] !== LABELS[k]).map((k) => [k, s[k]])))),
        c.env.DB.prepare("DELETE FROM page_drafts WHERE page_slug = '__site'"),
      );
    }
    await c.env.DB.batch(stmts);
    await audit(c, 'publish', 'page', slug, { site: !!(owner && d.site) });
    const now = await c.env.DB.prepare('SELECT updated_at FROM pages WHERE slug = ?').bind(slug).first<{ updated_at: string }>();
    return c.json({ ok: true, base: now?.updated_at }); // the editor's next draft is based on this version
  });

  // Throw away the unpublished changes (the live page is untouched).
  admin.post(`/pages/:slug{${SLUG}}/discard`, async (c) => {
    const slug = c.req.param('slug');
    const keys = c.get('admin').role === 'owner' ? [slug, '__site'] : [slug];
    await c.env.DB.batch(keys.map((k) => c.env.DB.prepare('DELETE FROM page_drafts WHERE page_slug = ?').bind(k)));
    await audit(c, 'discard_draft', 'page', slug, {});
    return c.json({ ok: true });
  });
}
