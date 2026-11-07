/** "You're joining Tolu's party" (mockup 29): who is in, and a nickname is all it takes. */
import { useEffect, useState } from 'preact/hooks';
import type { PartyRoomPreview, PartySeat } from '@sheyyousabi/shared-types';
import { join, preview, RequestError, saveSeat, signedInAccount } from './api';
import { fullApp } from './links';

export function Join({ code, onSeat }: { code: string; onSeat: (seat: PartySeat) => void }) {
  const [room, setRoom] = useState<PartyRoomPreview | null>(null);
  const [missing, setMissing] = useState(false);
  // Any other failure (no connection, the server down) is said, not left on "Loading…".
  const [loadError, setLoadError] = useState<string | null>(null);
  const [nickname, setNickname] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Set once they leave the box: from then on, a name that's too short says why Join is grey.
  const [left, setLeft] = useState(false);
  const tooShort = nickname.trim().length < 2;
  // Signed in on this browser: the full web app joins them as themselves, with their avatar.
  const [checking, setChecking] = useState(true);
  useEffect(() => {
    let live = true;
    void signedInAccount().then((yes) => {
      if (!live) return;
      if (yes) location.replace(fullApp(code));
      else setChecking(false);
    });
    return () => {
      live = false;
    };
  }, [code]);

  useEffect(() => {
    let live = true;
    const load = () =>
      preview(code).then(
        (r) => live && (setRoom(r), setMissing(false), setLoadError(null)),
        (e: unknown) => {
          if (!live) return;
          if (e instanceof RequestError && e.status === 404) setMissing(true);
          else setLoadError(e instanceof Error ? e.message : 'Something went wrong.');
        },
      );
    void load();
    // Who is in changes as people arrive.
    const timer = setInterval(() => void load(), 5000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [code]);

  const submit = async (event: Event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const seat = await join(code, nickname.trim());
      saveSeat(seat);
      onSeat(seat);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
      setBusy(false);
    }
  };

  return (
    <main class="page dark">
      <p class="brand">
        Shey You Sabi? <span class="gold">Party</span>
      </p>
      {missing ? (
        <section class="stack">
          <h1>This party is not on.</h1>
          <p class="soft">Check the code, or ask for a new link.</p>
          <a class="button accent" href="/">
            Start your own party
          </a>
        </section>
      ) : !room && loadError ? (
        <section class="stack">
          <p class="error" role="alert" data-testid="party-load-error">
            {loadError}
          </p>
          <button class="button accent" onClick={() => location.reload()}>
            Try again
          </button>
        </section>
      ) : !room ? (
        <Placeholder label="Loading the room…" />
      ) : (
        <form class="stack" onSubmit={submit}>
          <p class="overline gold">Room {room.code}</p>
          <h1 data-testid="party-joining">You're joining {room.host}'s party</h1>
          <div class="people">
            {/* Letters only; the count beside them says it in words (UX audit L34). */}
            <div class="faces" aria-hidden="true">
              {room.names.map((name, i) => (
                <span key={`${name}${i}`} class="face" style={{ background: colourFor(name) }}>
                  {initial(name)}
                </span>
              ))}
            </div>
            <span>
              {room.players} {room.players === 1 ? 'person is' : 'people are'} in the lobby
            </span>
          </div>
          {room.status !== 'lobby' ? (
            <p class="soft">They are playing now: you come in at the next question.</p>
          ) : null}
          <label class="field">
            <span>Your nickname</span>
            <input
              value={nickname}
              onInput={(e) => setNickname((e.target as HTMLInputElement).value)}
              placeholder="e.g. Big Bolu"
              maxLength={20}
              autoComplete="nickname"
              onBlur={() => setLeft(true)}
              aria-invalid={left && tooShort}
              aria-describedby={left && tooShort ? 'nickname-hint' : undefined}
              data-testid="party-nickname"
            />
            {left && tooShort ? (
              <span id="nickname-hint" class="field-hint" role="alert" data-testid="party-nickname-hint">
                Use at least 2 letters or numbers.
              </span>
            ) : null}
          </label>
          <p class="soft small">That's all. No app, no sign-up.</p>
          {error ? (
            <p class="error" role="alert" data-testid="party-join-error">
              {error}
            </p>
          ) : null}
          <button
            class="button accent"
            type="submit"
            disabled={busy || checking || tooShort}
            data-testid="party-join"
          >
            {busy ? 'Joining…' : checking ? 'One moment…' : 'Join the game →'}
          </button>
          <a class="link" href={fullApp(code)}>
            Have an account? Sign in to keep your score
          </a>
        </form>
      )}
      <p class="soft small footnote">
        Works in Chrome, Safari, Samsung Internet, Opera and the WhatsApp browser. On Opera Mini? Open this
        link in Chrome.
      </p>
    </main>
  );
}

const PALETTE = ['#8E44AD', '#1F5F8B', '#7A5A1E', '#14231B', '#C0392B', '#008751'];

/**
 * A grey outline of the card that is coming, with what it's doing under it, so the page doesn't
 * jump from one line of text to a whole card (UX audit L33).
 */
export function Placeholder({ label }: { label: string }) {
  return (
    <section class="stack" role="status" aria-busy="true" data-testid="party-placeholder">
      <span class="skeleton sk-short" />
      <span class="skeleton sk-title" />
      <span class="skeleton sk-line" />
      <span class="skeleton sk-field" />
      <span class="skeleton sk-button" />
      <p class="soft small center-text">{label}</p>
    </section>
  );
}

export function colourFor(name: string): string {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[hash % PALETTE.length]!;
}

export const initial = (name: string) => (name.trim()[0] ?? '?').toUpperCase();
