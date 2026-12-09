import { APPLE_PAY_PATH, applePayFile } from './booking/applepay';
import { Hono } from 'hono';
import type { Env } from './env';
import { getFromPrices, getMarquee, getMediaMap, getPage, getSettings, getUpcomingCohorts } from './db/content';
import { pagePrices } from './db/prices';
import { Layout } from './views/layout';
import { HomePage, NotFound } from './views/home';
import admin from './admin';
import site from './public';
import book from './booking/routes';
import { expireHolds } from './booking/orders';
import { enqueueFollowUps, enqueueReminders, notifyWaitlist, processOutbox } from './notify/outbox';
import { serveStatic } from './static';
import { refreshBusy } from './notify/gconnect';
import { registerCalendarPublic } from './admin/calendar';
import { clientIp, rateLimited, sameOrigin, securityHeaders } from './lib/security';
import { activeShortcuts, countVisit, getShortcutBySlug, nextDates } from './db/shortcuts';
import { currentAdmin } from './lib/auth';
import { cleanCode } from './booking/printed';
import { noteProblem, watchHealth } from './lib/watch';
import { BROWSER_EVENTS, siteLog, trimSiteLog } from './lib/sitelog';

const app = new Hono<{ Bindings: Env }>();
app.use('*', securityHeaders);

// www.potterybytolu.com → potterybytolu.com (one address for visitors and search engines)
app.use('*', async (c, next) => {
  const u = new URL(c.req.url);
  if (u.hostname.startsWith('www.') && (c.req.method === 'GET' || c.req.method === 'HEAD')) { u.hostname = u.hostname.slice(4); return c.redirect(u.toString(), 301); }
  await next();
});

// The preview site must not compete with potterybytolu.com in search results.
app.use('*', async (c, next) => {
  await next();
  if (hidden(c)) c.res.headers.set('X-Robots-Tag', 'noindex, nofollow');
});
// Draft preview for the visual editor: a signed-in admin opening a page with ?ve=1 sees its unpublished changes.
// Never cached, never indexed, and only framed by this site. Everyone else gets the normal page.
app.use('*', async (c, next) => {
  if (c.req.method !== 'GET' || c.req.query('ve') !== '1' || c.req.path.startsWith('/admin')) return next();
  const slug = c.req.path === '/' ? 'home' : c.req.path.slice(1).replace(/\/$/, '');
  if (!/^[a-z0-9/-]{1,80}$/.test(slug) || !(await currentAdmin(c as any))) return next();
  const { results } = await c.env.DB.prepare("SELECT page_slug, data FROM page_drafts WHERE page_slug IN (?, '__site')").bind(slug).all<{ page_slug: string; data: string }>();
  const pick = (k: string) => { const r = results.find((x) => x.page_slug === k); return r ? JSON.parse(r.data) : null; };
  c.env = { ...c.env, VE: { slug, page: pick(slug), site: pick('__site') } };
  await next();
  c.res.headers.set('Cache-Control', 'no-store');
  c.res.headers.set('X-Robots-Tag', 'noindex, nofollow');
});
// The QR code on a printed gift card (same address as the cards printed on the old website, so those keep working):
// the studio owner lands on that card in the admin to activate or hand it over; everyone else sees the classes.
app.use('*', async (c, next) => {
  const raw = c.req.method === 'GET' && !c.req.path.startsWith('/admin') ? c.req.query('pbt_card') : undefined;
  if (raw === undefined) return next();
  const user = await currentAdmin(c as any);
  c.header('Cache-Control', 'no-store');
  if (user?.role === 'owner') return c.redirect(`/admin/printed-cards?card=${encodeURIComponent(cleanCode(raw))}`);
  return c.redirect('/classes');
});
// Apple Pay: the domain check file Square gives the studio (uploaded on Admin → Settings → Connections)
app.get(APPLE_PAY_PATH, async (c) => {
  const f = await applePayFile(c.env);
  if (!f) return c.text('Not found', 404);
  return new Response(f.file, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=300' } });
});
app.get('/robots.txt', (c) =>
  c.text(hidden(c) ? 'User-agent: *\nDisallow: /\n' : `User-agent: *\nDisallow: /admin\nDisallow: /book/\nDisallow: /order/\nDisallow: /api/\n\nSitemap: ${siteUrl(c).replace(/\/$/, '')}/sitemap.xml\n`));

app.get('/styles.css', (c) => serveStatic(c.req.path, c.req.raw).then((r) => r ?? c.notFound()));
app.get('/admin.css', (c) => serveStatic(c.req.path, c.req.raw).then((r) => r ?? c.notFound()));
app.get('/editor.css', (c) => serveStatic(c.req.path, c.req.raw).then((r) => r ?? c.notFound()));
app.get('/phone.css', (c) => serveStatic(c.req.path, c.req.raw).then((r) => r ?? c.notFound()));
app.get('/fonts/:file', (c) => serveStatic(c.req.path, c.req.raw).then((r) => r ?? c.notFound()));
app.get('/js/:file', (c) => serveStatic(c.req.path, c.req.raw).then((r) => r ?? c.notFound()));
app.get('/brand/:file', (c) => serveStatic(c.req.path, c.req.raw).then((r) => r ?? c.notFound()));

app.route('/admin', admin);
registerCalendarPublic(app); // Google sign-in answer and the instructors' one-time connect links

// Ad links: /go/<name> counts the visit and opens the homepage with that shortcut first.
// Tracking parameters from the ad (utm_*, fbclid, gclid) are passed through.
app.get('/go/:slug{[A-Za-z0-9-]{1,40}}', async (c) => {
  const s = await getShortcutBySlug(c.env, c.req.param('slug').toLowerCase());
  const url = new URL('/', c.req.url);
  for (const [k, v] of new URL(c.req.url).searchParams) url.searchParams.set(k, v);
  if (s) {
    if (!(await rateLimited(c.env, `go:${clientIp(c.req.raw)}`, 30, 600))) c.executionCtx.waitUntil(countVisit(c.env, s.id, 'ad_visits'));
    url.searchParams.set('shortcut', s.slug);
  }
  return c.redirect(url.pathname + url.search + url.hash, 302);
});
// The "Book now" button of a shortcut: counts the tap, then goes to the booking page.
app.get('/go/:slug{[A-Za-z0-9-]{1,40}}/book', async (c) => {
  const s = await getShortcutBySlug(c.env, c.req.param('slug').toLowerCase());
  if (!s) return c.redirect('/', 302);
  if (!(await rateLimited(c.env, `go:${clientIp(c.req.raw)}`, 30, 600))) c.executionCtx.waitUntil(countVisit(c.env, s.id, 'book_clicks'));
  return c.redirect(s.target_url, 302);
});

app.get('/', async (c) => {
  const env = c.env;
  const [settings, page, marquee, fromPrices, shortcuts] = await Promise.all([
    getSettings(env), getPage(env, 'home'), getMarquee(env), getFromPrices(env), activeShortcuts(env, c.req.query('shortcut')),
  ]);
  if (!page) return c.notFound();
  const cohortSection = page.sections.find((s) => s.kind === 'cohorts');
  const cohorts = cohortSection ? await getUpcomingCohorts(env, cohortSection.data.limit ?? 6) : [];

  const svcCards = page.sections.filter((s) => s.kind === 'services').flatMap((s) => (s.data.groups ?? []).flatMap((g: any) => g.cards ?? []));
  const mediaIds = page.sections.flatMap((s) => [s.data.image_id, s.data.inset_image_id, ...(s.data.media_ids ?? []), ...(s.data.cards ?? []).map((x: any) => x.image_id)]).concat(svcCards.map((x: any) => x.image_id));
  const [media, next, prices] = await Promise.all([getMediaMap(env, [...mediaIds, ...shortcuts.list.map((x) => x.image_id)]), nextDates(env, shortcuts.list),
    pagePrices(env, svcCards.map((x: any) => String(x.href ?? '').replace(/^\//, '')))]);

  // Always fresh, so changes made in the admin show immediately.
  c.header('Cache-Control', 'no-cache');
  return c.html(
    '<!doctype html>' +
      (
        <Layout settings={settings} title={page.title} description={page.meta_description} path="/" siteUrl={siteUrl(c)} noindex={env.ENVIRONMENT === 'preview'}>
          <HomePage sections={page.sections} ctx={{ settings, media, marquee, cohorts, fromPrices, pagePrices: prices, shortcuts: { ...shortcuts, next, media } }} />
        </Layout>
      ),
  );
});

// Media from R2 (keys mirror the old /wp-content/uploads/ structure).
app.get('/media/*', async (c) => {
  let key = '';
  try { key = decodeURIComponent(c.req.path.slice('/media/'.length)); } catch { return c.notFound(); }
  if (!key || key.includes('..')) return c.notFound();
  const obj = await c.env.MEDIA.get(key, { onlyIf: c.req.raw.headers });
  if (!obj) return c.notFound();
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set('ETag', obj.httpEtag);
  headers.set('Cache-Control', 'public, max-age=31536000, immutable');
  if (!('body' in obj) || !obj.body) return new Response(null, { status: 304, headers });
  return new Response(obj.body, { headers });
});

app.route('/', book);
app.route('/', site);

app.get('/healthz', async (c) => {
  const row = await c.env.DB.prepare('SELECT 1 AS ok').first<{ ok: number }>();
  return c.json({ ok: row?.ok === 1 });
});

// Sitemap for search engines: every published page.
app.get('/sitemap.xml', async (c) => {
  const { results } = await c.env.DB.prepare("SELECT slug, updated_at FROM pages WHERE published = 1 AND slug <> 'gift-card-design' ORDER BY slug").all<{ slug: string; updated_at: string }>();
  const base = siteUrl(c).replace(/\/$/, '');
  const urls = results.map((p) => `<url><loc>${base}${p.slug === 'home' ? '/' : '/' + p.slug}</loc><lastmod>${p.updated_at.slice(0, 10)}</lastmod></url>`).join('');
  return c.body(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`, 200, { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
});

// A customer's phone or computer reporting a problem nobody would otherwise see (the card box did not load, a script
// error, a declined card, ...). Only known kinds are accepted, only from this site's own pages, at most 20 per
// 10 minutes from one address, and small. Stored in the site log (Admin → Site log).
app.post('/api/log', async (c) => {
  if (!sameOrigin(c.req.raw)) return c.json({ ok: false }, 403);
  if (await rateLimited(c.env, `log:${clientIp(c.req.raw)}`, 20, 600)) return c.json({ ok: false }, 429);
  const text = await c.req.text().catch(() => '');
  if (!text || text.length > 4000) return c.json({ ok: false }, 413);
  let b: Record<string, unknown>;
  try { b = JSON.parse(text); } catch { return c.json({ ok: false }, 400); }
  const kind = typeof b?.event === 'string' ? BROWSER_EVENTS[b.event] : undefined;
  if (!kind || !Object.hasOwn(BROWSER_EVENTS, b.event as string)) return c.json({ ok: false }, 400);
  const detail: Record<string, string | number | boolean> = {};
  if (b.detail && typeof b.detail === 'object') {
    for (const [k, v] of Object.entries(b.detail as Record<string, unknown>).slice(0, 10)) {
      if (/^[a-zA-Z_]{1,30}$/.test(k) && ['string', 'number', 'boolean'].includes(typeof v)) detail[k] = typeof v === 'string' ? v.slice(0, 200) : (v as number | boolean);
    }
  }
  const msg = typeof b.message === 'string' ? b.message.slice(0, 300) : '';
  await siteLog(c.env, {
    source: 'browser', level: kind.level, area: kind.area, event: b.event as string, message: msg ? `${kind.text}: ${msg}` : kind.text,
    order: b.order as string, email: b.email as string, path: typeof b.page === 'string' && b.page.startsWith('/') ? b.page : null,
    ua: c.req.header('user-agent'), detail: Object.keys(detail).length ? detail : null,
  });
  return c.json({ ok: true });
});

// Friendly "page not found" and error pages.
app.notFound(async (c) => {
  if (c.req.path.startsWith('/api/') || c.req.path.startsWith('/media/')) return c.text('Not found', 404);
  const settings = await getSettings(c.env);
  return c.html('<!doctype html>' + (
    <Layout settings={settings} title={`Page not found — ${settings.studio.short_name}`} path={c.req.path} siteUrl={siteUrl(c)} noindex>
      <NotFound />
    </Layout>
  ), 404);
});
app.onError(async (err, c) => {
  const message = String((err as Error)?.message ?? err).slice(0, 300);
  console.log(JSON.stringify({ event: 'unhandled_error', path: c.req.path, method: c.req.method, error: message }));
  await noteProblem(c.env, 'error', c.req.path, message); // counted for the dashboard and the owners' alert
  await siteLog(c.env, { level: 'error', area: c.req.path.startsWith('/admin') ? 'admin' : c.req.path.startsWith('/api/') || c.req.path.startsWith('/book') || c.req.path.startsWith('/order') ? 'checkout' : 'site',
    event: 'server_error', message: `The page failed: ${message}`, path: c.req.path, ua: c.req.header('user-agent'),
    order: /^\/(?:api\/)?orders?\/([A-Za-z0-9_-]{8,32})/.exec(c.req.path)?.[1] ?? null, detail: { method: c.req.method, stack: String((err as Error)?.stack ?? '').split('\n').slice(1, 4).join(' | ').slice(0, 400) } });
  if (c.req.path.startsWith('/api/')) return c.json({ error: 'Something went wrong. Please try again.' }, 500);
  return c.html('<!doctype html><html lang="en-CA"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Something went wrong</title><link rel="stylesheet" href="/styles.css"><body><section class="section"><div class="wrap narrow"><p class="eyebrow">Sorry</p><h1>Something went wrong</h1><p class="lead">Please try again in a moment. If you were paying, check your email before trying again — you will not be charged twice.</p><a class="btn btn-primary" href="/">Back to the homepage</a></div></section></body></html>', 500);
});

/** Hidden from search engines: the preview, and any *.workers.dev address (only the real domain is indexed). */
function hidden(c: { env: Env; req: { url: string } }) {
  return c.env.ENVIRONMENT === 'preview' || new URL(c.req.url).hostname.endsWith('.workers.dev');
}
function siteUrl(c: { env: Env; req: { url: string } }) {
  return c.env.PUBLIC_URL || new URL(c.req.url).origin;
}

export default {
  fetch: app.fetch,
  // Every 5 minutes: release unpaid holds, queue 5 pm reminders, send emails and calendar updates.
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil((async () => {
      // each step isolated: one failing never stops the others
      for (const step of [watchHealth, expireHolds, notifyWaitlist, enqueueReminders, enqueueFollowUps, processOutbox, refreshBusy, trimSiteLog]) {
        try { await step(env); } catch (e) {
          console.log(JSON.stringify({ event: 'cron_step_failed', step: step.name, error: String(e).slice(0, 300) }));
          await siteLog(env, { level: 'error', area: 'site', event: 'job_step_failed', message: `The scheduled job step “${step.name}” failed: ${String(e).slice(0, 300)}` });
        }
      }
    })());
  },
} satisfies ExportedHandler<Env>;
