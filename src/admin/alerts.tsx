// The bell in the admin top bar: a short list of things someone needs to do something about.
// Only real problems go here (emails not going out, a calendar to reconnect, website errors, unread messages,
// 2-step login off). Things that sort themselves out (seats held for payment) or are only news stay on the home page.
import type { Env } from '../env';
import type { AdminUser } from '../lib/auth';
import { siteHealth } from '../lib/watch';
import { squareReady } from '../booking/square';
import { mailHealth } from './mail';

export type Alert = { tone: 'red' | 'amber' | 'blue'; title: string; text: string; href?: string; link?: string };

const safe = <T,>(p: Promise<T>, fallback: T) => p.catch(() => fallback);

export async function getAlerts(env: Env, user: AdminUser): Promise<Alert[]> {
  const owner = user.role === 'owner';
  const dayAgo = new Date(Date.now() - 86400_000).toISOString().slice(0, 19) + 'Z';
  const [mail, unread, calBroken, health, logErrors] = await Promise.all([
    safe(mailHealth(env), null),
    safe(env.DB.prepare('SELECT COUNT(*) n FROM messages WHERE read_at IS NULL').first<{ n: number }>().then((r) => r?.n ?? 0), 0),
    safe(env.DB.prepare("SELECT google_email FROM calendar_connections WHERE status = 'broken'").all<{ google_email: string }>().then((r) => r.results), []),
    owner ? safe(siteHealth(env), null) : Promise.resolve(null),
    owner ? safe(env.DB.prepare("SELECT COUNT(*) n FROM site_log WHERE level = 'error' AND at >= ?").bind(dayAgo).first<{ n: number }>().then((r) => r?.n ?? 0), 0) : Promise.resolve(0),
  ]);
  const out: Alert[] = [];
  const s = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

  if (mail && !mail.ready) {
    out.push({ tone: mail.waitingEmails ? 'red' : 'amber', title: 'Emails are not being sent',
      text: `The website has no email password yet.${mail.waitingEmails ? ` ${s(mail.waitingEmails, 'email is', 'emails are')} waiting.` : ''}`,
      ...(owner ? { href: '/admin/connections', link: 'Add it in Connections' } : { text: 'The website has no email password yet. Please tell the owner.' }) });
  } else if (mail && (mail.failed || mail.retrying)) {
    out.push({ tone: mail.failed ? 'red' : 'amber', title: mail.failed ? `${s(mail.failed, 'email', 'emails')} could not be sent` : `${s(mail.retrying, 'email is', 'emails are')} being tried again`,
      text: mail.reason ?? 'The email log shows what went wrong.', href: '/admin/deliveries', link: 'Open the email log' });
  }
  if (health && (health.errors1 >= 5 || health.cronLate)) {
    out.push({ tone: 'red', title: 'The website needs attention',
      text: health.cronLate ? 'The scheduled job (reminders, emails, releasing unpaid seats) has stopped running. Please tell your web developer.' : `${health.errors1} errors in the last hour or two. Please tell your web developer.`,
      href: '/admin#kh-attn-h', link: 'See details' });
  }
  if (logErrors > 0 && !(health && (health.errors1 >= 5 || health.cronLate))) {
    out.push({ tone: 'amber', title: `${s(logErrors, 'problem', 'problems')} in the site log today`, text: 'Something went wrong for a visitor or a scheduled job (for example a card box that did not load).',
      href: '/admin/site-log?level=error', link: 'Open the site log' });
  }
  if (calBroken.length) {
    out.push({ tone: 'red', title: 'Google Calendar needs reconnecting', text: 'Bookings are safe here, but they are not reaching the calendar.',
      ...(owner ? { href: '/admin/google-calendar', link: 'Reconnect' } : { text: 'Bookings are safe here, but they are not reaching the calendar. Please tell the owner.' }) });
  }
  if (!squareReady(env)) {
    out.push({ tone: 'amber', title: 'Card payments are not switched on', text: 'Customers can’t pay online until the Square keys are added.',
      ...(owner ? { href: '/admin/connections', link: 'Open Connections' } : {}) });
  }
  if (unread > 0) out.push({ tone: 'blue', title: s(unread, 'new message', 'new messages'), text: 'From the website’s contact forms.', href: '/admin/messages', link: unread === 1 ? 'Read it' : 'Read them' });
  if (!user.totp) out.push({ tone: 'amber', title: 'Switch on 2-step login', text: 'So a stolen password alone can’t open the admin. It takes two minutes.', href: '/admin/account', link: 'Set it up' });
  return out;
}
