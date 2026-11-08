/** The signed-in console: the top bar with search, and a sidebar of the sections this staff member may use. */
import Link from 'next/link';
import type { ReactNode } from 'react';
import {
  ANALYTICS_BOARD_PERMISSION,
  ANALYTICS_BOARDS,
  type AdminProfile,
  type AdminRole,
} from '@sheyyousabi/shared-types';
import { adminApi } from '../../lib/api';
import { roleName } from '../../lib/roles';
import { ToastProvider } from '../../lib/toast';
import { signOut } from '../login/actions';
import { NavLinks, type NavLink } from './NavLinks';
import { SessionWatch } from './SessionWatch';

/**
 * Each role's own section comes first in the menu (UX audit L36): questions for the question
 * team, players for support, the game for LiveOps; everyone else starts at the dashboards. The
 * pages used least sit under More, at the bottom.
 */
const GROUPS = ['Dashboards', 'Questions', 'Players', 'Game', 'Business', 'More'] as const;
const FIRST_GROUP: Partial<Record<AdminRole, (typeof GROUPS)[number]>> = {
  editor: 'Questions',
  fact_checker: 'Questions',
  writer: 'Questions',
  support: 'Players',
  moderator: 'Players',
  liveops: 'Game',
  finance: 'Business',
  dpo: 'Business',
};
const BROAD_ROLES: readonly AdminRole[] = ['owner', 'admin', 'analyst', 'growth', 'engineer', 'viewer'];

function groupOrder(roles: readonly AdminRole[]): string[] {
  const first = roles.some((r) => BROAD_ROLES.includes(r))
    ? 'Dashboards'
    : (roles.map((r) => FIRST_GROUP[r]).find(Boolean) ?? 'Dashboards');
  return [first, ...GROUPS.filter((g) => g !== first)];
}

/** "Ada Owner" → "AO", for the round badge in the top bar. */
function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : '')).toUpperCase() || '?';
}

function SearchIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" strokeWidth="2.4" />
      <path d="m15.5 15.5 5 5" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

export default async function ConsoleLayout({ children }: { children: ReactNode }) {
  const me = await adminApi<AdminProfile>('/admin/me');
  const can = (permission: AdminProfile['permissions'][number]) => me.permissions.includes(permission);
  const links: NavLink[] = [
    ...(can('overview.view')
      ? [
          { href: '/overview', label: 'Overview', group: 'Dashboards' },
          { href: '/live', label: 'Live', group: 'Dashboards' },
        ]
      : []),
    ...(ANALYTICS_BOARDS.some((b) => can(ANALYTICS_BOARD_PERMISSION[b]))
      ? [{ href: '/analytics', label: 'Analytics', group: 'Dashboards' }]
      : []),
    ...(can('segments.manage') ? [{ href: '/segments', label: 'Segments', group: 'Dashboards' }] : []),
    ...(can('players.search') ? [{ href: '/players', label: 'Players', group: 'Players' }] : []),
    ...(can('players.support') ? [{ href: '/support', label: 'Support', group: 'Players' }] : []),
    ...(can('players.moderate') ? [{ href: '/integrity', label: 'Integrity', group: 'Players' }] : []),
    ...(can('players.moderate')
      ? [{ href: '/player-reports', label: 'Player reports', group: 'Players' }]
      : []),
    ...(can('liveops.daily') ? [{ href: '/daily', label: 'Daily', group: 'Game' }] : []),
    ...(can('liveops.flags') || can('liveops.config')
      ? [{ href: '/liveops', label: 'LiveOps', group: 'Game' }]
      : []),
    ...(can('content.view')
      ? [
          { href: '/questions', label: 'Questions', group: 'Questions' },
          { href: '/bank', label: 'Question bank', group: 'Questions' },
          { href: '/packs', label: 'Packs', group: 'Questions' },
          { href: '/categories', label: 'Categories', group: 'Questions' },
          { href: '/word-cards', label: 'Word cards', group: 'Questions' },
          { href: '/reports', label: 'Reports', group: 'Questions' },
        ]
      : []),
    ...(can('content.import') ? [{ href: '/import', label: 'Import', group: 'Questions' }] : []),
    ...(can('commerce.view') ? [{ href: '/commerce', label: 'Commerce', group: 'Business' }] : []),
    ...(can('compliance.view') ? [{ href: '/compliance', label: 'Compliance', group: 'Business' }] : []),
    ...(can('staff.manage') ? [{ href: '/staff', label: 'Staff and roles', group: 'More' }] : []),
    ...(can('audit.view') ? [{ href: '/audit', label: 'Audit log', group: 'More' }] : []),
    ...(can('alerts.manage') ? [{ href: '/alerts', label: 'Alert rules', group: 'More' }] : []),
    { href: '/phones', label: 'Staff phones', group: 'More' },
  ];
  const roles = me.roles.map(roleName).join(', ') || 'no roles';
  const order = groupOrder(me.roles);
  links.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
  return (
    <>
      <header className="topbar">
        <Link className="brand" href="/">
          Shey You Sabi? <span>Admin</span>
        </Link>
        {me.permissions.includes('players.search') ? (
          <>
            <form className="search" action="/players" role="search">
              {/* A search box, with a button for it, not only placeholder text (UX audit L39). */}
              <input
                type="search"
                name="q"
                aria-label="Search players"
                placeholder="Username, user ID, phone, device ID or duel ID"
                data-testid="search"
              />
              <button
                type="submit"
                aria-label="Search players"
                title="Search players"
                data-testid="search-go"
              >
                <SearchIcon />
              </button>
            </form>
            {/* On a phone the search box waits behind its button, so the bar stays one slim row. */}
            <details className="m-search">
              <summary aria-label="Search players" title="Search players" data-testid="m-search-open">
                <SearchIcon />
              </summary>
              <form className="m-search-box" action="/players" role="search">
                <input
                  type="search"
                  name="q"
                  aria-label="Search players"
                  placeholder="Username, user ID, phone or duel ID"
                  data-testid="m-search"
                />
                <button type="submit" className="primary">
                  Search
                </button>
              </form>
            </details>
          </>
        ) : null}
        <div className="who">
          <span className="who-avatar" aria-hidden="true">
            {initials(me.name)}
          </span>
          <span className="who-text" data-testid="staff-name" title={`${me.name} · ${roles}`}>
            <span className="who-name">{me.name}</span>
            <span className="who-roles"> · {roles}</span>
          </span>
          <form action={signOut}>
            <button type="submit" className="who-out" aria-label="Sign out" title="Sign out">
              <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M10 16l-4-4 4-4M6 12h10"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span className="who-out-text">Sign out</span>
            </button>
          </form>
        </div>
      </header>
      <div className="shell">
        <NavLinks links={links} />
        <main className="main">
          <SessionWatch />
          <ToastProvider>{children}</ToastProvider>
        </main>
      </div>
    </>
  );
}
