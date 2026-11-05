'use client';
/**
 * Two things about the 12-hour staff session (UX audit M53): it remembers the page you are on,
 * so signing in again brings you back to it, and in the last 30 minutes it warns you, so you can
 * save what you're typing before the session ends.
 */
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

export const LAST_PAGE_COOKIE = 'wsa_last';
export const SESSION_UNTIL_COOKIE = 'wsa_session_until';
const WARN_MS = 30 * 60_000;

function readCookie(name: string): string | null {
  const found = document.cookie.split('; ').find((c) => c.startsWith(`${name}=`));
  return found ? decodeURIComponent(found.slice(name.length + 1)) : null;
}

export function SessionWatch() {
  const pathname = usePathname();
  const [left, setLeft] = useState<number | null>(null);

  useEffect(() => {
    const page = `${pathname}${window.location.search}`;
    document.cookie = `${LAST_PAGE_COOKIE}=${encodeURIComponent(page)}; path=/; max-age=${7 * 86400}; samesite=strict`;
  }, [pathname]);

  useEffect(() => {
    const until = Date.parse(readCookie(SESSION_UNTIL_COOKIE) ?? '');
    if (!Number.isFinite(until)) return;
    const tick = () => setLeft(until - Date.now());
    tick();
    const timer = setInterval(tick, 30_000);
    return () => clearInterval(timer);
  }, []);

  if (left === null || left > WARN_MS) return null;
  const minutes = Math.max(0, Math.ceil(left / 60_000));
  return (
    <p className="warn-note" role="status" data-testid="session-warning">
      {minutes > 0
        ? `Your session ends in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}. Save what you are working on; you will need to sign in again after.`
        : 'Your session has ended. The next save asks you to sign in again, then brings you back to this page.'}
    </p>
  );
}
