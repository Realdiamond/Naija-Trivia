import { Hono } from 'hono';
import type { Env } from './env';
import { getFromPrices, getMarquee, getMediaMap, getPage, getSettings, getUpcomingCohorts } from './db/content';
import { Layout, NAV } from './views/layout';
import { ComingSoon, HomePage } from './views/home';
import admin from './admin';
import site from './public';
import book from './booking/routes';
import { expireHolds } from './booking/orders';
import { enqueueReminders, processOutbox } from './notify/outbox';
import { serveStatic } from './static';
import { securityHeaders } from './lib/security';
import { activeShortcuts, countVisit, getShortcutBySlug, nextDates } from './db/shortcuts';

const app = new Hono<{ Bindings: Env }>();
app.use('*', securityHeaders);

// The preview site must not compete with potterybytolu.com in search results.
app.use('*', async (c, next) => {
  await next();
  if (c.env.ENVIRONMENT === 'preview') c.res.headers.set('X-Robots-Tag', 'noindex, nofollow');
});
app.get('/robots.txt', (c) =>
  c.text(c.env.ENVIRONMENT === 'preview' ? 'User-agent: *\nDisallow: /\n' : 'User-agent: *\nDisallow: /admin\n'));

app.get('/styles.css', (c) => serveStatic(c.req.path, c.req.raw).then((r) => r ?? c.notFound()));
app.get('/admin.css', (c) => serveStatic(c.req.path, c.req.raw).then((r) => r ?? c.notFound()));
app.get('/fonts/:file', (c) => serveStatic(c.req.path, c.req.raw).then((r) => r ?? c.notFound()));
app.get('/js/:file', (c) => serveStatic(c.req.path, c.req.raw).then((r) => r ?? c.notFound()));
app.get('/brand/:file', (c) => serveStatic(c.req.path, c.req.raw).then((r) => r ?? c.notFound()));

app.route('/admin', admin);

// Ad links: /go/<name> counts the visit and opens the homepage with that shortcut first.
// Tracking parameters from the ad (utm_*, fbclid, gclid) are passed through.
app.get('/go/:slug{[A-Za-z0-9-]{1,40}}', async (c) => {
  const s = await getShortcutBySlug(c.env, c.req.param('slug').toLowerCase());
  const url = new URL('/', c.req.url);
  for (const [k, v] of new URL(c.req.url).searchParams) url.searchParams.set(k, v);
  if (s) {
    c.executionCtx.waitUntil(countVisit(c.env, s.id, 'ad_visits'));
    url.searchParams.set('shortcut', s.slug);
  }
  return c.redirect(url.pathname + url.search + url.hash, 302);
});
// The "Book now" button of a shortcut: counts the tap, then goes to the booking page.
app.get('/go/:slug{[A-Za-z0-9-]{1,40}}/book', async (c) => {
  const s = await getShortcutBySlug(c.env, c.req.param('slug').toLowerCase());
  if (!s) return c.redirect('/', 302);
  c.executionCtx.waitUntil(countVisit(c.env, s.id, 'book_clicks'));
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

  const mediaIds = page.sections.flatMap((s) => [s.data.image_id, s.data.inset_image_id, ...(s.data.media_ids ?? []), ...(s.data.cards ?? []).map((x: any) => x.image_id)]);
  const [media, next] = await Promise.all([getMediaMap(env, [...mediaIds, ...shortcuts.list.map((x) => x.image_id)]), nextDates(env, shortcuts.list)]);

  // Always fresh, so changes made in the admin show immediately.
  c.header('Cache-Control', 'no-cache');
  return c.html(
    '<!doctype html>' +
      (
        <Layout settings={settings} title={page.title} description={page.meta_description} path="/" siteUrl={siteUrl(c)} noindex={env.ENVIRONMENT === 'preview'}>
          <HomePage sections={page.sections} ctx={{ settings, media, marquee, cohorts, fromPrices, shortcuts: { ...shortcuts, next, media } }} />
        </Layout>
      ),
  );
});

// Media from R2 (keys mirror the old /wp-content/uploads/ structure).
app.get('/media/*', async (c) => {
  const key = decodeURIComponent(c.req.path.slice('/media/'.length));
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

// Placeholders until each page is built (after homepage approval).
const PLACEHOLDERS: Record<string, string> = { '/privacy': 'Privacy policy' };
app.get('*', async (c) => {
  const path = c.req.path.replace(/\/+$/, '') || '/';
  const base = '/' + (path.split('/')[1] ?? '');
  const title = PLACEHOLDERS[path] ?? PLACEHOLDERS[base];
  if (!title) return c.notFound();
  const settings = await getSettings(c.env);
  c.status(200);
  return c.html('<!doctype html>' + (
    <Layout settings={settings} title={`${title} — ${settings.studio.short_name}`} path={path} siteUrl={siteUrl(c)} noindex={c.env.ENVIRONMENT === 'preview'}>
      <ComingSoon title={title} />
    </Layout>
  ));
});

function siteUrl(c: { env: Env; req: { url: string } }) {
  return c.env.PUBLIC_URL || new URL(c.req.url).origin;
}

export default {
  fetch: app.fetch,
  // Every 5 minutes: release unpaid holds, queue 5 pm reminders, send emails and calendar updates.
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil((async () => {
      // each step isolated: one failing never stops the others
      for (const step of [expireHolds, enqueueReminders, processOutbox]) {
        try { await step(env); } catch (e) { console.log(JSON.stringify({ event: 'cron_step_failed', step: step.name, error: String(e).slice(0, 300) })); }
      }
    })());
  },
} satisfies ExportedHandler<Env>;
