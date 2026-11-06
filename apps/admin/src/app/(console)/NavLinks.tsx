'use client';
/**
 * The console's sections as a sidebar, grouped. On a wide screen it sits on the left; on a phone
 * it is a drawer behind a "Menu" button, so the page starts at the top instead of under a row
 * of links. It closes when a section is picked, on its Close button, on Escape, or on a tap
 * outside it. Each group's heading folds it away and opens it again; the browser remembers which
 * are folded, and opening a page in a folded group opens that group.
 */
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

const FOLDED_KEY = 'console-nav-folded';

export interface NavLink {
  href: string;
  label: string;
  group: string;
}

export function NavLinks({ links }: { links: NavLink[] }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const isCurrent = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const current = links.find((l) => isCurrent(l.href));

  useEffect(() => setOpen(false), [pathname]);

  // Folded groups, remembered in this browser only; a missing or blocked store folds nothing.
  const [folded, setFolded] = useState<string[]>([]);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(FOLDED_KEY) ?? '[]') as unknown;
      if (Array.isArray(saved)) setFolded(saved.filter((g): g is string => typeof g === 'string'));
    } catch {
      // No storage: every group stays open.
    }
  }, []);
  const saveFolded = (next: string[]) => {
    setFolded(next);
    try {
      localStorage.setItem(FOLDED_KEY, JSON.stringify(next));
    } catch {
      // Not remembered; it still folds for now.
    }
  };
  // The group of the page being opened is never left folded.
  const currentGroup = current?.group;
  useEffect(() => {
    if (currentGroup) setFolded((f) => (f.includes(currentGroup) ? f.filter((g) => g !== currentGroup) : f));
  }, [currentGroup]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    document.body.classList.add('drawer-open');
    // Focus goes into the drawer, and back to Menu when it closes.
    close.current?.focus();
    const back = toggle.current;
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.classList.remove('drawer-open');
      back?.focus();
    };
  }, [open]);

  const groups: Array<{ name: string; links: NavLink[] }> = [];
  for (const link of links) {
    const last = groups.at(-1);
    if (last && last.name === link.group) last.links.push(link);
    else groups.push({ name: link.group, links: [link] });
  }

  return (
    <>
      <button
        ref={toggle}
        type="button"
        className="nav-toggle"
        aria-expanded={open}
        aria-controls="console-nav"
        onClick={() => setOpen((o) => !o)}
      >
        <span className="nav-toggle-icon" aria-hidden="true">
          ☰
        </span>
        Menu{current ? <span className="nav-toggle-current"> · {current.label}</span> : null}
      </button>
      {open ? <div className="nav-backdrop" onClick={() => setOpen(false)} aria-hidden="true" /> : null}
      <nav id="console-nav" className={open ? 'nav open' : 'nav'} aria-label="Console">
        {/* On a phone, a plain way out of the drawer (UX audit L37). */}
        <button
          ref={close}
          type="button"
          className="nav-close"
          onClick={() => setOpen(false)}
          data-testid="nav-close"
        >
          <span aria-hidden="true">×</span> Close
        </button>
        {groups.map((group) => {
          const items = group.links.map((link) => (
            <Link key={link.href} href={link.href} aria-current={isCurrent(link.href) ? 'page' : undefined}>
              {link.label}
            </Link>
          ));
          // The pages used least, folded away unless one of them is open (UX audit L36).
          return group.name === 'More' ? (
            <details className="nav-more" key={group.name} open={group.links.some((l) => isCurrent(l.href))}>
              <summary className="nav-heading" data-testid="nav-more">
                More
              </summary>
              <div className="nav-group">{items}</div>
            </details>
          ) : (
            <div className="nav-group" key={group.name}>
              <button
                type="button"
                className="nav-heading nav-fold"
                aria-expanded={!folded.includes(group.name)}
                aria-controls={`nav-${group.name}`}
                onClick={() =>
                  saveFolded(
                    folded.includes(group.name)
                      ? folded.filter((g) => g !== group.name)
                      : [...folded, group.name],
                  )
                }
                data-testid={`nav-fold-${group.name}`}
              >
                {group.name}
              </button>
              <div id={`nav-${group.name}`} className="nav-items" hidden={folded.includes(group.name)}>
                {items}
              </div>
            </div>
          );
        })}
      </nav>
    </>
  );
}
