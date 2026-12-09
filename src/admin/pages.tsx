// Admin → Website → Pages: edit words, photos, links and lists on every page; choose what a page sells;
// add a new class or event page (as a copy of an existing one) and remove it again.
import type { Hono } from 'hono';
import type { Env } from '../env';
import type { AdminUser } from '../lib/auth';
import { eventsBy, servicesBy } from '../db/catalog';
import { audit, slugify } from './crud';
import { AddNew, Box, Pill, Shell } from './shell';

type Ctx = { Bindings: Env; Variables: { admin: AdminUser } };
const html = (c: any, node: any, status = 200) => c.html('<!doctype html>' + node, status);

const LIST_KEYS = new Set(['overview', 'included', 'paragraphs', 'policy', 'how', 'focus', 'story', 'chips', 'points', 'facts_text', 'more', 'lines', 'images']);
const PHOTO_KEYS = new Set(['image_id', 'inset_image_id']);
const PHOTO_LISTS = new Set(['image_ids', 'media_ids']);
type Path = (string | number)[];
type Leaf = { path: Path; kind: 'text' | 'list' | 'photo' | 'link'; value: string; long: boolean };
type Group = { path: Path; count: number };

/** Walks a section's data and returns what can be edited: words, lists of lines, photos, links — and the repeatable lists. */
function scan(data: any, path: Path = [], out: { leaves: Leaf[]; groups: Group[] } = { leaves: [], groups: [] }) {
  const key = String(path[path.length - 1] ?? '');
  if (typeof data === 'string') {
    out.leaves.push({ path, kind: key === 'href' ? 'link' : 'text', value: data, long: data.length > 90 });
  } else if (Array.isArray(data)) {
    if (PHOTO_LISTS.has(key)) data.forEach((x, i) => out.leaves.push({ path: [...path, i], kind: 'photo', value: x == null ? '' : String(x), long: false }));
    else if (data.every((x) => typeof x === 'string') && (LIST_KEYS.has(key) || data.length > 2)) out.leaves.push({ path, kind: 'list', value: data.join('\n'), long: true });
    else {
      if (data.length && data.every((x) => x && typeof x === 'object')) out.groups.push({ path, count: data.length });
      data.forEach((x, i) => scan(x, [...path, i], out));
    }
  } else if (data && typeof data === 'object') {
    for (const [k, v] of Object.entries(data)) {
      if (PHOTO_KEYS.has(k)) out.leaves.push({ path: [...path, k], kind: 'photo', value: v == null ? '' : String(v), long: false });
      else if (PHOTO_LISTS.has(k) || k === 'href' || !/(_id|_ids|book|slug|kind|accent|price_from)$/.test(k)) scan(v, [...path, k], out);
    }
  }
  return out;
}
const getAt = (obj: any, path: Path) => path.reduce((t, k) => (t == null ? t : t[k]), obj);
const setAt = (obj: any, path: Path, value: unknown) => { const t = getAt(obj, path.slice(0, -1)); if (t != null) t[path[path.length - 1]] = value; };
// Plain names for the form (the same words the visual editor uses).
const PLAIN: Record<string, string> = {
  heading: 'Title', title: 'Title', subheading: 'Subtitle', eyebrow: 'Small line above the title', intro: 'Intro', lead: 'Intro', body: 'Text', text: 'Text', quote: 'Quote',
  note: 'Note under the boxes', overview: 'About text (one paragraph per line)', facts: 'Fact box', included: 'What’s included (one item per line)', includedTitle: '“What’s included” heading',
  details: 'Course Info', summary: 'length', paragraphs: 'text (one paragraph per line)', policyTitle: 'policy heading', policy: 'policy text (one paragraph per line)',
  priceNote: 'Price note', instructorBio: 'Instructor bio', chips: 'Tags (one per line)', label: 'Small label', cards: 'Card', groups: 'Group', items: 'Item', sections: 'Part', steps: 'Step',
  primary: 'Main button', secondary: 'Second button', cta: 'Button', image_id: 'Photo', inset_image_id: 'Small photo', image_ids: 'Photo', media_ids: 'Photo', faq: 'Question',
  q: 'question', a: 'answer', foot: 'Small print', formNote: 'Note under the form', more: 'More text',
};
const human = (k: string) => k.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/^./, (c) => c.toUpperCase());
const pretty = (p: Path) => {
  const out: string[] = [];
  p.forEach((x, i) => {
    if (typeof x === 'number') { const prev = p[i - 1]; out[out.length - 1] = `${out[out.length - 1] ?? 'Item'} ${x + 1}${prev === 'facts' && typeof p[i + 1] === 'number' ? '' : ''}`; return; }
    if (x === 'href') { out.push('link'); return; }
    out.push(PLAIN[x] ?? human(x));
  });
  // fact boxes are pairs: "Fact box 1 1" → "Fact box 1: label", "Fact box 1 2" → "Fact box 1: value"
  return out.join(' › ').replace(/^(Fact box \d+) ([12])$/, (_, a, n) => `${a}: ${n === '1' ? 'label' : 'value'}`);
};
/** A copy of a list item with its words emptied (photos and links kept), ready to be filled in. */
const blank = (x: any): any => {
  if (typeof x === 'string') return '';
  if (Array.isArray(x)) return x.map(blank);
  if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, k === 'href' ? v : blank(v)]));
  return x; // numbers (photo ids) and null stay
};
const LINK = /^(\/[A-Za-z0-9/_#?=&.%-]*|https:\/\/[^\s"<>]+|mailto:[^\s"<>]+|tel:[+\d][\d\s()-]*)$/;
const CORE = new Set(['home', 'classes', 'events', 'open-studio', 'gift-cards', 'glaze-lab', 'about', 'portfolio', 'contact', 'feedback', 'refund-policy', 'privacy']);
const removable = (slug: string) => !CORE.has(slug) && /^(classes|events)\/[a-z0-9-]+$/.test(slug);

export function registerPages(admin: Hono<Ctx>) {
  admin.get('/pages', async (c) => {
    const { results } = await c.env.DB.prepare("SELECT p.slug, p.title, p.published FROM pages p ORDER BY CASE p.slug WHEN 'home' THEN 0 ELSE 1 END, p.slug").all<{ slug: string; title: string; published: number }>();
    const done = c.req.query('done');
    return html(c, (
      <Shell title="Pages" user={c.get('admin')} active="pages" actions={<AddNew href="/admin/pages/new" label="Add a class or event page" />}
        flash={done === 'saved' ? 'Saved. The website shows the change straight away.' : done === 'deleted' ? 'Page removed.' : undefined}>
        <p class="wpa-intro">Click a page to open it in the editor: click any words or photo on the page and change them on the right. Changes stay a private draft until you press Publish.</p>
        {([['Main pages', (s: string) => !/^(classes|events)\//.test(s)], ['Class pages', (s: string) => s.startsWith('classes/')], ['Event pages', (s: string) => s.startsWith('events/')]] as const).map(([label, test]) => {
          const list = results.filter((p) => test(p.slug));
          if (!list.length) return null;
          return (
            <section class="wpa-pg-group">
              <h2 class="wpa-pg-h">{label} <span>{list.length}</span></h2>
              <ul class="wpa-pg-list">
                {list.map((p) => {
                  const url = `/${p.slug === 'home' ? '' : p.slug}`;
                  return (
                    <li class="wpa-pg">
                      <div class="wpa-pg-main">
                        <a class="wpa-pg-title" href={`/admin/pages/${p.slug}/visual`}>{p.title}</a>
                        <span class="wpa-pg-url">{url}{!p.published && <> <Pill tone="grey">Hidden</Pill></>}</span>
                      </div>
                      <div class="wpa-pg-actions">
                        <a class="wpa-btn-small is-accent" href={`/admin/pages/${p.slug}/visual`}>Edit</a>
                        <a class="wpa-btn-small" href={`/admin/pages/${p.slug}`}>{/^(classes|events)\//.test(p.slug) ? 'Form & booking options' : 'Edit as a form'}</a>
                        <a class="wpa-btn-small" href={url} target="_blank" rel="noopener">View ↗</a>
                        {removable(p.slug) && <form method="post" action={`/admin/pages/${p.slug}/delete`} data-confirm={`Remove the page “${p.title}” from the website? Bookings already made are not affected.`}><button class="wpa-btn-small is-danger">Remove</button></form>}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </Shell>
    ));
  });

  // ---------------------------------------------------------------- add a class / event page (copy of an existing one)
  const newForm = async (c: any, v: Record<string, string> = {}, error?: string, status = 200) => {
    const { results } = await c.env.DB.prepare("SELECT slug, title FROM pages WHERE slug LIKE 'classes/%' OR slug LIKE 'events/%' ORDER BY slug").all();
    return html(c, (
      <Shell title="Add a class or event page" user={c.get('admin')} active="pages">
        <p class="wpa-back"><a href="/admin/pages">← All pages</a></p>
        {error && <div class="wpa-notice is-error"><p>{error}</p></div>}
        <p class="wpa-intro">The new page starts as a copy of a page you already have. After it is created you change its words and photo, and choose what can be booked on it. It is also added as a card on the Classes or Events page.</p>
        <form method="post" action="/admin/pages/new" class="wpa-edit-main">
          <div class="wpa-box"><div class="wpa-box-in"><table class="wpa-form-table"><tbody>
            <tr><th><label for="nt">Page name *</label></th><td><input id="nt" name="title" value={v.title ?? ''} maxlength={80} required /><p class="description">e.g. “Sculpture Workshop”</p></td></tr>
            <tr><th><label for="nc">Start from a copy of *</label></th><td><select id="nc" name="copy">{(results as { slug: string; title: string }[]).map((p) => <option value={p.slug} selected={v.copy === p.slug}>{p.slug.startsWith('classes/') ? 'Class' : 'Event'}: {p.title}</option>)}</select>
              <p class="description">A class copy goes under Classes; an event copy goes under Events.</p></td></tr>
          </tbody></table></div></div>
          <p><button class="wpa-btn-primary">Create page</button></p>
        </form>
      </Shell>
    ), status);
  };
  admin.get('/pages/new', (c) => newForm(c));
  admin.post('/pages/new', async (c) => {
    const f = await c.req.parseBody();
    const title = String(f.title ?? '').trim().slice(0, 80);
    const copy = String(f.copy ?? '');
    const v = { title, copy };
    if (!title) return newForm(c, v, 'Give the page a name.', 400);
    if (!/^(classes|events)\/[a-z0-9-]+$/.test(copy)) return newForm(c, v, 'Choose a page to copy.', 400);
    const parent = copy.split('/')[0];
    const slug = `${parent}/${slugify(title)}`;
    if (await c.env.DB.prepare('SELECT 1 FROM pages WHERE slug = ?').bind(slug).first()) return newForm(c, v, 'A page with that name already exists. Choose a different name.', 400);
    const src = await c.env.DB.prepare('SELECT meta_description FROM pages WHERE slug = ?').bind(copy).first<{ meta_description: string }>();
    const { results } = await c.env.DB.prepare('SELECT key, kind, sort, data FROM page_sections WHERE page_slug = ?').bind(copy).all<{ key: string; kind: string; sort: number; data: string }>();
    if (!src || !results.length) return newForm(c, v, 'Choose a page to copy.', 400);
    const stmts: D1PreparedStatement[] = [c.env.DB.prepare('INSERT INTO pages (slug, title, meta_description, published) VALUES (?, ?, ?, 1)').bind(slug, title, src.meta_description)];
    let image: number | null = null;
    for (const s of results) {
      const data = JSON.parse(s.data);
      if (typeof data.heading === 'string') data.heading = title;
      if (data.book) data.book = { type: 'enquiry', fromPrice: 0 }; // nothing is sold until the owner chooses it
      image = image ?? data.image_id ?? null;
      stmts.push(c.env.DB.prepare('INSERT INTO page_sections (page_slug, key, kind, sort, visible, data) VALUES (?, ?, ?, ?, 1, ?)').bind(slug, s.key, s.kind, s.sort, JSON.stringify(data)));
    }
    const list = await c.env.DB.prepare("SELECT id, data FROM page_sections WHERE page_slug = ? AND kind = 'list'").bind(parent).first<{ id: number; data: string }>();
    if (list) {
      const d = JSON.parse(list.data);
      (d.cards = d.cards ?? []).push({ label: parent === 'classes' ? 'Class' : 'Workshop', title, chips: [], href: `/${slug}`, image_id: image });
      stmts.push(c.env.DB.prepare('UPDATE page_sections SET data = ? WHERE id = ?').bind(JSON.stringify(d), list.id));
    }
    await c.env.DB.batch(stmts);
    await audit(c, 'create', 'page', slug, { copy });
    return c.redirect(`/admin/pages/${slug}?done=created`);
  });
  admin.post('/pages/:slug{[a-z0-9/-]+}/delete', async (c) => {
    const slug = c.req.param('slug');
    if (!removable(slug)) return c.redirect('/admin/pages');
    const parent = slug.split('/')[0];
    const stmts: D1PreparedStatement[] = [
      c.env.DB.prepare('DELETE FROM page_sections WHERE page_slug = ?').bind(slug),
      c.env.DB.prepare('DELETE FROM pages WHERE slug = ?').bind(slug),
      c.env.DB.prepare('UPDATE services SET page_slug = NULL WHERE page_slug = ?').bind(slug),
      c.env.DB.prepare('UPDATE events SET page_slug = NULL WHERE page_slug = ?').bind(slug),
    ];
    const list = await c.env.DB.prepare("SELECT id, data FROM page_sections WHERE page_slug = ? AND kind = 'list'").bind(parent).first<{ id: number; data: string }>();
    if (list) {
      const d = JSON.parse(list.data);
      d.cards = (d.cards ?? []).filter((x: any) => x.href !== `/${slug}`);
      stmts.push(c.env.DB.prepare('UPDATE page_sections SET data = ? WHERE id = ?').bind(JSON.stringify(d), list.id));
    }
    await c.env.DB.batch(stmts);
    await audit(c, 'delete', 'page', slug, {});
    return c.redirect('/admin/pages?done=deleted');
  });

  // ---------------------------------------------------------------- edit a page
  const editor = async (c: any, slug: string, error?: string, status = 200) => {
    const env = c.env as Env;
    const page = await env.DB.prepare('SELECT slug, title, meta_description FROM pages WHERE slug = ?').bind(slug).first<{ slug: string; title: string; meta_description: string }>();
    if (!page) return c.redirect('/admin/pages');
    const { results } = await env.DB.prepare('SELECT id, key, kind, visible, data FROM page_sections WHERE page_slug = ? ORDER BY sort').bind(slug).all<{ id: number; key: string; kind: string; visible: number; data: string }>();
    const sections = results.map((s) => ({ ...s, json: JSON.parse(s.data) }));
    const photos = (await env.DB.prepare('SELECT id, COALESCE(thumb_key, r2_key) k, alt FROM media ORDER BY id DESC LIMIT 500').all<{ id: number; k: string; alt: string }>()).results;
    const photoOf = new Map(photos.map((p) => [String(p.id), p.k]));
    const sells = sections.some((s) => s.json.book);
    const [services, events] = sells ? await Promise.all([
      env.DB.prepare('SELECT slug, name, kind FROM services WHERE live = 1 ORDER BY sort').all<{ slug: string; name: string; kind: string }>().then((r) => r.results),
      env.DB.prepare('SELECT slug, name FROM events WHERE live = 1 ORDER BY name').all<{ slug: string; name: string }>().then((r) => r.results),
    ]) : [[], []];
    const done = c.req.query('done');
    const draft = await env.DB.prepare('SELECT updated_at FROM page_drafts WHERE page_slug = ?').bind(slug).first<{ updated_at: string }>();
    const name = (sid: number, kind: string, path: Path) => `${kind}.${sid}.${JSON.stringify(path)}`;
    return html(c, (
      <Shell title={`Edit page: ${page.title}`} user={c.get('admin')} active="pages" flash={done === 'created' ? 'Page created. Change the words and photo below, then choose what can be booked on it.' : done === 'saved' ? 'Saved. The website shows the change straight away.' : undefined}>
        <p class="wpa-back"><a href="/admin/pages">← All pages</a> · <a href={`/admin/pages/${slug}/visual`}>Open in the visual editor</a> · <a href={`/${slug === 'home' ? '' : slug}`} target="_blank" rel="noopener">View page ↗</a></p>
        {error && <div class="wpa-notice is-error"><p>{error}</p></div>}
        {draft && <div class="wpa-notice is-info"><p>This page has unpublished changes in the <a href={`/admin/pages/${slug}/visual`}>visual editor</a>. Publish or discard them there first — when they are published they replace the same words saved here.</p></div>}
        <form method="post" action={`/admin/pages/${slug}`} class="wpa-edit-main">
          <input type="hidden" name="vis.sent" value="1" />
          <Box title="Page">
            <table class="wpa-form-table"><tbody>
              <tr><th><label for="pt">Browser title</label></th><td><input id="pt" name="page.title" value={page.title} maxlength={120} /></td></tr>
              <tr><th><label for="pm">Google description</label></th><td><textarea id="pm" name="page.meta" rows={2} maxlength={300}>{page.meta_description}</textarea><p class="description">About 150 characters, shown under the link in Google.</p></td></tr>
            </tbody></table>
          </Box>
          {await Promise.all(sections.map(async (s) => {
            const { leaves, groups } = scan(s.json);
            const book = s.json.book as { type?: string; serviceSlugs?: string[]; slugs?: string[] } | undefined;
            // what the page sells today (older pages describe it by rule; saving turns it into an explicit list)
            const onSvc = new Set<string>(!book ? [] : book.serviceSlugs ?? (book.type === 'cohorts' ? (await servicesBy(env, book as any)).map((x) => x.slug) : []));
            const onEv = new Set<string>(!book || book.type !== 'events' ? [] : (await eventsBy(env, book as any)).map((x) => x.slug));
            return (
              <Box title={`${s.key.replace(/[-_]/g, ' ')} section`}>
                {slug === 'home' && <p><label class="wpa-check"><input type="checkbox" name={`vis.${s.id}`} checked={!!s.visible} /> Show this section</label></p>}
                <table class="wpa-form-table"><tbody>
                  {leaves.map((l) => (
                    <tr><th><label>{pretty(l.path)}</label></th><td>
                      {l.kind === 'photo' ? (
                        <span class="wpa-photo-field" data-photo-field>
                          <input type="hidden" name={name(s.id, 'img', l.path)} value={l.value} />
                          <img src={photoOf.has(l.value) ? `/media/${photoOf.get(l.value)}` : ''} alt="" hidden={!photoOf.has(l.value)} width="96" height="96" />
                          <button type="button" class="wpa-btn-secondary" data-pick-photo>Change photo</button>
                        </span>
                      ) : l.long ? <textarea name={name(s.id, 'f', l.path)} rows={l.kind === 'list' ? Math.min(12, l.value.split('\n').length + 1) : 3} maxlength={8000}>{l.value}</textarea>
                        : <input name={name(s.id, 'f', l.path)} value={l.value} maxlength={300} />}
                      {l.kind === 'list' && <p class="description">One item per line.</p>}
                      {l.kind === 'link' && <p class="description">Where it goes, e.g. /classes/hand-building</p>}
                    </td></tr>
                  ))}
                  {groups.map((g) => (
                    <tr><th>{pretty(g.path)} list</th><td>
                      <label class="wpa-check"><input type="checkbox" name={name(s.id, 'add', g.path)} /> Add another item (appears at the end, empty — save, then fill it in)</label>
                      <p><label>Remove item <select name={name(s.id, 'del', g.path)}><option value="">— none —</option>{Array.from({ length: g.count }, (_, i) => <option value={String(i)}>#{i + 1}</option>)}</select></label></p>
                    </td></tr>
                  ))}
                  {book && (
                    <tr><th>What can be booked on this page</th><td>
                      <input type="hidden" name={`book.${s.id}.sent`} value="1" />
                      <p><select name={`book.${s.id}.type`}>
                        <option value="cohorts" selected={book.type === 'cohorts'}>Classes with start dates (e.g. 6-week classes)</option>
                        <option value="times" selected={book.type === 'times'}>Weekly times (drop-in, private, pass)</option>
                        <option value="events" selected={book.type === 'events'}>Events and workshops</option>
                        <option value="enquiry" selected={book.type === 'enquiry' || !book.type}>Nothing — “contact us” only</option>
                      </select></p>
                      <p class="description">Tick what this page offers. Classes &amp; services are used for the first two choices, events for the third.</p>
                      <div class="wpa-ticks"><strong>Classes &amp; services</strong>{services.map((x) => <label class="wpa-check"><input type="checkbox" name={`book.${s.id}.svc`} value={x.slug} checked={onSvc.has(x.slug)} /> {x.name}</label>)}</div>
                      <div class="wpa-ticks"><strong>Events</strong>{events.map((x) => <label class="wpa-check"><input type="checkbox" name={`book.${s.id}.ev`} value={x.slug} checked={onEv.has(x.slug)} /> {x.name}</label>)}</div>
                    </td></tr>
                  )}
                </tbody></table>
              </Box>
            );
          }))}
          <p><button class="wpa-btn-primary">Save changes</button></p>
        </form>
        <dialog id="photo-dialog" class="wpa-dialog">
          <div class="wpa-dialog-head"><strong>Choose a photo</strong><button type="button" class="wpa-btn-secondary" data-close-dialog>Close</button></div>
          <div class="wpa-photos is-big">
            <button type="button" class="wpa-photo" data-photo-id=""><span class="wpa-photo-none">No photo</span></button>
            {photos.map((ph) => <button type="button" class="wpa-photo" data-photo-id={String(ph.id)} title={ph.alt}><img src={`/media/${ph.k}`} alt={ph.alt} loading="lazy" /></button>)}
          </div>
          <p class="description">To use a new photo, upload it first under Website → Media library.</p>
        </dialog>
      </Shell>
    ), status);
  };
  admin.get('/pages/:slug{[a-z0-9/-]+}', (c) => editor(c, c.req.param('slug')));
  admin.post('/pages/:slug{[a-z0-9/-]+}', async (c) => {
    const slug = c.req.param('slug');
    const b = await c.req.parseBody({ all: true });
    const one = (k: string) => { const v = b[k]; const x = Array.isArray(v) ? v[v.length - 1] : v; return typeof x === 'string' ? x : undefined; };
    const many = (k: string) => { const v = b[k]; return (Array.isArray(v) ? v : v == null ? [] : [v]).filter((x): x is string => typeof x === 'string'); };
    const title = (one('page.title') ?? '').trim().slice(0, 120);
    if (!title) return editor(c, slug, 'The browser title can’t be empty.', 400);
    const { results } = await c.env.DB.prepare('SELECT id, data FROM page_sections WHERE page_slug = ?').bind(slug).all<{ id: number; data: string }>();
    const mediaIds = new Set((await c.env.DB.prepare('SELECT id FROM media').all<{ id: number }>()).results.map((m) => m.id));
    const svcSlugs = new Set((await c.env.DB.prepare('SELECT slug FROM services').all<{ slug: string }>()).results.map((x) => x.slug));
    const evSlugs = new Set((await c.env.DB.prepare('SELECT slug FROM events').all<{ slug: string }>()).results.map((x) => x.slug));
    const stmts: D1PreparedStatement[] = [];
    for (const s of results) {
      const data = JSON.parse(s.data);
      const { leaves, groups } = scan(data);
      // Only things that already exist can change — crafted form fields can never add new keys.
      for (const l of leaves) {
        const key = JSON.stringify(l.path);
        if (l.kind === 'photo') {
          const raw = one(`img.${s.id}.${key}`);
          if (raw === undefined) continue;
          if (raw === '') setAt(data, l.path, null);
          else if (/^\d+$/.test(raw) && mediaIds.has(Number(raw))) setAt(data, l.path, Number(raw));
          continue;
        }
        const raw = one(`f.${s.id}.${key}`);
        if (raw === undefined) continue;
        const v = raw.replace(/\r/g, '').slice(0, 8000);
        if (l.kind === 'link') { if (LINK.test(v.trim())) setAt(data, l.path, v.trim()); }
        else setAt(data, l.path, l.kind === 'list' ? v.split('\n').map((x) => x.trim()).filter(Boolean) : v.trim());
      }
      // lists: remove first (deepest paths first so earlier indexes stay valid), then add
      for (const g of [...groups].sort((a, z) => z.path.length - a.path.length)) {
        const arr = getAt(data, g.path);
        if (!Array.isArray(arr)) continue;
        const del = one(`del.${s.id}.${JSON.stringify(g.path)}`);
        const add = one(`add.${s.id}.${JSON.stringify(g.path)}`) === 'on';
        const template = arr.length ? blank(arr[arr.length - 1]) : null;
        if (del !== undefined && /^\d+$/.test(del) && Number(del) < arr.length) arr.splice(Number(del), 1);
        if (add && template && arr.length < 40) arr.push(template);
      }
      if (data.book && one(`book.${s.id}.sent`) === '1') {
        const type = one(`book.${s.id}.type`);
        const svc = many(`book.${s.id}.svc`).filter((x) => svcSlugs.has(x));
        const ev = many(`book.${s.id}.ev`).filter((x) => evSlugs.has(x));
        if (type === 'cohorts' || type === 'times') data.book = { type, serviceSlugs: svc };
        else if (type === 'events') data.book = { type, slugs: ev };
        else if (type === 'enquiry') data.book = { type, fromPrice: Number(data.book.fromPrice ?? 0) };
        // remember which page each class/event lives on (used for "from" prices and next dates on list pages)
        if (type !== 'enquiry') {
          stmts.push(c.env.DB.prepare('UPDATE services SET page_slug = NULL WHERE page_slug = ?').bind(slug), c.env.DB.prepare('UPDATE events SET page_slug = NULL WHERE page_slug = ?').bind(slug));
          for (const x of type === 'events' ? [] : svc) stmts.push(c.env.DB.prepare('UPDATE services SET page_slug = ? WHERE slug = ?').bind(slug, x));
          for (const x of type === 'events' ? ev : []) stmts.push(c.env.DB.prepare('UPDATE events SET page_slug = ? WHERE slug = ?').bind(slug, x));
        }
      }
      stmts.push(c.env.DB.prepare('UPDATE page_sections SET data = ?, visible = CASE WHEN ? THEN ? ELSE visible END WHERE id = ?')
        .bind(JSON.stringify(data), slug === 'home' && one('vis.sent') === '1' ? 1 : 0, one(`vis.${s.id}`) === 'on' ? 1 : 0, s.id));
    }
    // the Google description only changes when the form actually sent it
    stmts.push(c.env.DB.prepare("UPDATE pages SET title = ?, meta_description = COALESCE(?, meta_description), updated_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE slug = ?").bind(title, one('page.meta') === undefined ? null : one('page.meta')!.trim().slice(0, 300), slug));
    await c.env.DB.batch(stmts);
    await audit(c, 'update', 'page', slug, {});
    // stay on the page when a list changed, so the new empty item can be filled in straight away
    const listChanged = Object.keys(b).some((k) => (k.startsWith('add.') && one(k) === 'on') || (k.startsWith('del.') && one(k)));
    return c.redirect(listChanged ? `/admin/pages/${slug}?done=saved` : '/admin/pages?done=saved');
  });
}
