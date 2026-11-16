import { Hono } from 'hono';
import type { Env } from './env';
import { getFromPrices, getMarquee, getMediaMap, getPage, getSettings, getUpcomingCohorts } from './db/content';
import { Layout, NAV } from './views/layout';
import { ComingSoon, HomePage } from './views/home';

const app = new Hono<{ Bindings: Env }>();

app.get('/', async (c) => {
  const env = c.env;
  const [settings, page, marquee, fromPrices] = await Promise.all([
    getSettings(env), getPage(env, 'home'), getMarquee(env), getFromPrices(env),
  ]);
  if (!page) return c.notFound();
  const cohortSection = page.sections.find((s) => s.kind === 'cohorts');
  const cohorts = cohortSection ? await getUpcomingCohorts(env, cohortSection.data.limit ?? 6) : [];

  const mediaIds = page.sections.flatMap((s) => [s.data.image_id, s.data.inset_image_id, ...(s.data.media_ids ?? []), ...(s.data.cards ?? []).map((x: any) => x.image_id)]);
  const media = await getMediaMap(env, mediaIds);

  c.header('Cache-Control', 'public, max-age=60');
  return c.html(
    '<!doctype html>' +
      (
        <Layout settings={settings} title={page.title} description={page.meta_description} path="/" siteUrl={env.SITE_URL}>
          <HomePage sections={page.sections} ctx={{ settings, media, marquee, cohorts, fromPrices }} />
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

app.get('/healthz', async (c) => {
  const row = await c.env.DB.prepare('SELECT 1 AS ok').first<{ ok: number }>();
  return c.json({ ok: row?.ok === 1 });
});

// Placeholders until each page is built (after homepage approval).
const PLACEHOLDERS: Record<string, string> = Object.fromEntries([
  ...NAV.map((n) => [n.href, n.label]),
  ['/portfolio', 'Portfolio'], ['/feedback', 'Feedback'], ['/refund-policy', 'Refund policy'], ['/privacy', 'Privacy policy'],
]);
app.get('*', async (c) => {
  const path = c.req.path.replace(/\/+$/, '') || '/';
  const base = '/' + (path.split('/')[1] ?? '');
  const title = PLACEHOLDERS[path] ?? (path.startsWith('/book/') ? 'Booking' : PLACEHOLDERS[base]);
  if (!title) return c.notFound();
  const settings = await getSettings(c.env);
  c.status(200);
  return c.html('<!doctype html>' + (
    <Layout settings={settings} title={`${title} — ${settings.studio.short_name}`} path={path} siteUrl={c.env.SITE_URL}>
      <ComingSoon title={title} />
    </Layout>
  ));
});

export default app;
