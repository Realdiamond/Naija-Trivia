import type { Child } from 'hono/jsx';
import { raw } from 'hono/html';
import type { SiteSettings } from '../db/content';
import { LABELS, type LabelKey } from '../lib/pagedraft';

// Where each menu item goes is fixed; its name can be changed in the visual editor (On every page).
const MENU: { href: string; k: LabelKey; sub?: { href: string; k: LabelKey }[] }[] = [
  { href: '/classes', k: 'nav_classes' },
  { href: '/events', k: 'nav_events' },
  { href: '/open-studio', k: 'nav_open_studio' },
  { href: '/glaze-lab', k: 'nav_glaze_lab' },
  { href: '/gift-cards', k: 'nav_gift_cards' },
  { href: '/about', k: 'nav_about', sub: [{ href: '/about', k: 'nav_about_tolu' }, { href: '/portfolio', k: 'nav_portfolio' }, { href: '/feedback', k: 'nav_feedback' }] },
  { href: '/contact', k: 'nav_contact' },
];
export const label = (settings: SiteSettings, k: LabelKey) => settings.labels?.[k] || LABELS[k];
export const navFor = (settings: SiteSettings) => MENU.map((n) => ({ href: n.href, label: label(settings, n.k), sub: n.sub?.map((x) => ({ href: x.href, label: label(settings, x.k) })) }));

type Props = {
  settings: SiteSettings;
  title: string;
  description?: string;
  path: string;
  siteUrl: string;
  noindex?: boolean;
  children: Child;
};

export function Layout({ settings, title, description, path, siteUrl, noindex, children }: Props) {
  const { studio, banner, social } = settings;
  const canonical = new URL(path, siteUrl).toString();
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    name: studio.name,
    description: studio.tagline,
    url: siteUrl,
    email: studio.email,
    telephone: studio.phone,
    foundingDate: String(studio.established),
    address: {
      '@type': 'PostalAddress', streetAddress: studio.address.line1, addressLocality: studio.address.city,
      addressRegion: studio.address.region, addressCountry: studio.address.country,
    },
    sameAs: Object.values(social).filter(Boolean),
  };
  const socials = Object.entries(social).filter(([, url]) => url);
  const NAV = navFor(settings), cta = label(settings, 'cta');
  // visitor statistics: never on the payment pages (fewer outside scripts where card details are typed)
  const ga = !path.startsWith('/order') ? settings.google?.analytics_id : '';

  return (
    <html lang="en-CA" data-ga={ga || undefined}>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{title}</title>
        {description && <meta name="description" content={description} />}
        {noindex && <meta name="robots" content="noindex, nofollow" />}
        {settings.google?.site_verification && <meta name="google-site-verification" content={settings.google.site_verification} />}
        <link rel="canonical" href={canonical} />
        <meta property="og:type" content="website" />
        <meta property="og:title" content={title} />
        {description && <meta property="og:description" content={description} />}
        <meta property="og:url" content={canonical} />
        <meta name="theme-color" content="#2C2520" />
        <link rel="icon" href="/brand/logo.webp" type="image/webp" />
        <link rel="preload" href="/fonts/fraunces-latin-full-normal.woff2" as="font" type="font/woff2" crossorigin="" />
        <link rel="preload" href="/fonts/dm-sans-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin="" />
        <link rel="stylesheet" href="/styles.css" />
        {ga && <script async src={`https://www.googletagmanager.com/gtag/js?id=${ga}`}></script>}
        <script type="application/ld+json">{raw(JSON.stringify(jsonLd).replace(/</g, '\\u003c'))}</script>
      </head>
      <body>
        <a class="skip" href="#main">Skip to content</a>
        {banner?.enabled && (
          <div class="banner">
            <p>
              {banner.text}
              {banner.href && <> · <a href={banner.href}>{banner.link_label ?? 'Learn more'}</a></>}
            </p>
          </div>
        )}
        <header class="site-header">
          <div class="wrap header-inner">
            <a class="brand" href="/" aria-label={`${studio.short_name} — home`}>
              <img src="/brand/logo.webp" alt="" width="44" height="44" />
              <span>
                <span class="brand-name">{studio.short_name}</span>
                <span class="brand-sub">{studio.brand_sub || 'Ceramic arts studio'}</span>
              </span>
            </a>
            <nav class="nav" aria-label="Main">
              <ul>
                {NAV.map((n) => {
                  const current = [n.href, ...(n.sub ?? []).map((x) => x.href)].some((h) => path.startsWith(h));
                  return n.sub ? (
                    <li class="has-sub">
                      <a href={n.href} aria-current={current ? 'page' : undefined} aria-haspopup="true">{n.label} <span class="caret" aria-hidden="true">▾</span></a>
                      <ul class="sub">{n.sub.map((x) => <li><a href={x.href}>{x.label}</a></li>)}</ul>
                    </li>
                  ) : (
                    <li><a href={n.href} aria-current={current ? 'page' : undefined}>{n.label}</a></li>
                  );
                })}
              </ul>
            </nav>
            <a class="btn btn-primary header-cta" href="/classes">{cta}</a>
            <details class="mobile-nav">
              <summary aria-label="Menu">
                <span class="burger" aria-hidden="true"><span></span><span></span><span></span></span>
              </summary>
              <nav aria-label="Mobile">
                <ul>
                  {NAV.flatMap((n) => (n.sub ?? [n])).map((n) => <li><a href={n.href}>{n.label}</a></li>)}
                  <li><a class="btn btn-primary" href="/classes">{cta}</a></li>
                </ul>
              </nav>
            </details>
          </div>
        </header>
        <main id="main">{children}</main>
        <script src="/js/site.js" defer></script>
        <footer class="site-footer">
          <div class="wrap footer-grid">
            <div class="footer-brand">
              <img src="/brand/logo.webp" alt="" width="64" height="64" class="footer-logo" />
              <p class="footer-name">{studio.name}</p>
              <p>{studio.footer_text || 'A professional ceramic studio offering immersive pottery experiences, structured learning and a creative community for artists of every level.'}</p>
              {socials.length > 0 && (
                <ul class="socials">
                  {socials.map(([name, url]) => <li><a href={url} rel="me noopener">{name[0].toUpperCase() + name.slice(1)}</a></li>)}
                </ul>
              )}
            </div>
            <div>
              <h2 class="footer-h">Studio</h2>
              <ul class="footer-links">
                <li><a href="/classes">Classes</a></li>
                <li><a href="/events">Events & workshops</a></li>
                <li><a href="/open-studio">Open studio</a></li>
                <li><a href="/glaze-lab">Glaze Research Lab</a></li>
                <li><a href="/gift-cards">Gift cards</a></li>
              </ul>
            </div>
            <div>
              <h2 class="footer-h">About</h2>
              <ul class="footer-links">
                <li><a href="/about">About Tolu</a></li>
                <li><a href="/portfolio">Portfolio</a></li>
                <li><a href="/feedback">Feedback</a></li>
                <li><a href="/refund-policy">Refund policy</a></li>
                <li><a href="/privacy">Privacy</a></li>
              </ul>
            </div>
            <div>
              <h2 class="footer-h">Get in touch</h2>
              <address class="footer-contact">
                <a href={studio.maps_url}>{studio.address.line1}<br />{studio.address.city}, {studio.address.region}</a>
                <a href={`mailto:${studio.email}`}>{studio.email}</a>
                <a href={`tel:${studio.phone.replace(/[^+\d]/g, '')}`}>{studio.phone}</a>
              </address>
            </div>
          </div>
          <div class="wrap footer-base">
            <p>© {new Date().getFullYear()} {studio.name}. All rights reserved.</p>
            <p>Prices in Canadian dollars. {settings.tax.name} {settings.tax.percent}% is added at checkout.</p>
          </div>
        </footer>
      </body>
    </html>
  );
}
