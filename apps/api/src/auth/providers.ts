/**
 * The outside services sign-in depends on, behind small interfaces so tests and local
 * development run without accounts or network: SMS, email, Cloudflare Turnstile, and Google and
 * Apple ID-token checks (TRD FR-AUTH-2, FR-AUTH-3, doc 10 §1).
 */
import type { FastifyBaseLogger } from 'fastify';
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import type { Config } from '../config';
import { DevEmail, ResendEmail, type EmailSender } from './email';
import { AfricasTalkingSms, DevSms, FailoverSms, TermiiSms, type SmsSender } from './sms';

export interface CaptchaVerifier {
  verify(token: string, ip: string): Promise<boolean>;
}

export interface VerifiedIdToken {
  subject: string;
  email?: string;
  emailVerified?: boolean;
  /** Google Workspace domain (`hd`), for staff sign-in to the admin console. */
  hostedDomain?: string;
  nonce?: string;
}

export interface IdTokenVerifier {
  /** Throws if the token is not valid for us. */
  verify(token: string): Promise<VerifiedIdToken>;
}

export interface AuthProviders {
  /** Null when phone sign-in is off (production without an SMS provider). */
  sms: SmsSender | null;
  /** Null when email sign-in is off (production without Resend). */
  email: EmailSender | null;
  captcha: CaptchaVerifier;
  /** Null when the sign-in method is not configured. */
  google: IdTokenVerifier | null;
  apple: IdTokenVerifier | null;
  /** Staff sign-in to the admin console: a separate Google client, never the players' one. */
  adminGoogle: IdTokenVerifier | null;
}

export const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];
export const APPLE_ISSUERS = ['https://appleid.apple.com'];

export function idTokenVerifier(options: {
  issuers: string[];
  audiences: string[];
  keys: JWTVerifyGetKey;
  now: () => number;
}): IdTokenVerifier {
  return {
    async verify(token) {
      const { payload } = await jwtVerify(token, options.keys, {
        issuer: options.issuers,
        audience: options.audiences,
        algorithms: ['RS256', 'ES256'],
        currentDate: new Date(options.now()),
      });
      if (typeof payload.sub !== 'string' || payload.sub.length === 0)
        throw new Error('token has no subject');
      return {
        subject: payload.sub,
        email: typeof payload.email === 'string' ? payload.email : undefined,
        emailVerified: payload.email_verified === true || payload.email_verified === 'true',
        hostedDomain: typeof payload.hd === 'string' ? payload.hd : undefined,
        nonce: typeof payload.nonce === 'string' ? payload.nonce : undefined,
      };
    },
  };
}

/** Cloudflare's reasons that mean our own setup is wrong, not the player. */
const SETUP_ERRORS = ['missing-input-secret', 'invalid-input-secret'];

/**
 * Cloudflare Turnstile server-side check. A network failure counts as a failed check. Cloudflare's
 * reason for a refusal is logged; one that says our secret is wrong goes to `onSetupProblem` (a
 * staff alert), since then every code request fails, not just a bot's.
 */
export class TurnstileVerifier implements CaptchaVerifier {
  constructor(
    private readonly secret: string,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly log?: Pick<FastifyBaseLogger, 'warn'>,
    private readonly onSetupProblem?: (codes: string[]) => void,
  ) {}

  async verify(token: string, ip: string): Promise<boolean> {
    try {
      const res = await this.fetchImpl('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        body: new URLSearchParams({ secret: this.secret, response: token, remoteip: ip }),
        signal: AbortSignal.timeout(5000),
      });
      const body = (await res.json().catch(() => ({}))) as { success?: boolean; 'error-codes'?: string[] };
      if (res.ok && body.success === true) return true;
      const codes = body['error-codes'] ?? [`http-${res.status}`];
      this.log?.warn({ codes }, 'Turnstile refused a check');
      if (codes.some((c) => SETUP_ERRORS.includes(c))) this.onSetupProblem?.(codes);
      return false;
    } catch {
      this.log?.warn({ codes: ['unreachable'] }, 'Turnstile could not be reached');
      return false;
    }
  }
}

export function createAuthProviders(
  config: Config,
  log: FastifyBaseLogger,
  now: () => number,
  /** Told when a provider says our own settings are wrong (e.g. the Turnstile secret). */
  onSetupProblem?: (problem: string) => void,
): AuthProviders {
  const senders: SmsSender[] = [];
  if (config.sms.termii) senders.push(new TermiiSms(config.sms.termii));
  if (config.sms.africasTalking) senders.push(new AfricasTalkingSms(config.sms.africasTalking));
  // DevSms only outside production; production without a provider has phone sign-in off.
  const sms =
    senders.length > 0 ? new FailoverSms(senders, log) : config.phoneSignIn ? new DevSms(log) : null;

  const email = config.resend
    ? new ResendEmail(config.resend)
    : config.emailSignIn
      ? new DevEmail(log)
      : null;

  const captcha: CaptchaVerifier = config.turnstileSecret
    ? new TurnstileVerifier(config.turnstileSecret, fetch, log, (codes) =>
        onSetupProblem?.(
          `Cloudflare says TURNSTILE_SECRET is wrong (${codes.join(', ')}), so nobody can get a sign-in code on the website. In Heroku's Config Vars, set it to the widget's Secret key (not the Site key), with no spaces.`,
        ),
      )
    : { verify: async (token) => token.length > 0 };

  const googleKeys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
  return {
    sms,
    email,
    captcha,
    google:
      config.googleClientIds.length > 0
        ? idTokenVerifier({
            issuers: GOOGLE_ISSUERS,
            audiences: config.googleClientIds,
            keys: googleKeys,
            now,
          })
        : null,
    apple:
      config.appleAudiences.length > 0
        ? idTokenVerifier({
            issuers: APPLE_ISSUERS,
            audiences: config.appleAudiences,
            keys: createRemoteJWKSet(new URL('https://appleid.apple.com/auth/keys')),
            now,
          })
        : null,
    adminGoogle:
      config.adminGoogleClientIds.length > 0
        ? idTokenVerifier({
            issuers: GOOGLE_ISSUERS,
            audiences: config.adminGoogleClientIds,
            keys: googleKeys,
            now,
          })
        : null,
  };
}
