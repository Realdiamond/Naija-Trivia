// Admin → Settings → Site log (owner only): what happened on the website, newest first, from the server and from
// customers' phones and computers. When a customer calls, search their email or order code and read it step by step:
// "Pay pressed → card box did not load", "Paid CA$75 → Email sent: Your booking is confirmed", …
// Lines are kept 90 days (see lib/sitelog.ts). Also: "Use these details" on a customer's "Also booked as" box.
import type { Hono } from 'hono';
import type { Env } from '../env';
import type { AdminUser } from '../lib/auth';
import { normPhone } from '../lib/format';
import { AREAS, KEEP_DAYS } from '../lib/sitelog';
import { audit } from './crud';
import { Box, Pill, Shell } from './shell';

type Ctx = { Bindings: Env; Variables: { admin: AdminUser } };
const html = (c: any, node: any, status = 200) => c.html('<!doctype html>' + node, status);
const PER_PAGE = 50;

type Line = { id: number; at: string; level: 'info' | 'warn' | 'error'; source: string; area: string; event: string; message: string; order_code: string | null; email: string | null; path: string | null; device: string | null; detail: string | null; customer_id: number | null };

const AREA_LABEL: Record<string, string> = { checkout: 'Checkout', payment: 'Payment', booking: 'Booking', email: 'Email', calendar: 'Calendar', site: 'Website', admin: 'Admin', login: 'Login' };
const LEVELS = [
  { key: '', label: 'Everything' },
  { key: 'problems', label: 'Problems' },
  { key: 'error', label: 'Errors only' },
] as const;
const TONE = { info: 'grey', warn: 'amber', error: 'red' } as const;
const WORD = { info: 'Info', warn: 'Warning', error: 'Error' } as const;

const stamp = (iso: string, tz: string) => {
  const d = new Date(iso);
  return isNaN(+d) ? iso : new Intl.DateTimeFormat('en-CA', { timeZone: tz, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' }).format(d);
};
const details = (s: string | null): [string, string][] => {
  if (!s) return [];
  try { return Object.entries(JSON.parse(s) as Record<string, unknown>).map(([k, v]) => [k.replace(/_/g, ' '), String(v)]); } catch { return [['detail', s]]; }
};

export function registerSiteLog(admin: Hono<Ctx>) {
  const ownerOnly = (c: any) => (c.get('admin').role === 'owner' ? null : c.text('Only the studio owner can see the site log.', 403));

  admin.get('/site-log', async (c) => {
    const no = ownerOnly(c); if (no) return no;
    const env = c.env;
    const q = (c.req.query('q') ?? '').trim().slice(0, 200);
    const level = LEVELS.some((l) => l.key === c.req.query('level')) ? c.req.query('level')! : '';
    const area = (AREAS as readonly string[]).includes(c.req.query('area') ?? '') ? c.req.query('area')! : '';
    const page = Math.max(1, Math.min(1000, Number(c.req.query('page')) || 1));
    const where: string[] = [], binds: unknown[] = [];
    if (q) { where.push('(l.email = ? OR l.order_code = ? OR l.message LIKE ? OR l.email LIKE ?)'); binds.push(q.toLowerCase(), q, `%${q}%`, `%${q.toLowerCase()}%`); }
    if (level === 'problems') where.push("l.level IN ('warn','error')");
    if (level === 'error') where.push("l.level = 'error'");
    if (area) { where.push('l.area = ?'); binds.push(area); }
    const W = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = (await env.DB.prepare(`SELECT COUNT(*) n FROM site_log l ${W}`).bind(...binds).first<{ n: number }>())?.n ?? 0;
    const lines = (await env.DB.prepare(
      `SELECT l.id, l.at, l.level, l.source, l.area, l.event, l.message, l.order_code, l.email, l.path, l.device, l.detail, cu.id customer_id
         FROM site_log l LEFT JOIN customers cu ON cu.email = l.email ${W} ORDER BY l.id DESC LIMIT ? OFFSET ?`,
    ).bind(...binds, PER_PAGE, (page - 1) * PER_PAGE).all<Line>()).results;
    const since = new Date(Date.now() - 86400_000).toISOString().slice(0, 19) + 'Z';
    const day = await env.DB.prepare("SELECT SUM(level = 'error') e, SUM(level = 'warn') w, COUNT(*) n FROM site_log WHERE at >= ?").bind(since).first<{ e: number | null; w: number | null; n: number }>();
    const pages = Math.max(1, Math.ceil(total / PER_PAGE));
    const link = (o: Record<string, string | number>) => {
      const p = new URLSearchParams({ ...(q ? { q } : {}), ...(level ? { level } : {}), ...(area ? { area } : {}) });
      for (const [k, v] of Object.entries(o)) { if (v === '' || v === 1 && k === 'page') p.delete(k); else p.set(k, String(v)); }
      const s = p.toString();
      return `/admin/site-log${s ? `?${s}` : ''}`;
    };
    const tz = env.TIMEZONE;

    return html(c, (
      <Shell title="Site log" user={c.get('admin')} active="site-log">
        <p class="wpa-intro">Everything that happened on the website: bookings started, payments, emails, calendar updates, and problems seen on customers’ phones and computers (a card box that would not load, a declined card, a page error). When a customer calls, search their <b>email</b> or <b>order code</b>. Lines are kept {KEEP_DAYS} days. Card numbers and passwords are never recorded.</p>
        <div class="sl-sum">
          <a class={`sl-stat${(day?.e ?? 0) > 0 ? ' is-red' : ''}`} href={link({ level: 'error', page: 1 })}><b>{day?.e ?? 0}</b><span>errors in the last 24 hours</span></a>
          <a class={`sl-stat${(day?.w ?? 0) > 0 ? ' is-amber' : ''}`} href={link({ level: 'problems', page: 1 })}><b>{day?.w ?? 0}</b><span>warnings in the last 24 hours</span></a>
          <span class="sl-stat"><b>{day?.n ?? 0}</b><span>lines in the last 24 hours</span></span>
        </div>
        <form class="sl-filters" method="get" action="/admin/site-log" role="search">
          <label class="sl-q"><span class="screen-reader-text">Search</span><input type="search" name="q" value={q} placeholder="Customer email, order code or words" autocomplete="off" /></label>
          <label><span class="screen-reader-text">Show</span><select name="level">{LEVELS.map((l) => <option value={l.key} selected={l.key === level}>{l.label}</option>)}</select></label>
          <label><span class="screen-reader-text">Area</span><select name="area"><option value="">All areas</option>{AREAS.map((a) => <option value={a} selected={a === area}>{AREA_LABEL[a]}</option>)}</select></label>
          <button class="wpa-btn-secondary">Search</button>
          {(q || level || area) && <a class="sl-clear" href="/admin/site-log">Clear</a>}
        </form>
        {lines.length === 0 ? (
          <Box><p class="wpa-muted sl-none">{q || level || area ? 'Nothing matches. Try a shorter search, or “Everything”.' : 'Nothing recorded yet. Lines appear here as people use the website.'}</p></Box>
        ) : (
          <div class="wpa-box sl-box">
            <p class="sl-count">{total.toLocaleString('en-CA')} line{total === 1 ? '' : 's'}{q ? <> for “{q}”</> : ''} · newest first</p>
            <ol class="sl-list">
              {lines.map((l) => {
                const extra = details(l.detail);
                return (
                  <li class={`sl-line is-${l.level}`}>
                    <details>
                      <summary>
                        <span class="sl-dot" aria-hidden="true" />
                        <span class="sl-when">{stamp(l.at, tz)}</span>
                        <span class="sl-main">
                          <span class="sl-msg">{l.message}</span>
                          <span class="sl-meta">
                            <Pill tone={TONE[l.level]}>{WORD[l.level]}</Pill>
                            <span>{AREA_LABEL[l.area] ?? l.area}</span>
                            {l.email && <span class="sl-who">{l.email}</span>}
                            {l.order_code && <span class="sl-code">Order {l.order_code.slice(0, 8).toUpperCase()}</span>}
                            {l.source === 'browser' && <span>From the customer’s {l.device ? l.device : 'browser'}</span>}
                          </span>
                        </span>
                      </summary>
                      <dl class="sl-detail">
                        <div><dt>Time</dt><dd>{stamp(l.at, tz)} ({l.at})</dd></div>
                        <div><dt>Kind</dt><dd><code>{l.event}</code> · {l.source === 'browser' ? 'reported by the customer’s browser' : 'recorded by the website'}</dd></div>
                        {l.path && <div><dt>Page</dt><dd><code>{l.path}</code></dd></div>}
                        {l.device && <div><dt>Device</dt><dd>{l.device}</dd></div>}
                        {extra.map(([k, v]) => <div><dt>{k}</dt><dd>{v}</dd></div>)}
                        {(l.email || l.order_code || l.customer_id) && (
                          <div class="sl-links"><dt>See also</dt><dd>
                            {[
                              l.email && <a href={link({ q: l.email, level: '', area: '', page: 1 })}>Everything for {l.email}</a>,
                              l.order_code && <a href={link({ q: l.order_code, level: '', area: '', page: 1 })}>Everything for this order</a>,
                              l.order_code && <a href={`/order/${l.order_code}`} target="_blank" rel="noopener">Customer’s booking page ↗</a>,
                              l.customer_id && <a href={`/admin/customers/${l.customer_id}`}>Customer</a>,
                            ].filter(Boolean).map((a, i) => <>{i > 0 && ' · '}{a}</>)}
                          </dd></div>
                        )}
                      </dl>
                    </details>
                  </li>
                );
              })}
            </ol>
            {pages > 1 && (
              <nav class="sl-pager" aria-label="Pages">
                {page > 1 ? <a class="wpa-btn-small" href={link({ page: page - 1 })}>← Newer</a> : <span />}
                <span>Page {page} of {pages}</span>
                {page < pages ? <a class="wpa-btn-small" href={link({ page: page + 1 })}>Older →</a> : <span />}
              </nav>
            )}
          </div>
        )}
      </Shell>
    ));
  });

  // a customer's "Also booked as" → "Use these details": only a name and phone that were really typed on one of
  // this customer's own orders can be chosen
  admin.post('/customers/:id{[0-9]+}/use-details', async (c) => {
    const id = Number(c.req.param('id'));
    const b = await c.req.parseBody();
    const name = typeof b.name === 'string' ? b.name.trim().slice(0, 120) : '';
    const phone = typeof b.phone === 'string' ? b.phone.trim().slice(0, 40) : '';
    const real = await c.env.DB.prepare('SELECT 1 FROM orders WHERE customer_id = ? AND contact_name = ? AND COALESCE(contact_phone, \'\') = ? LIMIT 1').bind(id, name, phone).first();
    if (!name || !real || (phone && normPhone(phone) === null)) return c.redirect(`/admin/customers/${id}`);
    const old = await c.env.DB.prepare('SELECT name, phone FROM customers WHERE id = ?').bind(id).first<{ name: string; phone: string | null }>();
    await c.env.DB.prepare('UPDATE customers SET name = ?, phone = COALESCE(NULLIF(?, \'\'), phone) WHERE id = ?').bind(name, phone, id).run();
    await audit(c, 'update', 'customers', id, { name, phone: phone || undefined, was: old });
    return c.redirect(`/admin/customers/${id}?done=saved`);
  });
}
