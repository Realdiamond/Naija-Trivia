// Public inner pages: classes, events, open studio, glaze lab, gift cards, about, portfolio, contact, feedback, refund policy.
import { Hono, type Context } from 'hono';
import type { Env } from './env';
import { getMediaMap, getPage, getSettings, type SiteSettings } from './db/content';
import {
  cohortsFor, eventsBy, getSetting, livePackages, occurrencesFor, portfolio, saveMessage, servicesBy, staffFor, windowsFor,
} from './db/catalog';
import { Layout } from './views/layout';
import { DetailPage } from './views/detail';
import {
  AboutPage, ContactPage, FeedbackPage, GiftCardsPage, GlazeLabPage, ListPage, OpenStudioPage, PolicyPage, PortfolioPage,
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
    const media = await getMediaMap(c.env, cards.map((x) => x.image_id));
    return <ListPage band={band} cards={cards.map((x) => ({ ...x, from: prices.get(x.href.slice(1)) ?? null }))} media={media} settings={settings} />;
  }));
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
      const [cohorts, services] = await Promise.all([cohortsFor(c.env, spec), servicesBy(c.env, spec)]);
      booking = { type: 'cohorts', cohorts };
      serviceIds = services.map((s) => s.id);
      prices = services.map((s) => s.price_cents);
    } else if (spec.type === 'times') {
      const services = await servicesBy(c.env, { slugs: spec.serviceSlugs });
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
  return <OpenStudioPage c={first(page)} packages={packages} settings={settings} minHours={rules?.open_studio_min_hours_ahead ?? 48}
    windows={{ morning: of('open-studio-morning'), evening: of('open-studio-evening'), access: of('open-studio-access-morning') }}
    pass={services.find((s) => s.slug === 'open-studio-pass') ?? null} />;
}));

// ------------------------------------------------------------------ simple pages
site.get('/gift-cards', (c) => render(c, 'gift-cards', (page, settings) => <GiftCardsPage c={first(page)} settings={settings} />));
site.get('/about', (c) => render(c, 'about', async (page) => {
  const d = first(page);
  return <AboutPage c={d} media={await getMediaMap(c.env, d.image_ids ?? [])} />;
}));
site.get('/portfolio', (c) => render(c, 'portfolio', async (page) => <PortfolioPage c={first(page)} items={await portfolio(c.env)} />));
site.get('/refund-policy', (c) => render(c, 'refund-policy', (page) => <PolicyPage c={first(page)} />));

// ------------------------------------------------------------------ forms (contact, feedback, glaze lab)
type FormSpec = { fields: [string, boolean, number][]; form: 'contact' | 'feedback' | 'glaze_lab' };
const FORMS: Record<string, FormSpec> = {
  contact: { form: 'contact', fields: [['name', true, 120], ['email', true, 200], ['phone', false, 40], ['message', true, 4000]] },
  feedback: { form: 'feedback', fields: [['message', true, 4000]] },
  'glaze-lab': { form: 'glaze_lab', fields: [['name', true, 120], ['email', true, 200], ['phone', true, 40]] },
};
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
    const origin = c.req.header('Origin');
    if (origin && new URL(origin).host !== new URL(c.req.url).host) return c.text('Forbidden', 403);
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
