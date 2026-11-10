/**
 * Email for sign-in codes (build plan step 2.10): Resend, whose free plan sends 100 a day.
 * Outside production with no key set, codes go to the log instead (DevEmail), so sign-in works
 * locally without an account.
 */
import type { FastifyBaseLogger } from 'fastify';

export interface OutgoingEmail {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** Where a reply goes, e.g. the player who wrote to support. */
  replyTo?: string;
  /** Extra headers, e.g. List-Unsubscribe on reminder emails. */
  headers?: Record<string, string>;
}

export interface EmailSender {
  /** Sends the email and returns the name of the provider that took it; throws if it did not. */
  send(email: OutgoingEmail): Promise<string>;
}

type Fetch = typeof fetch;

/**
 * The top of our emails: the game's icon and name (the owner's ask of 7 Nov 2026). The icon is
 * the website's own, so it is always there; mail apps that hide pictures still show the name.
 */
export function emailHeader(webUrl: string): string {
  const icon = `${webUrl.replace(/\/+$/, '')}/icons/icon-192.png`;
  return `<tr><td style="padding-bottom:16px"><table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="padding-right:12px;vertical-align:middle"><img src="${icon}" width="44" height="44" alt="" style="display:block;border:0;border-radius:10px"></td>
<td style="font-size:22px;font-weight:bold;color:#008751;vertical-align:middle">Shey You Sabi?</td>
</tr></table></td></tr>`;
}

export class ResendEmail implements EmailSender {
  constructor(private readonly options: { apiKey: string; from: string; fetch?: Fetch }) {}

  async send(email: OutgoingEmail): Promise<string> {
    const res = await (this.options.fetch ?? fetch)('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${this.options.apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        from: this.options.from,
        to: [email.to],
        subject: email.subject,
        text: email.text,
        html: email.html,
        ...(email.replyTo ? { reply_to: email.replyTo } : {}),
        ...(email.headers ? { headers: email.headers } : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    // 429 is the plan's daily limit (or too many at once): the code is not sent and not counted.
    if (!res.ok) throw new Error(`resend answered ${res.status}`);
    return 'resend';
  }
}

/** `chidi.okeke@gmail.com` → `c•••@gmail.com`, for logs and staff. */
export function maskEmail(address: string): string {
  const at = address.lastIndexOf('@');
  if (at < 1) return '•••';
  return `${address[0]}•••${address.slice(at)}`;
}

/** Development and tests: no email leaves the machine; it is logged and kept. */
export class DevEmail implements EmailSender {
  readonly outbox: OutgoingEmail[] = [];

  constructor(private readonly log?: FastifyBaseLogger) {}

  async send(email: OutgoingEmail): Promise<string> {
    this.outbox.push(email);
    this.log?.info({ to: maskEmail(email.to), text: email.text }, 'Email not sent (development): here it is');
    return 'dev';
  }
}
