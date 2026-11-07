/**
 * The human check before a sign-in code is sent (doc 10 §1): Cloudflare Turnstile, which the web
 * needs every time. Most people pass without seeing anything. When Cloudflare wants a tap, it
 * shows in a small window in the middle of the screen with a line saying why (the owner's ask of
 * 7 Nov 2026: pinned at the bottom it covered the page's text), and Cancel closes it.
 * Without a site key (development) the API's stand-in accepts any token.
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
      'before-interactive-callback': () => void;
    },
  ): string;
  remove(widgetId: string): void;
}

/** The player closed the check: nothing to say, they can tap Send code again. */
export class CaptchaCancelled extends Error {}

export const captchaAvailable = true;

function element<K extends keyof HTMLElementTagNameMap>(tag: K, css: string, text?: string) {
  const el = document.createElement(tag);
  el.style.cssText = css;
  if (text) el.textContent = text;
  return el;
}

export async function captchaToken(): Promise<string | undefined> {
  if (!TURNSTILE_SITE_KEY) return 'development';
  await loadScript('https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit');
  const turnstile = (window as unknown as { turnstile: Turnstile }).turnstile;
  const t = (key: Parameters<typeof translate>[1]) => translate(useLanguage.getState().language, key);

  // Invisible until Cloudflare asks for a tap, so most people never see it.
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

  let id: string | undefined;
  try {
    return await new Promise<string>((resolve, reject) => {
      cancel.onclick = () => reject(new CaptchaCancelled('cancelled'));
      id = turnstile.render(widget, {
        sitekey: TURNSTILE_SITE_KEY,
        appearance: 'interaction-only',
        theme: 'light',
        callback: resolve,
        'error-callback': () => reject(new Error('Turnstile failed')),
        'before-interactive-callback': () => {
          backdrop.style.opacity = '1';
          backdrop.style.pointerEvents = 'auto';
          cancel.focus();
        },
      });
    });
  } finally {
    if (id) turnstile.remove(id);
    backdrop.remove();
  }
}
