'use client';
/**
 * When a page couldn't load (the API refused or didn't answer), plain words and Try again
 * instead of Next's "Application error" (UX audit M52). The sidebar stays, so other sections
 * can still be opened.
 */
import { useEffect } from 'react';

export default function ConsoleError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="card stack" role="alert" data-testid="page-error">
      <h1>This page didn&apos;t load</h1>
      <p className="muted">
        The game&apos;s server didn&apos;t answer, or answered with an error. Try again in a moment; if it
        keeps happening, the other sections in the menu still work.
      </p>
      {error.digest ? <p className="small muted mono">Reference: {error.digest}</p> : null}
      <div className="row">
        <button type="button" className="primary" onClick={reset}>
          Try again
        </button>
      </div>
    </div>
  );
}
