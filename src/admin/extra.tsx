// Admin: add/cancel bookings by hand, page text editor, media library (upload + alt text).
import { isEmail } from '../notify/mime';
import type { Hono } from 'hono';
import type { Child } from 'hono/jsx';
import type { Env } from '../env';
import type { AdminUser } from '../lib/auth';
import { formatDate, formatTime, money, todayIn } from '../lib/format';
import { CheckoutError, abandonOrder, createOrder, finalizeOrder, getOrder, redeemCode, type ItemInput } from '../booking/orders';
import { audit } from './crud';
import { _test as mailTest } from '../notify/outbox';
import { Box, Shell } from './shell';

type Ctx = { Bindings: Env; Variables: { admin: AdminUser } };
const html = (c: any, node: any, status = 200) => c.html('<!doctype html>' + node, status);
const EMAIL = { test: isEmail };

export function registerExtra(admin: Hono<Ctx>) {
  // ================================================================ add booking by hand
  async function bookingForm(c: any, values: Record<string, string> = {}, error?: string, status = 200) {
    const env: Env = c.env;
    const today = todayIn(env.TIMEZONE);
    const cohorts = (await env.DB.prepare(`SELECT c.id, s.name, c.start_date, c.start_time FROM cohorts c JOIN services s ON s.id = c.service_id WHERE c.start_date >= ? AND c.status = 'open' ORDER BY c.start_date`).bind(today).all<{ id: number; name: string; start_date: string; start_time: string }>()).results;
    const events = (await env.DB.prepare('SELECT slug, name FROM events WHERE live = 1 ORDER BY name').all<{ slug: string; name: string }>()).results;
    const services = (await env.DB.prepare("SELECT slug, name FROM services WHERE live = 1 AND kind IN ('drop_in','private','pass') ORDER BY sort").all<{ slug: string; name: string }>()).results;
    const packages = (await env.DB.prepare('SELECT slug, name FROM packages WHERE live = 1 ORDER BY sort').all<{ slug: string; name: string }>()).results;
    const v = (k: string, d = '') => values[k] ?? d;
    const opt = (val: string, label: string) => <option value={val} selected={v('what') === val}>{label}</option>;
    return html(c, (
      <Shell title="Add booking" user={c.get('admin')} active="bookings">
        <p class="wpa-back"><a href="/admin/bookings">← Back to bookings</a></p>
        {error && <div class="wpa-notice is-error"><p>{error}</p></div>}
        <p class="wpa-intro">For bookings made in person or by phone. The same seat limits and rules as the website apply. No card is charged here.</p>
        <form method="post" action="/admin/bookings/new" class="wpa-edit-main">
          <div class="wpa-box"><div class="wpa-box-in"><table class="wpa-form-table"><tbody>
            <tr><th><label for="what">What *</label></th><td>
              <select id="what" name="what">
                <option value="">— Choose —</option>
                <optgroup label="Class start dates">{cohorts.map((x) => opt(`cohort:${x.id}`, `${x.name} — ${formatDate(x.start_date, { month: 'short', day: 'numeric' })} ${formatTime(x.start_time)}`))}</optgroup>
                <optgroup label="Events (choose the date below)">{events.map((x) => opt(`event:${x.slug}`, x.name))}</optgroup>
                <optgroup label="Drop-in / private (date and time below)">{services.map((x) => opt(`service:${x.slug}`, x.name))}</optgroup>
                <optgroup label="Open studio packages (first session below)">{packages.map((x) => opt(`package:${x.slug}`, x.name))}</optgroup>
              </select></td></tr>
            <tr><th><label for="d">Date</label></th><td><input type="date" id="d" name="date" value={v('date')} /><p class="description">For events, drop-in, private classes and packages.</p></td></tr>
            <tr><th><label for="t">Time</label></th><td><input type="time" id="t" name="time" value={v('time')} /><p class="description">For drop-in, private classes and packages (must match a weekly time).</p></td></tr>
            <tr><th><label for="seats">People</label></th><td><input type="number" id="seats" name="seats" min="1" max="20" value={v('seats', '1')} /></td></tr>
            <tr><th><label for="n">Customer name *</label></th><td><input id="n" name="name" value={v('name')} maxlength={120} /></td></tr>
            <tr><th><label for="e">Customer email *</label></th><td><input type="email" id="e" name="email" value={v('email')} maxlength={200} /></td></tr>
            <tr><th><label for="p">Phone</label></th><td><input id="p" name="phone" value={v('phone')} maxlength={40} /></td></tr>
            <tr><th><label for="code">Code</label></th><td><input id="code" name="code" value={v('code')} maxlength={32} /><p class="description">Optional coupon, gift card or free studio code.</p></td></tr>
            <tr><th><label for="paid">Paid at the studio</label></th><td><span class="wpa-money"><input id="paid" name="paid" inputmode="decimal" value={v('paid')} /></span><p class="description">Cash or e-transfer received. Leave empty to record it as unpaid for now.</p></td></tr>
          </tbody></table></div></div>
          <p><button class="wpa-btn-primary">Add booking</button></p>
        </form>
      </Shell>
    ), status);
  }
  admin.get('/bookings/new', (c) => bookingForm(c));
  admin.post('/bookings/new', async (c) => {
    const b = await c.req.parseBody();
    const values = Object.fromEntries(Object.entries(b).map(([k, v]) => [k, typeof v === 'string' ? v.trim().slice(0, 200) : '']));
    const [kind, ref] = (values.what ?? '').split(':');
    if (!kind || !ref) return bookingForm(c, values, 'Choose what is being booked.', 400);
    if (!values.name || !EMAIL.test(values.email ?? '')) return bookingForm(c, values, 'Enter the customer’s name and a valid email.', 400);
    const seats = Number(values.seats || 1);
    let input: ItemInput;
    if (kind === 'cohort') input = { kind: 'cohort', cohortId: Number(ref), seats };
    else if (kind === 'event') input = { kind: 'event', eventSlug: ref, date: values.date ?? '', seats };
    else if (kind === 'service') input = { kind: 'service', serviceSlug: ref, date: values.date ?? '', time: values.time ?? '', seats };
    else if (kind === 'package') input = { kind: 'package', packageSlug: ref, date: values.date ?? '', time: values.time ?? '' };
    else return bookingForm(c, values, 'Choose what is being booked.', 400);
    const paidRaw = (values.paid ?? '').replace(/[$,\s]/g, '');
    const paid = paidRaw ? Math.round(Number(paidRaw) * 100) : 0;
    if (!Number.isFinite(paid) || paid < 0) return bookingForm(c, values, 'Enter the amount paid, e.g. 350 or 367.50.', 400);
    try {
      const { publicId, price } = await createOrder(c.env, input, { name: values.name, email: values.email.toLowerCase(), phone: values.phone ?? '' }, values.code ?? '');
      const o = (await getOrder(c.env, publicId))!;
      if (paid > price.total) { await abandonOrder(c.env, o); throw new CheckoutError('paid', `That is more than the total (${money(price.total)}).`); }
      // take the coupon use / gift card money / free code exactly as the website checkout does
      if (!(await redeemCode(c.env, o))) { await abandonOrder(c.env, o); throw new CheckoutError('code_invalid', 'That code was just used by someone else.'); }
      // Admin bookings are confirmed even when unpaid; the balance shows on the booking.
      await c.env.DB.prepare('UPDATE orders SET due_now_cents = ? WHERE id = ?').bind(paid, o.id).run();
      await finalizeOrder(c.env, o.id, { provider: 'cash', ref: null, amount: paid });
      if (o.gift_applied_cents + paid < price.total) await c.env.DB.prepare("UPDATE orders SET status = 'part_paid' WHERE id = ?").bind(o.id).run();
      await audit(c, 'create', 'booking', publicId, { what: values.what, date: values.date, time: values.time, seats, paid });
      return c.redirect('/admin/bookings?done=created');
    } catch (e) {
      if (e instanceof CheckoutError) return bookingForm(c, values, e.message, 400);
      throw e;
    }
  });

  // ================================================================ cancel a booking
  admin.post('/bookings/:id{[0-9]+}/cancel', async (c) => {
    const id = Number(c.req.param('id'));
    const row = await c.env.DB.prepare("UPDATE bookings SET status = 'cancelled', cancelled_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ? AND status IN ('confirmed','held','waitlist') RETURNING id, gcal_event_id")
      .bind(id).first<{ id: number; gcal_event_id: string | null }>();
    if (row) {
      await c.env.DB.batch([
        c.env.DB.prepare("INSERT OR IGNORE INTO outbox (kind, dedupe_key, payload) VALUES ('email', ?, ?)").bind(`cancel:${id}`, JSON.stringify({ template: 'booking.cancelled', bookingId: id })),
        c.env.DB.prepare("INSERT OR IGNORE INTO outbox (kind, dedupe_key, payload) VALUES ('gcal_delete', ?, ?)").bind(`gcal-del:${id}`, JSON.stringify({ bookingId: id })),
      ]);
      await audit(c, 'cancel', 'booking', id, {});
    }
    return c.redirect('/admin/bookings?done=saved');
  });

  // ================================================================ pages & text
  const LIST_KEYS = new Set(['overview', 'included', 'paragraphs', 'policy', 'how', 'focus', 'story', 'chips', 'points', 'facts_text', 'more', 'lines', 'images']);
  type Leaf = { path: (string | number)[]; label: string; value: string; long: boolean; list: boolean };
  function leaves(data: any, path: (string | number)[] = [], out: Leaf[] = []): Leaf[] {
    if (typeof data === 'string') {
      out.push({ path, label: path.join(' › '), value: data, long: data.length > 90, list: false });
    } else if (Array.isArray(data)) {
      const key = String(path[path.length - 1] ?? '');
      if (data.every((x) => typeof x === 'string') && (LIST_KEYS.has(key) || data.length > 2)) {
        out.push({ path, label: path.join(' › '), value: data.join('\n'), long: true, list: true });
      } else data.forEach((x, i) => leaves(x, [...path, i], out));
    } else if (data && typeof data === 'object') {
      for (const [k, v] of Object.entries(data)) if (!/(_id|_ids|href|book|slug|kind|accent|price_from)$/.test(k) && k !== 'book') leaves(v, [...path, k], out);
    }
    return out;
  }
  const setAt = (obj: any, path: (string | number)[], value: unknown) => { let t = obj; for (const k of path.slice(0, -1)) t = t[k]; t[path[path.length - 1]] = value; };
  const pretty = (p: (string | number)[]) => p.map((x) => (typeof x === 'number' ? `#${x + 1}` : String(x).replace(/_/g, ' '))).join(' › ');

  admin.get('/pages', async (c) => {
    const { results } = await c.env.DB.prepare('SELECT p.slug, p.title, (SELECT COUNT(*) FROM page_sections s WHERE s.page_slug = p.slug) n FROM pages p ORDER BY CASE p.slug WHEN \'home\' THEN 0 ELSE 1 END, p.slug').all<{ slug: string; title: string; n: number }>();
    return html(c, (
      <Shell title="Pages" user={c.get('admin')} active="pages" flash={c.req.query('done') === 'saved' ? 'Saved. The website shows the change straight away.' : undefined}>
        <p class="wpa-intro">Edit the words on every page. Put a word between *asterisks* in a heading to show it in terracotta italic.</p>
        <div class="wpa-table-wrap"><table class="wpa-table"><thead><tr><th class="primary">Page</th><th>Address</th><th>Sections</th></tr></thead><tbody>
          {results.map((p) => <tr><td class="primary"><strong><a class="row-title" href={`/admin/pages/${encodeURIComponent(p.slug)}`}>{p.title}</a></strong></td><td><a href={`/${p.slug === 'home' ? '' : p.slug}`} target="_blank" rel="noopener">/{p.slug === 'home' ? '' : p.slug}</a></td><td>{p.n}</td></tr>)}
        </tbody></table></div>
      </Shell>
    ));
  });
  const pageEditor = async (c: any, slug: string, error?: string, status = 200) => {
    const env = c.env as Env;
    const page = await env.DB.prepare('SELECT slug, title, meta_description FROM pages WHERE slug = ?').bind(slug).first<{ slug: string; title: string; meta_description: string }>();
    if (!page) return c.redirect('/admin/pages');
    const { results } = await env.DB.prepare('SELECT id, key, kind, visible, data FROM page_sections WHERE page_slug = ? ORDER BY sort').bind(slug).all<{ id: number; key: string; kind: string; visible: number; data: string }>();
    return html(c, (
      <Shell title={`Edit page: ${page.title}`} user={c.get('admin')} active="pages">
        <p class="wpa-back"><a href="/admin/pages">← All pages</a> · <a href={`/${slug === 'home' ? '' : slug}`} target="_blank" rel="noopener">View page ↗</a></p>
        {error && <div class="wpa-notice is-error"><p>{error}</p></div>}
        <form method="post" action={`/admin/pages/${encodeURIComponent(slug)}`} class="wpa-edit-main">
          <input type="hidden" name="vis.sent" value="1" />
          <Box title="Page">
            <table class="wpa-form-table"><tbody>
              <tr><th><label for="pt">Browser title</label></th><td><input id="pt" name="page.title" value={page.title} maxlength={120} /></td></tr>
              <tr><th><label for="pm">Google description</label></th><td><textarea id="pm" name="page.meta" rows={2} maxlength={300}>{page.meta_description}</textarea><p class="description">About 150 characters, shown under the link in Google.</p></td></tr>
            </tbody></table>
          </Box>
          {results.map((s) => (
            <Box title={`${s.key.replace(/[-_]/g, ' ')} section`}>
              {slug === 'home' && <p><label class="wpa-check"><input type="checkbox" name={`vis.${s.id}`} checked={!!s.visible} /> Show this section</label></p>}
              <table class="wpa-form-table"><tbody>
                {leaves(JSON.parse(s.data)).map((l) => (
                  <tr><th><label>{pretty(l.path)}</label></th><td>
                    {l.long ? <textarea name={`f.${s.id}.${JSON.stringify(l.path)}`} rows={l.list ? Math.min(12, l.value.split('\n').length + 1) : 3} maxlength={8000}>{l.value}</textarea>
                      : <input name={`f.${s.id}.${JSON.stringify(l.path)}`} value={l.value} maxlength={300} />}
                    {l.list && <p class="description">One item per line.</p>}
                  </td></tr>
                ))}
              </tbody></table>
            </Box>
          ))}
          <p><button class="wpa-btn-primary">Save changes</button></p>
        </form>
      </Shell>
    ), status);
  };
  admin.get('/pages/:slug{[a-z0-9/-]+}', (c) => pageEditor(c, c.req.param('slug')));
  admin.post('/pages/:slug{[a-z0-9/-]+}', async (c) => {
    const slug = c.req.param('slug');
    const b = await c.req.parseBody();
    const { results } = await c.env.DB.prepare('SELECT id, data FROM page_sections WHERE page_slug = ?').bind(slug).all<{ id: number; data: string }>();
    const stmts: D1PreparedStatement[] = [];
    for (const s of results) {
      const data = JSON.parse(s.data);
      // Only fields that already exist can change (no new keys, no ids/links): safe against crafted form fields.
      for (const l of leaves(data)) {
        const raw = b[`f.${s.id}.${JSON.stringify(l.path)}`];
        if (typeof raw !== 'string') continue;
        const v = raw.replace(/\r/g, '').slice(0, 8000);
        setAt(data, l.path, l.list ? v.split('\n').map((x) => x.trim()).filter(Boolean) : v.trim());
      }
      stmts.push(c.env.DB.prepare('UPDATE page_sections SET data = ?, visible = CASE WHEN ? THEN ? ELSE visible END WHERE id = ?')
        .bind(JSON.stringify(data), slug === 'home' && b['vis.sent'] === '1' ? 1 : 0, b[`vis.${s.id}`] === 'on' ? 1 : 0, s.id));
    }
    const title = String(b['page.title'] ?? '').trim().slice(0, 120);
    if (!title) return pageEditor(c, slug, 'The browser title can’t be empty.', 400);
    stmts.push(c.env.DB.prepare("UPDATE pages SET title = ?, meta_description = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE slug = ?").bind(title, String(b['page.meta'] ?? '').trim().slice(0, 300), slug));
    await c.env.DB.batch(stmts);
    await audit(c, 'update', 'page', slug, {});
    return c.redirect('/admin/pages?done=saved');
  });

  // ================================================================ email preview (sample data)
  admin.get('/notifications/:id{[0-9]+}/preview', async (c) => {
    const t = await c.env.DB.prepare('SELECT subject, html FROM email_templates WHERE id = ?').bind(Number(c.req.param('id'))).first<{ subject: string; html: string }>();
    if (!t) return c.notFound();
    const st = JSON.parse((await c.env.DB.prepare("SELECT value FROM settings WHERE key = 'studio'").first<{ value: string }>())!.value);
    const vars = mailTest.placeholders({ bookingId: 0, orderPublic: 'sample', customer: { name: 'Ana Sample', email: 'ana@example.com' }, what: 'Wheel Throwing – Monday (Beginner/Intermediate)', isEvent: false, cohortId: 1,
      serviceId: 1, date: '2027-01-11', start: '18:00', end: '20:30', weeks: 6, seats: 1, staff: 'Tolu', total: 36750, paid: 36750, packageName: null,
      codes: [{ code: 'PBT-OS-AB12CD', tod: 'morning', expires_at: '2027-01-27T23:59:59Z' }, { code: 'PBT-OS-EF34GH', tod: 'morning', expires_at: '2027-01-27T23:59:59Z' }, { code: 'PBT-OS-JK56LM', tod: 'evening', expires_at: '2027-01-27T23:59:59Z' }] }, st, c.env);
    // Rendered inside a sandboxed iframe (no scripts) so template HTML can't affect the admin.
    const doc = `<!doctype html><meta charset="utf-8"><body style="font-family:Arial,sans-serif;font-size:15px;line-height:1.55;color:#2c2520;padding:16px">${mailTest.fill(t.html, vars)}</body>`;
    return html(c, (
      <Shell title="Email preview" user={c.get('admin')} active="notifications">
        <p class="wpa-back"><a href={`/admin/notifications/${c.req.param('id')}`}>← Back to the email</a></p>
        <Box title={`Subject: ${mailTest.fill(t.subject, vars).replace(/<[^>]+>/g, '')}`}>
          <iframe sandbox="" srcdoc={doc} title="Email preview" style="width:100%;min-height:520px;border:1px solid #dcdcde;background:#fff" />
          <p class="description">Shown with sample details. Real emails also include a calendar file and a link to the booking.</p>
        </Box>
      </Shell>
    ));
  });

  // ================================================================ media library
  const MAX_BYTES = 8 * 1024 * 1024;
  function sniff(buf: Uint8Array): { type: string; ext: string; w: number | null; h: number | null } | null {
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return { type: 'image/png', ext: 'png', w: dv.getUint32(16), h: dv.getUint32(20) };
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
      let i = 2;
      while (i + 9 < buf.length) {
        if (buf[i] !== 0xff) { i++; continue; }
        const m = buf[i + 1];
        if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { type: 'image/jpeg', ext: 'jpg', h: dv.getUint16(i + 5), w: dv.getUint16(i + 7) };
        i += 2 + dv.getUint16(i + 2);
      }
      return { type: 'image/jpeg', ext: 'jpg', w: null, h: null };
    }
    if (String.fromCharCode(...buf.slice(0, 4)) === 'RIFF' && String.fromCharCode(...buf.slice(8, 12)) === 'WEBP') {
      const tag = String.fromCharCode(...buf.slice(12, 16));
      if (tag === 'VP8X') return { type: 'image/webp', ext: 'webp', w: 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16)), h: 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16)) };
      if (tag === 'VP8 ') return { type: 'image/webp', ext: 'webp', w: dv.getUint16(26, true) & 0x3fff, h: dv.getUint16(28, true) & 0x3fff };
      if (tag === 'VP8L') { const v = dv.getUint32(21, true); return { type: 'image/webp', ext: 'webp', w: (v & 0x3fff) + 1, h: ((v >> 14) & 0x3fff) + 1 }; }
      return { type: 'image/webp', ext: 'webp', w: null, h: null };
    }
    return null; // not an image we accept (SVG and anything else is refused)
  }

  admin.get('/media', async (c) => {
    const q = (c.req.query('s') ?? '').trim().slice(0, 80);
    const pageN = Math.max(1, Number(c.req.query('paged') ?? 1) || 1);
    const { results } = await c.env.DB.prepare(
      "SELECT id, COALESCE(thumb_key, r2_key) k, r2_key, alt, width, height FROM media WHERE content_type LIKE 'image/%' AND (alt LIKE ? OR r2_key LIKE ?) ORDER BY id DESC LIMIT 60 OFFSET ?",
    ).bind(`%${q}%`, `%${q}%`, (pageN - 1) * 60).all<{ id: number; k: string; r2_key: string; alt: string; width: number | null; height: number | null }>();
    const flash = { uploaded: 'Uploaded.', saved: 'Saved.' }[c.req.query('done') ?? ''];
    const err = { type: 'Only JPEG, PNG or WebP images are accepted.', size: 'That image is larger than 8 MB.', none: 'Choose an image to upload.' }[c.req.query('err') ?? ''];
    return html(c, (
      <Shell title="Media Library" user={c.get('admin')} active="media" flash={flash}>
        {err && <div class="wpa-notice is-error"><p>{err}</p></div>}
        <Box title="Add new">
          <form method="post" action="/admin/media/upload" enctype="multipart/form-data" class="wpa-upload">
            <input type="file" name="file" accept="image/jpeg,image/png,image/webp" required />
            <input name="alt" placeholder="Describe the photo (for screen readers and Google)" maxlength={200} />
            <button class="wpa-btn-primary">Upload</button>
          </form>
          <p class="description">JPEG, PNG or WebP, up to 8 MB. Tip: photos around 1600 px wide load fastest.</p>
        </Box>
        <form method="get" class="wpa-search"><input type="search" name="s" value={q} placeholder="Search descriptions" /><button class="wpa-btn-secondary">Search</button></form>
        <ul class="wpa-media">
          {results.map((m) => (
            <li>
              <img src={`/media/${m.k}`} alt="" loading="lazy" />
              <form method="post" action={`/admin/media/${m.id}`}>
                <input name="alt" value={m.alt} placeholder="No description yet" maxlength={200} aria-label="Description" />
                <button class="wpa-btn-small">Save</button>
              </form>
              <span class="wpa-media-meta">{m.width && m.height ? `${m.width}×${m.height}` : ''} · #{m.id}</span>
            </li>
          ))}
        </ul>
        <p class="wpa-tablenav">{pageN > 1 && <a href={`/admin/media?paged=${pageN - 1}&s=${encodeURIComponent(q)}`}>‹ Newer</a>} {results.length === 60 && <a href={`/admin/media?paged=${pageN + 1}&s=${encodeURIComponent(q)}`}>Older ›</a>}</p>
      </Shell>
    ));
  });
  admin.post('/media/upload', async (c) => {
    const len = Number(c.req.header('content-length') ?? 0);
    if (len > MAX_BYTES + 64 * 1024) return c.redirect('/admin/media?err=size');
    const b = await c.req.parseBody();
    const file = b.file;
    if (!(file instanceof File) || file.size === 0) return c.redirect('/admin/media?err=none');
    if (file.size > MAX_BYTES) return c.redirect('/admin/media?err=size');
    const buf = new Uint8Array(await file.arrayBuffer());
    const kind = sniff(buf); // trust the bytes, not the file name or browser-declared type
    if (!kind) return c.redirect('/admin/media?err=type');
    const d = new Date();
    const key = `uploads/${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${crypto.randomUUID()}.${kind.ext}`;
    await c.env.MEDIA.put(key, buf, { httpMetadata: { contentType: kind.type, contentDisposition: 'inline' } });
    const alt = String(b.alt ?? '').trim().slice(0, 200);
    const row = await c.env.DB.prepare('INSERT INTO media (r2_key, alt, width, height, bytes, content_type) VALUES (?, ?, ?, ?, ?, ?) RETURNING id')
      .bind(key, alt, kind.w, kind.h, buf.length, kind.type).first<{ id: number }>();
    await audit(c, 'upload', 'media', row?.id, { key, bytes: buf.length });
    return c.redirect('/admin/media?done=uploaded');
  });
  admin.post('/media/:id{[0-9]+}', async (c) => {
    const b = await c.req.parseBody();
    await c.env.DB.prepare('UPDATE media SET alt = ? WHERE id = ?').bind(String(b.alt ?? '').trim().slice(0, 200), Number(c.req.param('id'))).run();
    return c.redirect('/admin/media?done=saved');
  });
}

export type { Child };
