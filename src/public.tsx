// Public inner pages: classes, events, open studio, glaze lab, gift cards, about, portfolio, contact, feedback, refund policy.
import { isEmail } from './notify/mime';
import { Hono, type Context } from 'hono';
import type { Env } from './env';
import { getMediaMap, getPage, getSettings, type SiteSettings } from './db/content';
import {
  cohortsFor, eventsBy, getSetting, livePackages, occurrencesFor, portfolio, saveMessage, servicesBy, staffFor, windowsFor,
} from './db/catalog';
import { Layout } from './views/layout';
import { DetailPage } from './views/detail';
import { GiftCardsPage2, ListPage2, OpenStudioPage2 } from './views/booking-pages';
import { formatDate, formatTime, todayIn } from './lib/format';
import { clientIp, rateLimited, sameOrigin } from './lib/security';
import {
  AboutPage, ContactPage, FeedbackPage, GlazeLabPage, PolicyPage, PortfolioPage,
  type DetailBooking, type DetailData, type ListCard,
} from './views/pages';

const site = new Hono<{ Bindings: Env }>();

// ------------------------------------------------------------------ old WordPress addresses → new pages (keeps links and search results working)
const REDIRECTS: Record<string, string> = {
  '/classes/wheel-throwing-beginners': '/classes/wheel-throwing',
  '/classes/pottery-beginner': '/classes/wheel-throwing',
  '/classes/self-guided': '/classes/open-studio-pass',
  '/events-workshops': '/events',
  '/eventsworkshops': '/events',
  '/event-workshop/birthday-party-pottery': '/events/birthday-party',
  '/event-workshop/private-group-events': '/events/private-group-events',
  '/event-workshop/hand-building-workshop': '/events/hand-building-workshop',
  '/event-workshop/nerikomi-workshop': '/events/nerikomi-workshop',
  '/event-workshop/advanced-throwing': '/events/advanced-throwing',
  '/openstudio': '/open-studio',
  '/glazelab': '/glaze-lab',
  '/giftcards': '/gift-cards',
  '/aboutme': '/about',
  '/refund_returns': '/refund-policy',
  '/refund_return': '/refund-policy',
  '/glaze-club': '/glaze-lab',
  '/events-workshop': '/events',
  '/shop': '/gift-cards',
};
site.use('*', async (c, next) => {
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD') return next();
  const path = c.req.path.replace(/\/+$/, '') || '/';
  const to = REDIRECTS[path];
  if (to) return c.redirect(to, 301);
  if (path !== c.req.path && path !== '/') return c.redirect(path + (new URL(c.req.url).search), 301); // drop trailing slash
  await next();
});


async function render(c: Context<{ Bindings: Env }>, slug: string, body: (page: NonNullable<Awaited<ReturnType<typeof getPage>>>, settings: SiteSettings) => Promise<any> | any, status = 200) {
  const [settings, page] = await Promise.all([getSettings(c.env), getPage(c.env, slug)]);
  if (!page) return c.notFound();
  c.header('Cache-Control', 'no-cache');
  const origin = c.env.PUBLIC_URL || new URL(c.req.url).origin;
  const content = await body(page, settings);
  return c.html('<!doctype html>' + (
    <Layout settings={settings} title={`${page.title} — ${settings.studio.short_name}`} description={page.meta_description} path={'/' + slug} siteUrl={origin} noindex={c.env.ENVIRONMENT === 'preview'}>
      {content}
    </Layout>
  ), status as any);
}
const first = (page: { sections: { data: any }[] }) => page.sections[0]?.data ?? {};

// ------------------------------------------------------------------ list pages
for (const slug of ['classes', 'events'] as const) {
  site.get(`/${slug}`, (c) => render(c, slug, async (page, settings) => {
    const band = page.sections.find((s) => s.kind === 'band')?.data ?? {};
    const cards: ListCard[] = page.sections.find((s) => s.kind === 'list')?.data.cards ?? [];
    const prices = await fromPricesByPage(c.env);
    const [media, next] = await Promise.all([getMediaMap(c.env, cards.map((x) => x.image_id)), nextByPage(c.env)]);
    return <ListPage2 band={band} cards={cards.map((x) => ({ ...x, from: prices.get(x.href.slice(1)) ?? null, next: next.get(x.href.slice(1)) ?? null }))} media={media} settings={settings} />;
  }));
}

/** A short "when" line per page: next class start, weekly event days, or weekly drop-in times. */
async function nextByPage(env: Env): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const today = todayIn(env.TIMEZONE);
  const SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const { results: co } = await env.DB.prepare(
    `SELECT s.page_slug p, MIN(c.start_date) d FROM cohorts c JOIN services s ON s.id = c.service_id
      WHERE s.live = 1 AND c.status = 'open' AND c.start_date >= ? AND s.page_slug IS NOT NULL GROUP BY s.page_slug`,
  ).bind(today).all<{ p: string; d: string }>();
  for (const r of co) out.set(r.p, `Next start ${formatDate(r.d, { weekday: 'short', month: 'short', day: 'numeric' })}`);
  const { results: ev } = await env.DB.prepare(
    `SELECT page_slug p, recurrence r, recurrence_weekday w, recurrence_time t FROM events WHERE live = 1 AND page_slug IS NOT NULL`,
  ).all<{ p: string; r: string | null; w: number | null; t: string | null }>();
  const days = new Map<string, Set<number>>();
  for (const e of ev) {
    if (e.r === 'weekly' && e.w != null) days.set(e.p, (days.get(e.p) ?? new Set()).add(e.w));
    else if (e.r === 'monthly' && !out.has(e.p)) out.set(e.p, `Monthly${e.t ? ` · ${formatTime(e.t)}` : ''}`);
  }
  for (const [p, ds] of days) if (!out.has(p)) out.set(p, `Every ${[...ds].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => SHORT[d]).join(' & ')}`);
  const { results: av } = await env.DB.prepare(
    `SELECT s.page_slug p, a.weekday w FROM availability a JOIN services s ON s.id = a.service_id WHERE s.live = 1 AND s.page_slug IS NOT NULL AND s.kind IN ('drop_in','private')`,
  ).all<{ p: string; w: number }>();
  const ad = new Map<string, Set<number>>();
  for (const a of av) ad.set(a.p, (ad.get(a.p) ?? new Set()).add(a.w));
  for (const [p, ds] of ad) if (!out.has(p)) out.set(p, `${[...ds].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => SHORT[d]).join(', ')}`);
  return out;
}

/** Lowest live price per page slug, from services and events that point at that page. */
async function fromPricesByPage(env: Env): Promise<Map<string, number>> {
  const { results } = await env.DB.prepare(
    `SELECT page_slug, MIN(price_cents) AS p FROM (SELECT page_slug, price_cents FROM services WHERE live = 1
       UNION ALL SELECT page_slug, price_cents FROM events WHERE live = 1) WHERE page_slug IS NOT NULL GROUP BY page_slug`,
  ).all<{ page_slug: string; p: number }>();
  const map = new Map(results.map((r) => [r.page_slug, r.p]));
  map.set('events/private-group-events', map.get('events/private-group-events') ?? 7500);
  return map;
}

// ------------------------------------------------------------------ class & event detail pages
site.get('/:section{classes|events}/:slug{[a-z0-9-]+}', async (c) => {
  const slug = `${c.req.param('section')}/${c.req.param('slug')}`;
  return render(c, slug, async (page, settings) => {
    const d = first(page) as DetailData;
    const spec = d.book ?? {};
    let booking: DetailBooking;
    let serviceIds: number[] = [];
    let eventStaff: number[] = [];
    let prices: number[] = [];
    if (spec.type === 'cohorts') {
      const by = Array.isArray(spec.serviceSlugs) ? { slugs: spec.serviceSlugs as string[] } : spec; // chosen in the admin, or the older rule
      const [cohorts, services] = await Promise.all([cohortsFor(c.env, by), servicesBy(c.env, by)]);
      booking = { type: 'cohorts', cohorts };
      serviceIds = services.map((s) => s.id);
      prices = services.map((s) => s.price_cents);
    } else if (spec.type === 'times') {
      const services = await servicesBy(c.env, { slugs: spec.serviceSlugs ?? [] });
      serviceIds = services.map((s) => s.id);
      booking = { type: 'times', services, windows: await windowsFor(c.env, serviceIds) };
      prices = services.map((s) => s.price_cents);
    } else if (spec.type === 'events') {
      const events = await eventsBy(c.env, spec);
      booking = { type: 'events', events, occurrences: await occurrencesFor(c.env, events.map((e) => e.id)) };
      eventStaff = events.map((e) => e.staff_id).filter((x): x is number => x != null);
      prices = events.map((e) => e.price_cents);
    } else {
      booking = { type: 'enquiry', fromPrice: spec.fromPrice ?? 0 };
      prices = [spec.fromPrice ?? 0];
    }
    const [staff, media] = await Promise.all([staffFor(c.env, serviceIds, [...new Set(eventStaff)]), getMediaMap(c.env, [d.image_id])]);
    const fromPrice = prices.length ? Math.min(...prices) : null;
    return <DetailPage d={d} booking={booking} staff={staff} fromPrice={fromPrice} media={media} settings={settings} slug={slug} />;
  });
});

// ------------------------------------------------------------------ open studio
site.get('/open-studio', (c) => render(c, 'open-studio', async (page, settings) => {
  const [packages, services, rules] = await Promise.all([
    livePackages(c.env),
    servicesBy(c.env, { slugs: ['open-studio-morning', 'open-studio-evening', 'open-studio-access-morning', 'open-studio-pass'] }),
    getSetting<{ open_studio_min_hours_ahead: number }>(c.env, 'booking_rules'),
  ]);
  const id = (slug: string) => services.find((s) => s.slug === slug)?.id ?? -1;
  const windows = await windowsFor(c.env, services.map((s) => s.id));
  const of = (slug: string) => windows.filter((w) => w.service_id === id(slug));
  return <OpenStudioPage2 c={first(page)} packages={packages} settings={settings} minHours={rules?.open_studio_min_hours_ahead ?? 48}
    windows={{ morning: of('open-studio-morning'), evening: of('open-studio-evening'), access: of('open-studio-access-morning') }}
    pass={services.find((s) => s.slug === 'open-studio-pass') ?? null} />;
}));

// ------------------------------------------------------------------ simple pages
site.get('/gift-cards', (c) => render(c, 'gift-cards', (page, settings) => <GiftCardsPage2 c={first(page)} settings={settings} />));
site.get('/about', (c) => render(c, 'about', async (page) => {
  const d = first(page);
  return <AboutPage c={d} media={await getMediaMap(c.env, d.image_ids ?? [])} />;
}));
site.get('/portfolio', (c) => render(c, 'portfolio', async (page) => <PortfolioPage c={first(page)} items={await portfolio(c.env)} />));
site.get('/refund-policy', (c) => render(c, 'refund-policy', (page) => <PolicyPage c={first(page)} />));
site.get('/privacy', (c) => render(c, 'privacy', (page) => <PolicyPage c={first(page)} updated={page.updated_at} />));
site.get('/privacy-policy', (c) => c.redirect('/privacy', 301));

// ------------------------------------------------------------------ forms (contact, feedback, glaze lab)
type FormSpec = { fields: [string, boolean, number][]; form: 'contact' | 'feedback' | 'glaze_lab' };
const FORMS: Record<string, FormSpec> = {
  contact: { form: 'contact', fields: [['name', true, 120], ['email', true, 200], ['phone', false, 40], ['message', true, 4000]] },
  feedback: { form: 'feedback', fields: [['message', true, 4000]] },
  'glaze-lab': { form: 'glaze_lab', fields: [['name', true, 120], ['email', true, 200], ['phone', true, 40]] },
};
const EMAIL = { test: isEmail };

function validate(spec: FormSpec, body: Record<string, unknown>) {
  const values: Record<string, string> = {};
  const errors: Record<string, string> = {};
  for (const [name, required, max] of spec.fields) {
    const v = typeof body[name] === 'string' ? (body[name] as string).trim() : '';
    values[name] = v.slice(0, max);
    if (required && !v) errors[name] = 'Please fill this in.';
    else if (v.length > max) errors[name] = `Please keep this under ${max} characters.`;
    else if (name === 'email' && v && !EMAIL.test(v)) errors[name] = 'Please enter a valid email address.';
    else if (name === 'phone' && v && !/^[+\d][\d\s().-]{6,}$/.test(v)) errors[name] = 'Please enter a valid phone number.';
  }
  return { values, errors };
}

function pageFor(slug: string, c: Context<{ Bindings: Env }>, state: { sent: boolean; errors: Record<string, string>; values: Record<string, string> }, status = 200) {
  return render(c, slug, async (page, settings) => {
    const d = first(page);
    if (slug === 'contact') return <ContactPage c={d} settings={settings} {...state} />;
    if (slug === 'feedback') return <FeedbackPage c={d} {...state} />;
    return <GlazeLabPage c={d} media={await getMediaMap(c.env, d.image_ids ?? [])} {...state} />;
  }, status);
}

for (const slug of Object.keys(FORMS)) {
  site.get(`/${slug}`, (c) => {
    const topic = c.req.query('topic');
    const values: Record<string, string> = topic ? { message: `I’m interested in: ${topic.replace(/^.*\//, '').replace(/-/g, ' ')}\n\n` } : {};
    return pageFor(slug, c, { sent: c.req.query('sent') === '1', errors: {}, values });
  });
  site.post(`/${slug}`, async (c) => {
    if (!sameOrigin(c.req.raw)) return c.text('Forbidden', 403);
    if (await rateLimited(c.env, `form:${clientIp(c.req.raw)}`, 6, 600)) return c.text('Too many messages. Please wait a few minutes and try again.', 429);
    const body = await c.req.parseBody();
    if (typeof body.website === 'string' && body.website.trim()) return c.redirect(`/${slug}?sent=1#form`, 303); // bot filled the trap
    const spec = FORMS[slug];
    const { values, errors } = validate(spec, body);
    if (Object.keys(errors).length) return pageFor(slug, c, { sent: false, errors, values }, 400);
    await saveMessage(c.env, spec.form, {
      name: values.name, email: values.email, phone: values.phone,
      body: values.message ?? (spec.form === 'glaze_lab' ? 'Glaze Research Lab sign-up' : ''),
    });
    return c.redirect(`/${slug}?sent=1#form`, 303);
  });
}

export default site;
