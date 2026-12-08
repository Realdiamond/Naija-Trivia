// WordPress-style admin layout: top admin bar, dark icon sidebar with sub-menus, grey work area,
// list tables (search, filter links, row actions, pagination) and form fields.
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
  external: I('<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'),
};

export type MenuItem = { key: string; label: string; href: string; icon: string; sub?: { key: string; label: string; href: string; owner?: boolean }[]; badge?: number };

export const MENU: MenuItem[] = [
  { key: 'dashboard', label: 'Dashboard', href: '/admin', icon: 'dashboard' },
  { key: 'calendar', label: 'Calendar', href: '/admin/google-calendar', icon: 'calendar' },
  { key: 'bookings', label: 'Bookings', href: '/admin/bookings', icon: 'bookings' },
  { key: 'classes', label: 'Classes', href: '/admin/cohorts', icon: 'classes', sub: [
    { key: 'cohorts', label: 'Start dates', href: '/admin/cohorts' },
    { key: 'services', label: 'Classes & services', href: '/admin/services' },
    { key: 'availability', label: 'Weekly times', href: '/admin/availability' },
    { key: 'closures', label: 'Closed days', href: '/admin/closures' },
  ] },
  { key: 'open-studio', label: 'Open Studio', href: '/admin/packages', icon: 'catalog', sub: [
    { key: 'packages', label: 'Packages & rules', href: '/admin/packages' },
  ] },
  { key: 'events', label: 'Events', href: '/admin/events', icon: 'events', sub: [
    { key: 'events', label: 'All events', href: '/admin/events' },
    { key: 'occurrences', label: 'Event dates', href: '/admin/occurrences' },
  ] },
  { key: 'customers', label: 'Customers', href: '/admin/customers', icon: 'customers' },
  { key: 'finance', label: 'Finance', href: '/admin/payments', icon: 'finance', sub: [
    { key: 'payments', label: 'Payments', href: '/admin/payments' },
    { key: 'gift-cards', label: 'Gift cards', href: '/admin/gift-cards' },
    { key: 'printed-cards', label: 'Printed gift cards', href: '/admin/printed-cards', owner: true },
    { key: 'coupons', label: 'Coupons', href: '/admin/coupons' },
  ] },
  { key: 'messages', label: 'Messages', href: '/admin/messages', icon: 'messages' },
  { key: 'shortcuts', label: 'Booking shortcuts', href: '/admin/shortcuts', icon: 'shortcuts' },
  { key: 'website', label: 'Website', href: '/admin/pages', icon: 'website', sub: [
    { key: 'pages', label: 'Pages & text', href: '/admin/pages' },
    { key: 'media', label: 'Media library', href: '/admin/media' },
    { key: 'marquee', label: 'Marquee items', href: '/admin/marquee' },
    { key: 'portfolio', label: 'Portfolio', href: '/admin/portfolio' },
  ] },
  { key: 'staff', label: 'Staff', href: '/admin/staff', icon: 'staff' },
  { key: 'notifications', label: 'Notifications', href: '/admin/notifications', icon: 'notifications', sub: [
    { key: 'notifications', label: 'Email texts', href: '/admin/notifications' },
    { key: 'deliveries', label: 'Email log', href: '/admin/deliveries' },
  ] },
  { key: 'settings', label: 'Settings', href: '/admin/settings', icon: 'settings', sub: [
    { key: 'settings', label: 'Studio settings', href: '/admin/settings' },
    { key: 'connections', label: 'Connections', href: '/admin/connections', owner: true },
    { key: 'calendar-connect', label: 'Google Calendar', href: '/admin/google-calendar' },
    { key: 'account', label: 'Your account', href: '/admin/account' },
    { key: 'users', label: 'Admin users', href: '/admin/users', owner: true },
    { key: 'activity', label: 'Activity log', href: '/admin/activity', owner: true },
    { key: 'import', label: 'Import', href: '/admin/import', owner: true },
    { key: 'export', label: 'Download spreadsheets', href: '/admin/export', owner: true },
  ] },
];

export function Shell({ title, user, active, children, flash, actions, badges }: {
  title: string; user: AdminUser; active: string; children: Child; flash?: string; actions?: Child; badges?: Record<string, number>;
}) {
  const parentOf = (k: string) => MENU.find((m) => m.key === k || m.sub?.some((s) => s.key === k))?.key;
  const open = parentOf(active);
  return (
    <html lang="en-CA">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex, nofollow" />
        <title>{title} ‹ Pottery by Tolu — Admin</title>
        <link rel="icon" href="/brand/logo.webp" type="image/webp" />
        <link rel="stylesheet" href="/admin.css" />
      </head>
      <body class="wpa">
        <header class="wpa-bar">
          <label class="wpa-burger" for="wpa-nav-toggle" aria-label="Menu">☰</label>
          <a class="wpa-bar-site" href="/" target="_blank" rel="noopener"><img src="/brand/logo.webp" alt="" width="20" height="20" /> Pottery by Tolu Studios <span class="wpa-live">Live site</span></a>
          <details class="wpa-new">
            <summary>{ICONS.plus} New</summary>
            <div class="wpa-new-menu">
              <a href="/admin/bookings/new">Booking</a>
              <a href="/admin/cohorts/new">Class start date</a>
              <a href="/admin/occurrences/new">Event date</a>
              <a href="/admin/shortcuts/new">Booking shortcut</a>
              <a href="/admin/coupons/new">Coupon</a>
              <a href="/admin/customers/new">Customer</a>
            </div>
          </details>
          <span class="wpa-bar-spacer" />
          <a class="wpa-howdy" href="/admin/account" title="Your account: password, 2-step login, devices">Howdy, {user.name}</a>
          <form method="post" action="/admin/logout"><button class="wpa-bar-btn">Log out</button></form>
        </header>
        <input type="checkbox" id="wpa-nav-toggle" class="wpa-nav-toggle" />
        <nav class="wpa-side" aria-label="Admin menu">
          <ul>
            {MENU.map((m) => {
              const isOpen = open === m.key;
              const badge = badges?.[m.key];
              return (
                <li class={isOpen ? 'is-open' : ''}>
                  <a class="wpa-top" href={m.href} aria-current={isOpen && !m.sub ? 'page' : undefined}>
                    <span class="wpa-ico">{ICONS[m.icon]}</span>
                    <span>{m.label}</span>
                    {badge ? <span class="wpa-badge">{badge}</span> : null}
                  </a>
                  {m.sub && (
                    <ul class="wpa-sub">
                      {m.sub.filter((s) => !s.owner || user.role === 'owner').map((s) => <li><a href={s.href} aria-current={active === s.key ? 'page' : undefined}>{s.label}</a></li>)}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </nav>
        <main class="wpa-main">
          <div class="wpa-head">
            <h1>{title}</h1>
            {actions}
          </div>
          {flash && <div class="wpa-notice is-success" role="status"><p>{flash}</p></div>}
          {children}
        </main>
        <script src="/js/admin.js" defer></script>
      </body>
    </html>
  );
}

/** Simple centred page for log in / set up (like wp-login.php). */
export function LoginShell({ title, children }: { title: string; children: Child }) {
  return (
    <html lang="en-CA">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex, nofollow" />
        <title>{title} ‹ Pottery by Tolu — Admin</title>
        <link rel="icon" href="/brand/logo.webp" type="image/webp" />
        <link rel="stylesheet" href="/admin.css" />
      </head>
      <body class="wpa-login">
        <div class="wpa-login-box">
          <a href="/" class="wpa-login-logo"><img src="/brand/logo.webp" alt="Pottery by Tolu" width="84" height="84" /></a>
          {children}
          <p class="wpa-login-back"><a href="/">← Go to Pottery by Tolu</a></p>
        </div>
      </body>
    </html>
  );
}

export const AddNew = ({ href, label = 'Add New' }: { href: string; label?: string }) => <a class="wpa-btn-secondary" href={href}>{label}</a>;

export type Column<T> = { key: string; label: string; render: (row: T) => Child; primary?: boolean; sort?: string; width?: string };

/** WordPress list table: filter links, search, rows with Edit / Delete actions, pagination. */
export function ListTable<T extends { id: number | string }>({ rows, columns, editHref, deleteAction, filters, search, total, page, perPage, baseHref, empty }: {
  rows: T[]; columns: Column<T>[]; editHref?: (r: T) => string; deleteAction?: (r: T) => string;
  filters?: { label: string; href: string; count?: number; current?: boolean }[]; search?: { name: string; value: string; placeholder: string };
  total: number; page: number; perPage: number; baseHref: string; empty?: string;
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
      <div class="wpa-tablenav"><span class="wpa-items">{total} item{total === 1 ? '' : 's'}</span>{pages > 1 && <Pager page={page} pages={pages} link={link} />}</div>
      <div class="wpa-table-wrap">
        <table class="wpa-table">
          <thead><tr>{columns.map((c) => <th scope="col" style={c.width ? `width:${c.width}` : undefined} class={c.primary ? 'primary' : ''}>{c.label}</th>)}</tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colspan={columns.length} class="wpa-empty">{empty ?? 'No items found.'}</td></tr>}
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
