/**
 * The human check before a sign-in code is sent (doc 10 §1): Cloudflare Turnstile, which the web
 * needs every time. Most people pass without seeing anything. When Cloudflare wants a tap, it
 * shows in a small window in the middle of the screen with a line saying why (the owner's ask of
 * 7 Nov 2026: pinned at the bottom it covered the page's text), and Cancel closes it.
 *
 * The check starts when the sign-in page opens (prepareCaptcha), while the player types: started
 * only on "Send code", loading Cloudflare's script and running the check took up to 20 seconds
 * on a phone (the owner's report of 7 Nov 2026). A token is used once and lasts five minutes, so
 * an older one is thrown away and the check runs again. Without a site key (development) the
 * API's stand-in accepts any token.
 */
import { TURNSTILE_SITE_KEY } from '../config';
import { translate, useLanguage } from '../i18n';
import { loadScript } from '../platform/loadScript';
import { colors, fonts } from '../ui/theme';

interface Turnstile {
  render(
    container: HTMLElement,
    options: {
      sitekey: string;
      appearance: 'interaction-only';
      theme: 'light';
      callback: (token: string) => void;
      'error-callback': () => void;
      'expired-callback': () => void;
      'before-interactive-callback': () => void;
    },
  ): string;
  remove(widgetId: string): void;
}

/** The player closed the check: nothing to say, they can tap Send code again. */
export class CaptchaCancelled extends Error {}

export const captchaAvailable = true;

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
/** Cloudflare's tokens last 300 seconds; one older than this is not worth sending. */
const FRESH_MS = 240_000;

function element<K extends keyof HTMLElementTagNameMap>(tag: K, css: string, text?: string) {
  const el = document.createElement(tag);
  el.style.cssText = css;
  if (text) el.textContent = text;
  return el;
}

/** One running check: hidden until Cloudflare asks for a tap and the player is waiting for it. */
interface Check {
  token: Promise<string>;
  /** When Cloudflare gave the token, once it has. */
  passedAt: number | null;
  failed: boolean;
  /** The player tapped Send code: show the window if Cloudflare wants a tap. */
  wanted(): void;
  cancelled: Promise<never>;
  dispose(): void;
}

/** The check started ahead of time, if any (still loading, or running). */
let current: Promise<Check> | null = null;

async function startCheck(): Promise<Check> {
  await loadScript(SCRIPT);
  const turnstile = (window as unknown as { turnstile: Turnstile }).turnstile;
  const t = (key: Parameters<typeof translate>[1]) => translate(useLanguage.getState().language, key);

  const backdrop = element(
    'div',
    'position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;' +
      'padding:16px;box-sizing:border-box;background:rgba(14,26,20,0.5);opacity:0;pointer-events:none;' +
      'transition:opacity 0.15s',
  );
  backdrop.setAttribute('data-testid', 'captcha-check');
  const card = element(
    'div',
    `width:100%;max-width:360px;box-sizing:border-box;padding:20px;border-radius:20px;background:${colors.bg};` +
      'display:flex;flex-direction:column;align-items:center;gap:12px;text-align:center',
  );
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  const title = element(
    'div',
    `font-family:${fonts.heavy},sans-serif;font-size:20px;line-height:26px;color:${colors.ink}`,
    t('captcha.title'),
  );
  const body = element(
    'div',
    `font-family:${fonts.regular},sans-serif;font-size:15px;line-height:21px;color:${colors.inkSoft}`,
    t('captcha.body'),
  );
  const widget = element('div', 'min-height:65px;display:flex;justify-content:center');
  const cancel = element(
    'button',
    `font-family:${fonts.heavy},sans-serif;font-size:15px;color:${colors.primaryInk};background:none;border:0;` +
      'min-height:44px;padding:10px 16px;text-decoration:underline;cursor:pointer',
    t('captcha.cancel'),
  );
  cancel.type = 'button';
  card.append(title, body, widget, cancel);
  backdrop.appendChild(card);
  document.body.appendChild(backdrop);

  let needsTap = false;
  let waiting = false;
  const show = () => {
    backdrop.style.opacity = '1';
    backdrop.style.pointerEvents = 'auto';
    cancel.focus();
  };
  let id: string | undefined;
  const check: Check = {
    passedAt: null,
    failed: false,
    token: new Promise<string>((resolve, reject) => {
      id = turnstile.render(widget, {
        sitekey: TURNSTILE_SITE_KEY,
        appearance: 'interaction-only',
        theme: 'light',
        callback: (token) => {
          check.passedAt = Date.now();
          resolve(token);
        },
        'error-callback': () => {
          check.failed = true;
          reject(new Error('Turnstile failed'));
        },
        // Too old to send: the next "Send code" runs a fresh check.
        'expired-callback': () => {
          check.failed = true;
        },
        // Cloudflare wants a tap. While the player is still typing it waits for "Send code".
        'before-interactive-callback': () => {
          needsTap = true;
          if (waiting) show();
        },
      });
    }),
    cancelled: new Promise<never>((_, reject) => {
      cancel.onclick = () => reject(new CaptchaCancelled('cancelled'));
    }),
    wanted: () => {
      waiting = true;
      if (needsTap) show();
    },
    dispose: () => {
      if (id) turnstile.remove(id);
      backdrop.remove();
    },
  };
  // Nobody may be waiting on it yet: a failure is handled when the token is asked for.
  check.token.catch(() => undefined);
  check.cancelled.catch(() => undefined);
  return check;
}

/** Starts the check in the background, e.g. when the sign-in page opens. Safe to call again. */
export function prepareCaptcha(): void {
  if (!TURNSTILE_SITE_KEY || current) return;
  const starting = startCheck();
  current = starting;
  // The script didn't load: the next "Send code" tries again.
  starting.catch(() => {
    if (current === starting) current = null;
  });
}

/** Leaving the sign-in page: no check left running in the background. */
export function discardCaptcha(): void {
  const pending = current;
  current = null;
  void pending?.then((check) => check.dispose()).catch(() => undefined);
}

export async function captchaToken(): Promise<string | undefined> {
  if (!TURNSTILE_SITE_KEY) return 'development';
  const pending = current;
  current = null;
  let check = pending ? await pending.catch(() => null) : null;
  // Failed, expired, or passed too long ago: a fresh one.
  if (check && (check.failed || (check.passedAt !== null && Date.now() - check.passedAt > FRESH_MS))) {
    check.dispose();
    check = null;
  }
  check ??= await startCheck();
  try {
    check.wanted();
    return await Promise.race([check.token, check.cancelled]);
  } finally {
    check.dispose();
  }
}
