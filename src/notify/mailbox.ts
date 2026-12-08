// The website's mailbox login (Hostinger) and plain-English reasons for failed emails.
// The login can be set in the admin (Settings → Connections), where it is stored encrypted, or as Cloudflare
// secrets (SMTP_USER / SMTP_PASSWORD). A login saved in the admin is used first; Cloudflare is the fallback.
import type { Env } from '../env';
import { seal, unseal } from './gconnect';

export type MailLogin = { user: string | null; pass: string | null; source: 'admin' | 'cloudflare' | 'none'; updatedAt?: string; updatedBy?: string; broken?: boolean };

const bind = (name: string) => `site-secret:${name}`; // ties each sealed value to its own row

/** The login the website sends with. Never logged and never sent to a page. */
export async function mailLogin(env: Env): Promise<MailLogin> {
  let rows: { name: string; sealed: string; updated_at: string; updated_by: string }[] = [];
  try {
    rows = (await env.DB.prepare("SELECT name, sealed, updated_at, updated_by FROM site_secrets WHERE name IN ('SMTP_USER','SMTP_PASSWORD')").all<typeof rows[number]>()).results;
  } catch { /* table not there yet (before the migration): use Cloudflare */ }
  const pw = rows.find((r) => r.name === 'SMTP_PASSWORD');
  if (pw) {
    try {
      const pass = await unseal(env, pw.sealed, bind('SMTP_PASSWORD'));
      const u = rows.find((r) => r.name === 'SMTP_USER');
      const user = u ? await unseal(env, u.sealed, bind('SMTP_USER')) : env.SMTP_USER || null;
      return { user, pass, source: 'admin', updatedAt: pw.updated_at, updatedBy: pw.updated_by };
    } catch {
      // the encryption key changed (e.g. the site moved without copying GOOGLE_TOKEN_KEY): fall back, and say so
      console.log(JSON.stringify({ event: 'mail_login_unreadable' }));
      if (env.SMTP_PASSWORD) return { user: env.SMTP_USER || null, pass: env.SMTP_PASSWORD, source: 'cloudflare', broken: true };
      return { user: null, pass: null, source: 'none', broken: true };
    }
  }
  if (env.SMTP_PASSWORD) return { user: env.SMTP_USER || null, pass: env.SMTP_PASSWORD, source: 'cloudflare' };
  return { user: null, pass: null, source: 'none' };
}

type EmailSettings = { smtp_host?: string; smtp_port?: number };
/** Where emails are sent from: Hostinger (Settings → Email), or the stand-in server on a developer machine. */
export function smtpServer(env: Env, email: EmailSettings): { host: string; port: number; plainLocal: boolean } {
  const t = env.ENVIRONMENT === 'development' ? /^localhost:(\d{2,5})$/.exec(env.SMTP_TEST_SERVER ?? '') : null;
  if (t) return { host: '127.0.0.1', port: Number(t[1]), plainLocal: true };
  return { host: email.smtp_host || 'smtp.hostinger.com', port: Number(email.smtp_port || 587), plainLocal: false };
}

export async function emailReady(env: Env): Promise<boolean> {
  return !!(await mailLogin(env)).pass;
}

/** Saves (encrypted) the mailbox login. `user` empty = the studio's sender address is used. */
export async function saveMailLogin(env: Env, user: string, pass: string, by: string) {
  const now = new Date().toISOString();
  const up = 'INSERT INTO site_secrets (name, sealed, updated_at, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT(name) DO UPDATE SET sealed = excluded.sealed, updated_at = excluded.updated_at, updated_by = excluded.updated_by';
  await env.DB.batch([
    env.DB.prepare(up).bind('SMTP_PASSWORD', await seal(env, pass, bind('SMTP_PASSWORD')), now, by),
    user ? env.DB.prepare(up).bind('SMTP_USER', await seal(env, user, bind('SMTP_USER')), now, by) : env.DB.prepare("DELETE FROM site_secrets WHERE name = 'SMTP_USER'"),
  ]);
}

export async function clearMailLogin(env: Env) {
  await env.DB.prepare("DELETE FROM site_secrets WHERE name IN ('SMTP_USER','SMTP_PASSWORD')").run();
}

/** Can this site encrypt a login? (needs the Worker secret GOOGLE_TOKEN_KEY) */
export async function canStoreSecrets(env: Env): Promise<boolean> {
  try { await seal(env, 'x'); return true; } catch { return false; }
}

/**
 * Turns a technical sending error into a sentence the studio can act on.
 * `retry` = the website will keep trying by itself; otherwise someone has to fix something first.
 */
export function explainError(raw: string | null | undefined): { text: string; retry: boolean } | null {
  if (!raw) return null;
  const e = String(raw);
  if (/SMTP \(auth\)|\b535\b|\b534\b|authentication/i.test(e)) return { text: 'Hostinger refused the email password. Update it in Settings → Connections, then press “Try again”.', retry: false };
  if (/no-email\.invalid/i.test(e)) return { text: 'This customer has no email address on file (copied from the old website).', retry: false };
  if (/SMTP RCPT → 5\d\d/.test(e)) return { text: 'The recipient’s email address was refused. Check the customer’s email address.', retry: false };
  if (/SMTP \. → 5\d\d|DATA END/i.test(e)) return { text: 'Hostinger’s spam filter refused this email (the same thing sometimes happened on the old website). Check the wording, then press “Resend”.', retry: false };
  if (/\b(421|450|451|452)\b|limit|quota|too many/i.test(e)) return { text: 'Hostinger is limiting how many emails go out right now. The website keeps trying by itself.', retry: true };
  if (/SMTP (timeout|connection closed|greeting)|connect|network|socket/i.test(e)) return { text: 'Hostinger’s mail server could not be reached. The website keeps trying by itself.', retry: true };
  if (/google|calendar|invalid_grant|Disconnected/i.test(e)) return { text: 'Google Calendar did not accept this update. Check Settings → Google Calendar.', retry: true };
  return { text: 'Something went wrong while sending. The website keeps trying by itself.', retry: true };
}
