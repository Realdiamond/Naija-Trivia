// The site log (Admin → Settings → Site log, owner only): one line for each thing worth knowing later, from the
// server and from customers' phones and computers. When a customer calls ("the card box wouldn't load", "I paid
// but got no email"), search their email or order code and read what happened, step by step.
// Rules: never card numbers, card tokens, passwords or codes that open something; paths without query strings;
// short messages. Lines older than 90 days are deleted by the scheduled job.
import type { Env } from '../env';
import { deviceLabel } from './device';
import { safePath } from './watch';

export type LogLevel = 'info' | 'warn' | 'error';
export type LogEntry = {
  level: LogLevel; area: string; event: string; message: string;
  order?: string | null; email?: string | null; path?: string | null; ua?: string | null; detail?: Record<string, unknown> | null;
  source?: 'server' | 'browser';
};

export const KEEP_DAYS = 90;
export const AREAS = ['checkout', 'payment', 'booking', 'email', 'calendar', 'site', 'admin', 'login'] as const;

const clip = (s: unknown, n: number) => String(s ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, n);
const orderCode = (s: unknown) => (typeof s === 'string' && /^[A-Za-z0-9_-]{8,32}$/.test(s) ? s : null);
const emailOf = (s: unknown) => { const e = clip(s, 200).toLowerCase(); return /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(e) ? e : null; };
// anything that looks like a card number or a long secret is blanked before it is stored
export const scrub = (s: string) => s.replace(/\b\d(?:[ -]?\d){11,}\b/g, '[number removed]').replace(/\b(cnon|ccof|sq0[a-z]{3})[:\-_][\w-]+/gi, '[token removed]');

/** Writes one line. Never throws: logging must not break the page that is being logged. */
export async function siteLog(env: Env, e: LogEntry): Promise<void> {
  try {
    const detail = e.detail ? scrub(JSON.stringify(e.detail)).slice(0, 1500) : null;
    await env.DB.prepare(
      'INSERT INTO site_log (level, source, area, event, message, order_code, email, path, device, detail) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).bind(e.level, e.source ?? 'server', clip(e.area, 20), clip(e.event, 60), scrub(clip(e.message, 500)), orderCode(e.order), emailOf(e.email),
      e.path ? safePath(e.path.split('?')[0]!) : null, e.ua ? deviceLabel(e.ua).slice(0, 80) : null, detail).run();
  } catch (err) {
    console.log(JSON.stringify({ event: 'site_log_failed', error: String(err).slice(0, 200) }));
  }
}

/** The scheduled job: lines older than 90 days go. */
export async function trimSiteLog(env: Env): Promise<void> {
  const cutoff = new Date(Date.now() - KEEP_DAYS * 86400_000).toISOString().slice(0, 19) + 'Z';
  await env.DB.prepare('DELETE FROM site_log WHERE at < ?').bind(cutoff).run();
}

// ------------------------------------------------------------------ what customers' browsers may report
// Only these events are accepted from browsers, each with a fixed area and level, so a browser cannot write
// anything that looks like a server problem or flood the log with made-up kinds.
export const BROWSER_EVENTS: Record<string, { area: (typeof AREAS)[number]; level: LogLevel; text: string }> = {
  js_error: { area: 'site', level: 'error', text: 'A script error on the page' },
  card_form_failed: { area: 'payment', level: 'error', text: 'The card box did not load' },
  square_missing: { area: 'payment', level: 'error', text: 'Square’s payment script did not load' },
  card_declined: { area: 'payment', level: 'warn', text: 'The card was not accepted' },
  card_check_failed: { area: 'payment', level: 'warn', text: 'Square could not check the card details' },
  pay_failed: { area: 'payment', level: 'warn', text: 'Paying did not go through' },
  order_failed: { area: 'checkout', level: 'warn', text: 'The booking could not be made' },
  offline: { area: 'checkout', level: 'warn', text: 'The customer’s connection dropped' },
  total_changed: { area: 'checkout', level: 'info', text: 'The total changed while paying' },
  wallet_failed: { area: 'payment', level: 'warn', text: 'Apple Pay or Google Pay did not work' },
  phone_box_failed: { area: 'checkout', level: 'warn', text: 'The phone number box did not load' },
  human_check_failed: { area: 'checkout', level: 'warn', text: 'The “I’m human” check did not load' },
  slow_page: { area: 'site', level: 'info', text: 'The page took a long time to load' },
};
