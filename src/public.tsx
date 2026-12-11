// Public inner pages: classes, events, open studio, glaze lab, gift cards, about, portfolio, contact, feedback, refund policy.
import { isEmail } from './notify/mime';
import { Hono, type Context } from 'hono';
import type { Env } from './env';
import { getMediaMap, getPage, getSettings, type SiteSettings } from './db/content';
import {
  cohortsFor, eventsBy, getSetting, livePackages, occurrencesFor, portfolio, saveMessage, servicesBy, staffFor, windowsFor,
} from './db/catalog';
import { Layout } from './views/layout';
import { pagePrices } from './db/prices';
import { DetailPage } from './views/detail';
import { GiftCardsPage2, ListPage2, OpenStudioPage2 } from './views/booking-pages';
import { formatDate, formatTime, joinName, normPhone, splitName, todayIn, addMinutes } from './lib/format';
import { loadDaysOff, shiftClassWeeks } from './lib/daysoff';
import { clientIp, rateLimited, sameOrigin } from './lib/security';
import { currentAdmin } from './lib/auth';
import { CARD_CSS, CardFace, giftConfig, giftWords } from './booking/printed';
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

// ------------------------------------------------------------------ list pages (Classes, Events) and group pages (e.g. Group events)
async function listBody(c: Context<{ Bindings: Env }>, page: NonNullable<Awaited<ReturnType<typeof getPage>>>, settings: SiteSettings) {
  const band = page.sections.find((s) => s.kind === 'band')?.data ?? {};
  const cards: ListCard[] = page.sections.find((s) => s.kind === 'list')?.data.cards ?? [];
  const slugOf = (href: string) => href.replace(/^\//, '');
  const [prices, media, next] = await Promise.all([pagePrices(c.env, cards.map((x) => slugOf(x.href))), getMediaMap(c.env, cards.map((x) => x.image_id)), nextByPage(c.env)]);
  return <ListPage2 band={band} cards={cards.map((x) => ({ ...x, from: prices.get(slugOf(x.href)) ?? null, next: next.get(slugOf(x.href)) ?? null }))} media={media} settings={settings} />;
}
for (const slug of ['classes', 'events'] as const) site.get(`/${slug}`, (c) => render(c, slug, (page, settings) => listBody(c, page, settings)));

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

// ------------------------------------------------------------------ class & event detail pages
site.get('/:section{classes|events}/:slug{[a-z0-9-]+}', async (c) => {
  const slug = `${c.req.param('section')}/${c.req.param('slug')}`;
  return render(c, slug, async (page, settings) => {
    if (page.sections.some((s) => s.kind === 'list')) return listBody(c, page, settings); // a group page
    const d = first(page) as DetailData;
    const spec = d.book ?? {};
    let booking: DetailBooking;
    let serviceIds: number[] = [];
    let eventStaff: number[] = [];
    let prices: number[] = [];
    if (spec.type === 'cohorts') {
      const by = Array.isArray(spec.serviceSlugs) ? { slugs: spec.serviceSlugs as string[] } : spec; // chosen in the admin, or the older rule
      const [cohorts, services, offs] = await Promise.all([cohortsFor(c.env, by), servicesBy(c.env, by), loadDaysOff(c.env)]);
      // Class dates with days off applied, so the calendar, the booking page and the confirmation agree:
      // a week on a day off moves to the same weekday the following week and the later weeks shift with it.
      for (const co of cohorts) {
        const s = shiftClassWeeks(co.start_date, co.weeks, offs, co.start_time, addMinutes(co.start_time, co.duration_minutes),
          { serviceId: co.service_id ?? null, staffIds: co.staff_id != null ? [co.staff_id] : [] });
        co.shiftedWeeks = s.weeks;
        co.weekOffs = s.offs;
      }
      booking = { type: 'cohorts', cohorts };
      serviceIds = services.map((s) => s.id);
      prices = services.map((s) => s.price_cents);
    } else if (spec.type === 'times') {
      const order: string[] = spec.serviceSlugs ?? [];
      const services = (await servicesBy(c.env, { slugs: order })).sort((a, b) => order.indexOf(a.slug) - order.indexOf(b.slug)); // in the order chosen for the page
      serviceIds = services.map((s) => s.id);
      booking = { type: 'times', services, windows: await windowsFor(c.env, serviceIds) };
      prices = services.map((s) => s.price_cents);
    } else if (spec.type === 'events') {
      const events = await eventsBy(c.env, spec);
      booking = { type: 'events', events, occurrences: await occurrencesFor(c.env, events.map((e) => e.id)) };
      eventStaff = events.map((e) => e.staff_id).filter((x): x is number => x != null);
      prices = events.map((e) => e.price_cents);
    } else {
      booking = { type: 'enquiry', fromPrice: spec.fromPrice ? Number(spec.fromPrice) : null };
      prices = spec.fromPrice ? [Number(spec.fromPrice)] : [];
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
  // any other live access session (for example an evening one added in admin) books as access too
  const extraAccess = (await c.env.DB.prepare(`SELECT id FROM services WHERE live = 1 AND kind = 'open_studio_session' AND slug LIKE 'open-studio-access-%' AND slug <> 'open-studio-access-morning'`).all<{ id: number }>()).results;
  const extraWindows = extraAccess.length ? await windowsFor(c.env, extraAccess.map((r) => r.id)) : [];
  return <OpenStudioPage2 c={first(page)} packages={packages} settings={settings} minHours={rules?.open_studio_min_hours_ahead ?? 48}
    windows={{ morning: of('open-studio-morning'), evening: of('open-studio-evening'), access: [...of('open-studio-access-morning'), ...extraWindows] }}
    pass={services.find((s) => s.slug === 'open-studio-pass') ?? null} />;
}));

// ------------------------------------------------------------------ simple pages
// The printed gift card's words, shown to the studio owner so the visual editor can change them (Website → Pages & text).
// Not a public page: everyone else gets "not found", and it is never in the sitemap.
site.get('/gift-card-design', async (c) => {
  const user = await currentAdmin(c as any);
  if (!user) return c.notFound();
  c.header('X-Robots-Tag', 'noindex, nofollow');
  const cfg = await giftConfig(c.env);
  const { card, checkout } = await giftWords(c.env);
  const amount = cfg.printedAmounts.includes(100) ? 100 : cfg.printedAmounts[0] ?? 100;
  return render(c, 'gift-card-design', () => (
    <section class="gcd">
      <style dangerouslySetInnerHTML={{ __html: CARD_CSS + GCD_CSS }} />
      <div class="wrap">
        <p class="gcd-hint">Only the studio sees this page. Click any words to change them. The amount, the code and the QR code are filled in for each card when you print.</p>
        <h2 class="gcd-h">The printed card <small>(A6 — four on an A4 sheet)</small></h2>
        <div class="gcd-cardwrap"><CardFace w={card} cents={amount * 100} code="PBT-7K4Q-9XM2" site={c.env.PUBLIC_URL || c.env.SITE_URL} sample /></div>
        <h2 class="gcd-h">At checkout <small>(for {cfg.printedAmounts.map((a) => `$${a}`).join(', ')})</small></h2>
        <div class="gcd-box">
          <p class="gcd-q">{checkout.heading}</p>
          <div class="gcd-opts">
            <div class="gcd-opt"><b>{checkout.email_title}</b><span>{checkout.email_text}</span></div>
            <div class="gcd-opt"><b>{checkout.printed_title}</b><span>{checkout.printed_text}</span></div>
          </div>
          <p class="gcd-small">{checkout.printed_note} <span class="gc-fixed">{cfg.printedAmounts.map((a) => `$${a}`).join(' · ')}</span></p>
        </div>
        <h2 class="gcd-h">After paying for a printed card</h2>
        <div class="gcd-box"><p class="gcd-q">{checkout.ready_title}</p><p>{checkout.ready_text}</p></div>
        <p class="gcd-hint">The email the buyer gets is changed under Notifications → Email texts → “Printed gift card — ready to collect”.</p>
      </div>
    </section>
  ));
});
const GCD_CSS = `
.gcd{padding:40px 0 64px}.gcd-h{font-size:1.5rem;margin:32px 0 14px}.gcd-h small{font-size:.9rem;color:#6b5b52;font-family:'DM Sans',sans-serif}
.gcd-hint{background:#faf5ef;border:1px solid #e3d3c5;border-radius:12px;padding:12px 16px;font-size:.95rem;color:#5c4d44}
.gcd-cardwrap{overflow-x:auto;padding:12px;background:#ece6df;border-radius:12px;display:flex;justify-content:center}
.gcd-cardwrap .gcp-card{box-shadow:0 2px 12px rgb(0 0 0/.12)}
.gcd-box{background:#fff;border:1px solid #e3d3c5;border-radius:14px;padding:18px 20px;max-width:640px}
.gcd-q{font-weight:600;font-size:1.1rem;margin:0 0 12px}.gcd-opts{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.gcd-opt{border:1.5px solid #e3d3c5;border-radius:14px;padding:12px 14px;display:grid;gap:4px}.gcd-opt span{font-size:.88rem;color:#6b5b52}
.gcd-small{font-size:.9rem;color:#5c4d44;margin:12px 0 0}
@media (max-width:560px){.gcd-opts{grid-template-columns:1fr}.gcd-cardwrap .gcp-card{zoom:.82}}
`;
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
// the name comes in two boxes (firstName, lastName); a single "name" from an older page is split into the two
const FORMS: Record<string, FormSpec> = {
  contact: { form: 'contact', fields: [['firstName', true, 60], ['lastName', true, 60], ['email', true, 200], ['phone', false, 40], ['message', true, 4000]] },
  feedback: { form: 'feedback', fields: [['message', true, 4000]] },
  'glaze-lab': { form: 'glaze_lab', fields: [['firstName', true, 60], ['lastName', true, 60], ['email', true, 200], ['phone', true, 40]] },
};
const EMAIL = { test: isEmail };
const NEEDS: Record<string, string> = { firstName: 'Please enter your first name.', lastName: 'Please enter your last name.', phone: 'Please enter a phone number.' };
const PHONE_BAD = 'Please check the phone number. For a number outside Canada and the US, start with + and the country code.';

function validate(spec: FormSpec, body: Record<string, unknown>) {
  const values: Record<string, string> = {};
  const errors: Record<string, string> = {};
  if (typeof body.firstName !== 'string' && typeof body.lastName !== 'string' && typeof body.name === 'string') {
    const one = splitName(body.name.trim().slice(0, 120));
    body = { ...body, firstName: one.first, lastName: one.last };
  }
  for (const [name, required, max] of spec.fields) {
    const v = typeof body[name] === 'string' ? (body[name] as string).trim() : '';
    values[name] = v.slice(0, max);
    if (required && !v) errors[name] = NEEDS[name] ?? 'Please fill this in.';
    else if (v.length > max) errors[name] = `Please keep this under ${max} characters.`;
    else if (name === 'email' && v && !EMAIL.test(v)) errors[name] = 'Please enter a valid email address.';
    else if (name === 'phone' && v) {
      // kept in one standard form, "+12045550101", like the checkout
      const p = normPhone(v);
      if (p === null) errors[name] = PHONE_BAD; else values[name] = p;
    }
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
      name: values.firstName !== undefined ? joinName(values.firstName, values.lastName ?? '').slice(0, 120) : undefined, email: values.email, phone: values.phone || undefined,
      body: values.message ?? (spec.form === 'glaze_lab' ? 'Glaze Research Lab sign-up' : ''),
    });
    return c.redirect(`/${slug}?sent=1#form`, 303);
  });
}

export default site;
