// Studio admin layout ("Kiln"): grouped dark sidebar, sticky top bar (search, + New, account), a bottom tab bar
// on phones, list tables (search, filter links, row actions, pagination) and form fields. Class names stay wpa-*.
import type { Child } from 'hono/jsx';
import { raw } from 'hono/html';
import type { AdminUser } from '../lib/auth';

const I = (d: string) => raw(`<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`);
export const ICONS: Record<string, ReturnType<typeof raw>> = {
  dashboard: I('<path d="M3 13h8V3H3zM13 21h8V11h-8zM3 21h8v-6H3zM13 9h8V3h-8z"/>'),
  calendar: I('<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4"/>'),
  bookings: I('<path d="M9 5h11M9 12h11M9 19h11"/><circle cx="4.5" cy="5" r="1.2"/><circle cx="4.5" cy="12" r="1.2"/><circle cx="4.5" cy="19" r="1.2"/>'),
  classes: I('<path d="M6 20c-1.5-2-2-4-1-7 1-3 4-3 4-6V4h6v3c0 3 3 3 4 6 1 3 .5 5-1 7z"/>'),
  events: I('<path d="M4 8h16v3a2 2 0 0 0 0 4v3H4v-3a2 2 0 0 0 0-4z"/><path d="M14 8v10" stroke-dasharray="2 2"/>'),
  catalog: I('<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>'),
  customers: I('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5M16 4.5a3.5 3.5 0 0 1 0 7M18.5 14.5c1.6.8 2.6 2.7 3 5.5"/>'),
  finance: I('<rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="M2.5 10h19M6.5 15h4"/>'),
  messages: I('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 6.5 8.5 7 8.5-7"/>'),
  shortcuts: I('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'),
  website: I('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M7 6.5h.01M10 6.5h.01"/>'),
  staff: I('<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>'),
  notifications: I('<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/>'),
  settings: I('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  plus: I('<path d="M12 5v14M5 12h14"/>'),
  home: I('<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5"/>'),
  search: I('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'),
  menu: I('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  close: I('<path d="M6 6l12 12M18 6 6 18"/>'),
  chevron: I('<path d="m9 6 6 6-6 6"/>'),
  logout: I('<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3"/><path d="M10 17l-5-5 5-5M5 12h11"/>'),
  sun: I('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
  moon: I('<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/>'),
  auto: I('<circle cx="12" cy="12" r="9"/><path d="M12 3v18a9 9 0 0 0 0-18z" fill="currentColor"/>'),
  up: I('<path d="M12 19V5M6 11l6-6 6 6"/>'),
  down: I('<path d="M12 5v14M6 13l6 6 6-6"/>'),
  clock: I('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  alert: I('<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17h.01"/>'),
  check: I('<path d="m5 12 5 5 9-10"/>'),
  gift: I('<rect x="3" y="8" width="18" height="13" rx="1.5"/><path d="M3 12h18M12 8v13M12 8c-2-4-6-4-6-1.5S9 8 12 8zM12 8c2-4 6-4 6-1.5S15 8 12 8z"/>'),
  spark: I('<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>'),
  external: I('<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'),
  fold: I('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M15.5 10l-2 2 2 2"/>'),
  arrow: I('<path d="M5 12h14M13 6l6 6-6 6"/>'),
  link: I('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'),
  money: I('<rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 9.5v5M18 9.5v5"/>'),
};

export type MenuItem = { key: string; label: string; href: string; icon: string; group?: string; sub?: { key: string; label: string; href: string; owner?: boolean }[]; badge?: number };

export const MENU: MenuItem[] = [
  { key: 'dashboard', label: 'Home', href: '/admin', icon: 'dashboard' },
  { key: 'calendar', label: 'Calendar', href: '/admin/calendar', icon: 'calendar' },
  { key: 'bookings', label: 'Bookings', href: '/admin/bookings', icon: 'bookings' },
  { key: 'customers', label: 'Customers', href: '/admin/customers', icon: 'customers' },
  { key: 'messages', label: 'Messages', href: '/admin/messages', icon: 'messages' },
  { key: 'classes', label: 'Classes', href: '/admin/cohorts', icon: 'classes', group: 'Studio', sub: [
    { key: 'cohorts', label: 'Start dates', href: '/admin/cohorts' },
    { key: 'services', label: 'Classes & services', href: '/admin/services' },
    { key: 'availability', label: 'Weekly times', href: '/admin/availability' },
    { key: 'days-off', label: 'Days off', href: '/admin/days-off' },
  ] },
  { key: 'open-studio', label: 'Open Studio', href: '/admin/packages', icon: 'catalog', group: 'Studio', sub: [
    { key: 'packages', label: 'Packages & rules', href: '/admin/packages' },
  ] },
  { key: 'events', label: 'Events', href: '/admin/events', icon: 'events', group: 'Studio', sub: [
    { key: 'events', label: 'All events', href: '/admin/events' },
    { key: 'occurrences', label: 'Event dates', href: '/admin/occurrences' },
  ] },
  { key: 'staff', label: 'Staff', href: '/admin/staff', icon: 'staff', group: 'Studio' },
  { key: 'finance', label: 'Finance', href: '/admin/payments', icon: 'finance', group: 'Money', sub: [
    { key: 'payments', label: 'Payments', href: '/admin/payments', owner: true },
    { key: 'gift-cards', label: 'Gift cards', href: '/admin/gift-cards' },
    { key: 'printed-cards', label: 'Printed gift cards', href: '/admin/printed-cards', owner: true },
    { key: 'coupons', label: 'Coupons', href: '/admin/coupons' },
  ] },
  { key: 'website', label: 'Website', href: '/admin/pages', icon: 'website', group: 'Website', sub: [
    { key: 'pages', label: 'Pages & text', href: '/admin/pages' },
    { key: 'media', label: 'Media library', href: '/admin/media' },
    { key: 'marquee', label: 'Marquee items', href: '/admin/marquee' },
    { key: 'portfolio', label: 'Portfolio', href: '/admin/portfolio' },
  ] },
  { key: 'shortcuts', label: 'Booking shortcuts', href: '/admin/shortcuts', icon: 'shortcuts', group: 'Website' },
  { key: 'notifications', label: 'Notifications', href: '/admin/notifications', icon: 'notifications', group: 'Settings', sub: [
    { key: 'notifications', label: 'Email texts', href: '/admin/notifications' },
    { key: 'deliveries', label: 'Email log', href: '/admin/deliveries' },
  ] },
  { key: 'settings', label: 'Settings', href: '/admin/settings', icon: 'settings', group: 'Settings', sub: [
    { key: 'settings', label: 'Studio settings', href: '/admin/settings' },
    { key: 'connections', label: 'Connections', href: '/admin/connections', owner: true },
    { key: 'calendar-connect', label: 'Google Calendar', href: '/admin/google-calendar', owner: true },
    { key: 'account', label: 'Your account', href: '/admin/account' },
    { key: 'users', label: 'Admin users', href: '/admin/users', owner: true },
    { key: 'site-log', label: 'Site log', href: '/admin/site-log', owner: true },
    { key: 'activity', label: 'Activity log', href: '/admin/activity', owner: true },
    { key: 'import', label: 'Import', href: '/admin/import', owner: true },
    { key: 'export', label: 'Download spreadsheets', href: '/admin/export', owner: true },
  ] },
];

/** The phone's bottom bar: the four places used most, and the full menu. */
const TABS = [
  { key: 'dashboard', label: 'Home', href: '/admin', icon: 'home' },
  { key: 'calendar', label: 'Calendar', href: '/admin/calendar', icon: 'calendar' },
  { key: 'bookings', label: 'Bookings', href: '/admin/bookings', icon: 'bookings' },
  { key: 'customers', label: 'Customers', href: '/admin/customers', icon: 'customers' },
];

const NEW_ITEMS = [
  { href: '/admin/bookings/new', label: 'Booking', icon: 'bookings' },
  { href: '/admin/cohorts/new', label: 'Class start date', icon: 'classes' },
  { href: '/admin/occurrences/new', label: 'Event date', icon: 'events' },
  { href: '/admin/customers/new', label: 'Customer', icon: 'customers' },
  { href: '/admin/coupons/new', label: 'Coupon', icon: 'finance' },
  { href: '/admin/shortcuts/new', label: 'Booking shortcut', icon: 'shortcuts' },
];

const Head = ({ title }: { title: string }) => (
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="robots" content="noindex, nofollow" />
    <meta name="color-scheme" content="light dark" />
    <title>{title} ‹ Pottery by Tolu — Admin</title>
    <link rel="icon" href="/brand/logo.webp" type="image/webp" />
    <link rel="preload" href="/fonts/bricolage-grotesque-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin="anonymous" />
    <script src="/js/admin-theme.js"></script>
    <link rel="stylesheet" href="/admin.css" />
  </head>
);

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';

function Bell({ alerts }: { alerts: NonNullable<AdminUser['alerts']> }) {
  const n = alerts.length;
  return (
    <details class="wpa-alerts wpa-pop">
      <summary class={`wpa-bell${n ? ' has-n' : ''}`} aria-label={n ? `${n} thing${n === 1 ? '' : 's'} need${n === 1 ? 's' : ''} attention` : 'Nothing needs attention'} title={n ? 'Needs attention' : 'All clear'}>
        {ICONS.notifications}{n > 0 && <span class="wpa-bell-n" aria-hidden="true">{n > 9 ? '9+' : n}</span>}
      </summary>
      <div class="wpa-pop-menu wpa-alerts-menu">
        <p class="wpa-alerts-h">{n ? 'Needs attention' : 'All clear'}</p>
        {n ? (
          <ul class="wpa-alerts-list">
            {alerts.map((a) => (
              <li class={`is-${a.tone}`}>
                <span class="wpa-alerts-dot" aria-hidden="true" />
                <div><strong>{a.title}</strong><small>{a.text}</small>{a.href && <a href={a.href}>{a.link ?? 'Open'} →</a>}</div>
              </li>
            ))}
          </ul>
        ) : <p class="wpa-alerts-empty">{ICONS.check}Nothing needs you right now.</p>}
      </div>
    </details>
  );
}

export function Shell({ title, user, active, children, flash, actions, badges, bare }: {
  title: string; user: AdminUser; active: string; children: Child; flash?: string; actions?: Child; badges?: Record<string, number>;
  /** the page draws its own heading (the dashboard) */ bare?: boolean;
}) {
  const parentOf = (k: string) => MENU.find((m) => m.key === k || m.sub?.some((s) => s.key === k))?.key;
  const open = parentOf(active);
  const groups: { name: string; items: MenuItem[] }[] = [];
  for (const m of MENU) {
    const g = m.group ?? '';
    if (!groups.length || groups[groups.length - 1]!.name !== g) groups.push({ name: g, items: [] });
    groups[groups.length - 1]!.items.push(m);
  }
  const anyBadge = Object.values(badges ?? {}).some((n) => n > 0);
  const onTab = TABS.some((t) => t.key === open);
  return (
    <html lang="en-CA">
      <Head title={title} />
      <body class="wpa">
        <a class="wpa-skip" href="#wpa-main">Skip to content</a>
        <input type="checkbox" id="wpa-nav-toggle" class="wpa-nav-toggle" aria-hidden="true" tabindex={-1} />
        <nav class="wpa-side" aria-label="Admin menu">
          <div class="wpa-brand">
            <a href="/admin" class="wpa-brand-link"><img src="/brand/logo.webp" alt="" width="34" height="34" /><span>Pottery by Tolu<small>Studio admin</small></span></a>
            <label class="wpa-side-close" for="wpa-nav-toggle" aria-label="Close menu">{ICONS.close}</label>
          </div>
          <div class="wpa-side-scroll">
            {groups.map((g) => (
              <div class="wpa-group">
                {g.name && <p class="wpa-group-h">{g.name}</p>}
                <ul>
                  {g.items.map((m) => {
                    const isOpen = open === m.key;
                    const badge = badges?.[m.key];
                    const subs = m.sub?.filter((s) => !s.owner || user.role === 'owner') ?? [];
                    // a section whose own page is owner-only opens its first page this person can see
                    const href = subs.length && !subs.some((s) => s.href === m.href) && m.sub?.some((s) => s.href === m.href) ? subs[0]!.href : m.href;
                    return (
                      <li class={`${isOpen ? 'is-open' : ''}${subs.length ? ' has-sub' : ''}`}>
                        <a class="wpa-top" href={href} aria-current={isOpen && !subs.length ? 'page' : undefined} aria-label={badge ? `${m.label}, ${badge} new` : m.label}>
                          <span class="wpa-ico">{ICONS[m.icon]}</span>
                          <span class="wpa-top-label">{m.label}</span>
                          {badge ? <span class="wpa-badge" aria-hidden="true">{badge}</span> : subs.length ? <span class="wpa-chev">{ICONS.chevron}</span> : null}
                        </a>
                        {subs.length > 0 && (
                          <ul class="wpa-sub">
                            {subs.map((s) => <li><a href={s.href} aria-current={active === s.key ? 'page' : undefined}>{s.label}</a></li>)}
                          </ul>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
          <div class="wpa-fold-row">
            <button type="button" class="wpa-fold" data-nav-fold aria-expanded="true" aria-label="Close the menu">{ICONS.fold}<span>Close menu</span></button>
          </div>
          <div class="wpa-side-foot">
            <a class="wpa-me-card" href="/admin/account" title="Your account: password, 2-step login, devices">
              <span class="wpa-avatar" aria-hidden="true">{initials(user.name)}</span>
              <span class="wpa-me-text"><strong>{user.name}</strong><small>{user.role === 'owner' ? 'Owner' : 'Staff'}</small></span>
            </a>
            <form method="post" action="/admin/logout" id="wpa-logout"><button class="wpa-logout" title="Log out">{ICONS.logout}<span>Log out</span></button></form>
          </div>
        </nav>
        <label class="wpa-scrim" for="wpa-nav-toggle" aria-hidden="true"></label>
        <header class="wpa-bar">
          <a class="wpa-bar-logo" href="/admin" aria-label="Admin home"><img src="/brand/logo.webp" alt="" width="30" height="30" /></a>
          <form class="wpa-find" method="get" action="/admin/search" role="search">
            <span class="wpa-find-ico">{ICONS.search}</span>
            <input type="search" name="q" placeholder="Search customers, bookings, gift cards…" aria-label="Search the admin" autocomplete="off" maxlength={100} />
            <kbd class="wpa-kbd" aria-hidden="true">/</kbd>
          </form>
          <span class="wpa-bar-spacer" />
          <a class="wpa-bar-icon wpa-find-btn" href="/admin/search" aria-label="Search">{ICONS.search}</a>
          {user.alerts && <Bell alerts={user.alerts} />}
          <details class="wpa-new wpa-pop">
            <summary class="wpa-new-btn">{ICONS.plus}<span>New</span></summary>
            <div class="wpa-pop-menu wpa-new-menu" role="menu">
              {NEW_ITEMS.map((n) => <a href={n.href} role="menuitem"><span class="wpa-ico">{ICONS[n.icon]}</span>{n.label}</a>)}
            </div>
          </details>
          <a class="wpa-bar-icon wpa-bar-site" href="/" target="_blank" rel="noopener" title="View the website">{ICONS.external}<span>View site</span></a>
          <details class="wpa-me wpa-pop">
            <summary aria-label="Your account"><span class="wpa-avatar">{initials(user.name)}</span><span class="wpa-howdy">{user.name.split(' ')[0]}</span>{ICONS.chevron}</summary>
            <div class="wpa-pop-menu wpa-me-menu">
              <div class="wpa-me-head"><span class="wpa-avatar is-big">{initials(user.name)}</span><span><strong>{user.name}</strong><small>{user.email}</small></span></div>
              <a href="/admin/account">{ICONS.staff}Your account &amp; 2-step login</a>
              <div class="wpa-theme" role="group" aria-label="Colours">
                <span>Colours</span>
                <div class="wpa-seg">
                  <button type="button" data-theme-set="light" aria-pressed="false">{ICONS.sun}Light</button>
                  <button type="button" data-theme-set="dark" aria-pressed="false">{ICONS.moon}Dark</button>
                  <button type="button" data-theme-set="auto" aria-pressed="false">{ICONS.auto}Auto</button>
                </div>
              </div>
              <button class="wpa-me-out" form="wpa-logout">{ICONS.logout}Log out</button>
            </div>
          </details>
        </header>
        <main class="wpa-main" id="wpa-main">
          {!bare && (
            <div class="wpa-head">
              <h1>{title}</h1>
              {actions && <div class="wpa-head-actions">{actions}</div>}
            </div>
          )}
          {flash && <div class="wpa-notice is-success wpa-flash" role="status"><p>{flash}</p></div>}
          {children}
        </main>
        <nav class="wpa-tabbar" aria-label="Quick menu">
          {TABS.map((t) => <a href={t.href} class={open === t.key ? 'is-on' : ''} aria-current={open === t.key ? 'page' : undefined}>{ICONS[t.icon]}<span>{t.label}</span></a>)}
          <label for="wpa-nav-toggle" class={`wpa-tab-menu${!onTab ? ' is-on' : ''}`} role="button" tabindex={0} aria-label={anyBadge ? 'Menu (new items)' : 'Menu'}>{ICONS.menu}<span>Menu</span>{anyBadge && <i class="wpa-dot" />}</label>
        </nav>
        <script src="/js/admin.js" defer></script>
      </body>
    </html>
  );
}

/** Centred page for log in / set up, with a warm brand panel on wide screens. */
export function LoginShell({ title, children }: { title: string; children: Child }) {
  return (
    <html lang="en-CA">
      <Head title={title} />
      <body class="wpa-login">
        <aside class="wpa-login-art" aria-hidden="true">
          <div class="wpa-login-art-in">
            <img src="/brand/logo.webp" alt="" width="56" height="56" />
            <p class="wpa-login-kicker">Pottery by Tolu</p>
            <p class="wpa-login-big">Your studio,<br />at a glance.</p>
            <p class="wpa-login-sub">Bookings, classes, gift cards and the website — all in one calm place.</p>
          </div>
        </aside>
        <div class="wpa-login-side">
          <div class="wpa-login-box">
            <a href="/" class="wpa-login-logo"><img src="/brand/logo.webp" alt="Pottery by Tolu" width="64" height="64" /></a>
            <h1 class="wpa-login-h">{title}</h1>
            {children}
            <p class="wpa-login-back"><a href="/">← Go to Pottery by Tolu</a></p>
          </div>
        </div>
      </body>
    </html>
  );
}

export const AddNew = ({ href, label = 'Add new' }: { href: string; label?: string }) => <a class="wpa-btn-primary wpa-add" href={href}>{ICONS.plus}{label}</a>;

/** A friendly "nothing here yet" panel with an optional add button. */
export const Empty = ({ text, addHref, addLabel }: { text: Child; addHref?: string; addLabel?: string }) => (
  <div class="wpa-emptybox">
    <span class="wpa-emptybox-ico" aria-hidden="true">{ICONS.spark}</span>
    <p>{text}</p>
    {addHref && <AddNew href={addHref} label={addLabel} />}
  </div>
);

export type Column<T> = { key: string; label: string; render: (row: T) => Child; primary?: boolean; sort?: string; width?: string };

/** WordPress list table: filter links, search, rows with Edit / Delete actions, pagination. */
export function ListTable<T extends { id: number | string }>({ rows, columns, editHref, deleteAction, filters, search, total, page, perPage, baseHref, empty, addHref, addLabel }: {
  rows: T[]; columns: Column<T>[]; editHref?: (r: T) => string; deleteAction?: (r: T) => string;
  filters?: { label: string; href: string; count?: number; current?: boolean }[]; search?: { name: string; value: string; placeholder: string };
  total: number; page: number; perPage: number; baseHref: string; empty?: string; addHref?: string; addLabel?: string;
}) {
  const pages = Math.max(1, Math.ceil(total / perPage));
  const link = (p: number) => `${baseHref}${baseHref.includes('?') ? '&' : '?'}paged=${p}${search?.value ? `&${search.name}=${encodeURIComponent(search.value)}` : ''}`;
  return (
    <>
      <div class="wpa-tablenav-top">
        {filters && (
          <ul class="wpa-subsubsub">
            {filters.map((f, i) => <li><a href={f.href} class={f.current ? 'current' : ''}>{f.label}{f.count != null && <span class="count"> ({f.count})</span>}</a>{i < filters.length - 1 && ' | '}</li>)}
          </ul>
        )}
        {search && (
          <form class="wpa-search" method="get">
            <input type="search" name={search.name} value={search.value} placeholder={search.placeholder} aria-label={search.placeholder} />
            <button class="wpa-btn-secondary">Search</button>
          </form>
        )}
      </div>
      {rows.length === 0 && !search?.value ? (filters && filters.findIndex((f) => f.current) > 0 ? <Empty text="Nothing in this list right now." /> : <Empty text={empty ?? 'Nothing here yet.'} addHref={addHref} addLabel={addLabel} />) : <>
      {pages > 1 && <div class="wpa-tablenav"><span class="wpa-items">{total} item{total === 1 ? '' : 's'}</span><Pager page={page} pages={pages} link={link} /></div>}
      <div class="wpa-table-wrap">
        <table class="wpa-table">
          <thead><tr>{columns.map((c) => <th scope="col" style={c.width ? `width:${c.width}` : undefined} class={c.primary ? 'primary' : ''}>{c.label}</th>)}</tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colspan={columns.length} class="wpa-empty">Nothing matches “{search?.value}”.</td></tr>}
            {rows.map((r) => (
              <tr>
                {columns.map((c) => (
                  <td class={c.primary ? 'primary' : ''} data-label={c.label}>
                    {c.primary && editHref ? <strong><a class="row-title" href={editHref(r)}>{c.render(r)}</a></strong> : c.render(r)}
                    {c.primary && (editHref || deleteAction) && (
                      <div class="row-actions">
                        {editHref && <a href={editHref(r)}>Edit</a>}
                        {deleteAction && <> | <form method="post" action={deleteAction(r)} data-confirm="Delete this item? This can’t be undone."><button class="link-delete">Delete</button></form></>}
                      </div>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          <tfoot><tr>{columns.map((c) => <th scope="col" class={c.primary ? 'primary' : ''}>{c.label}</th>)}</tr></tfoot>
        </table>
      </div>
      <div class="wpa-tablenav"><span class="wpa-items">{total} item{total === 1 ? '' : 's'}</span>{pages > 1 && <Pager page={page} pages={pages} link={link} />}</div>
      </>}
    </>
  );
}

function Pager({ page, pages, link }: { page: number; pages: number; link: (p: number) => string }) {
  return (
    <span class="wpa-pager">
      {page > 1 ? <a href={link(1)}>«</a> : <span>«</span>}
      {page > 1 ? <a href={link(page - 1)}>‹</a> : <span>‹</span>}
      <span class="wpa-pager-cur">{page} of {pages}</span>
      {page < pages ? <a href={link(page + 1)}>›</a> : <span>›</span>}
      {page < pages ? <a href={link(pages)}>»</a> : <span>»</span>}
    </span>
  );
}

export const Pill = ({ tone, children }: { tone: 'green' | 'amber' | 'grey' | 'red' | 'blue'; children: Child }) => <span class={`wpa-pill is-${tone}`}>{children}</span>;

/** A WordPress "postbox" panel. */
export const Box = ({ title, children, class: cls }: { title?: string; children: Child; class?: string }) => (
  <section class={`wpa-box ${cls ?? ''}`}>{title && <h2 class="wpa-box-h">{title}</h2>}<div class="wpa-box-in">{children}</div></section>
);
