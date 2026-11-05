'use client';
/**
 * The console's sections as a sidebar, grouped. On a wide screen it sits on the left; on a phone
 * it is a drawer behind a "Menu" button, so the page starts at the top instead of under a row
 * of links. It closes when a section is picked, on its Close button, on Escape, or on a tap
 * outside it.
 */
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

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
              <p className="nav-heading">{group.name}</p>
              {items}
            </div>
          );
        })}
      </nav>
    </>
  );
}
