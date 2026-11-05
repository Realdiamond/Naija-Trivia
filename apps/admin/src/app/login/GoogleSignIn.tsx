'use client';
/** "Sign in with Google" for staff (Google Identity Services); the ID token goes to the API. */
import { useEffect, useRef, useState } from 'react';
import { signInWithGoogle } from './actions';

interface GoogleId {
  initialize(options: { client_id: string; callback: (response: { credential: string }) => void }): void;
  renderButton(element: HTMLElement, options: { theme: 'filled_black'; size: 'large'; width: number }): void;
}

export function GoogleSignIn({ clientId }: { clientId: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  // After an account is picked, while the API checks the staff list.
  const [signingIn, setSigningIn] = useState(false);

  useEffect(() => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = () => {
      const id = (window as unknown as { google: { accounts: { id: GoogleId } } }).google.accounts.id;
      id.initialize({
        client_id: clientId,
        callback: ({ credential }) => {
          setSigningIn(true);
          setError(null);
          void signInWithGoogle(credential).then((state) => {
            // On success the page moves on; a refusal shows the button again with the reason.
            setError(state.error);
            setSigningIn(false);
          });
        },
      });
      // As wide as there is room for, up to Google's 400 px, so it fits a narrow phone.
      if (host.current) {
        const width = Math.min(400, Math.max(200, host.current.clientWidth || 360));
        id.renderButton(host.current, { theme: 'filled_black', size: 'large', width });
      }
    };
    script.onerror = () => setError('Google sign-in could not load. Check your connection.');
    document.head.appendChild(script);
    return () => script.remove();
  }, [clientId]);

  return (
    <>
      <div ref={host} className="google-host" hidden={signingIn} />
      {signingIn ? (
        <p className="muted" role="status" data-testid="signing-in">
          Signing you in…
        </p>
      ) : null}
      {error ? <p className="error">{error}</p> : null}
    </>
  );
}
