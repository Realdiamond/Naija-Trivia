import { randomBytes, randomInt } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { Redis } from 'ioredis';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { inject } from 'vitest';
import type { PartyTimings } from '@sheyyousabi/game-rules';
import type { AuthResponse, Platform } from '@sheyyousabi/shared-types';
import { buildApp } from '../src/app';
import { APPLE_ISSUERS, GOOGLE_ISSUERS, idTokenVerifier, type AuthProviders } from '../src/auth/providers';
import { DevEmail } from '../src/auth/email';
import { DevSms } from '../src/auth/sms';
import { createTokenService } from '../src/auth/tokens';
import { loadConfig } from '../src/config';
import { createPool } from '../src/db';
import type { LocateIp } from '../src/geo/ipLocation';
import type { AdKeys } from '../src/economy/ads';
import type { LinkChecker } from '../src/content/links';
import type { Paystack } from '../src/economy/paystack';
import type { Vatar } from '../src/vatar/client';

/** Never online in tests: a link with "dead" in it is gone, one with "blocked" turns checks away. */
export const testLinkChecker: LinkChecker = async (url) =>
  url.includes('dead')
    ? { status: 'broken', detail: 'the page answers 404 (not found)' }
    : url.includes('blocked')
      ? { status: 'unsure', detail: 'the site turned the check away (403)' }
      : { status: 'ok', detail: 'it opens' };

export const TEST_GOOGLE_CLIENT = 'test-client.apps.googleusercontent.com';
export const TEST_APPLE_AUDIENCE = 'ng.sheyyousabi.app';
export const TEST_ADMIN_GOOGLE_CLIENT = 'test-admin.apps.googleusercontent.com';

/** Keeps every SMS; `down` makes it fail like a provider outage. */
export class TestSms extends DevSms {
  down = false;
  override async send(to: string, text: string): Promise<string> {
    if (this.down) throw new Error('provider down');
    return super.send(to, text);
  }
  /** The newest code sent to a number. */
  codeFor(phone: string): string {
    const message = this.outbox.filter((m) => m.to === phone).at(-1);
    const code = message && /code is (\d{6})/.exec(message.text)?.[1];
    if (!code) throw new Error(`no code sent to ${phone}`);
    return code;
  }
}

/** Keeps every email; `down` makes it fail like Resend refusing (its daily limit, say). */
export class TestEmail extends DevEmail {
  down = false;
  override async send(email: Parameters<DevEmail['send']>[0]): Promise<string> {
    if (this.down) throw new Error('resend down');
    return super.send(email);
  }
  /** The newest code sent to an address. */
  codeFor(address: string): string {
    const email = this.outbox.filter((m) => m.to === address).at(-1);
    const code = email && /code is (\d{6})/.exec(email.text)?.[1];
    if (!code) throw new Error(`no code sent to ${address}`);
    return code;
  }
}

/** Google and Apple tokens signed by a local key, checked by the real verifier. */
async function testIdentityProviders(now: () => number) {
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: 'test', alg: 'RS256' }] });
  const signer =
    (issuer: string, audience: string) =>
    (
      claims: { sub: string; nonce?: string; email?: string; email_verified?: boolean; hd?: string },
      override: { audience?: string; expiresInS?: number } = {},
    ) => {
      const iat = Math.floor(now() / 1000);
      const { sub: _sub, ...extra } = claims;
      return new SignJWT(extra)
        .setProtectedHeader({ alg: 'RS256', kid: 'test' })
        .setIssuer(issuer)
        .setAudience(override.audience ?? audience)
        .setSubject(claims.sub)
        .setIssuedAt(iat)
        .setExpirationTime(iat + (override.expiresInS ?? 3600))
        .sign(privateKey);
    };
  return {
    google: idTokenVerifier({ issuers: GOOGLE_ISSUERS, audiences: [TEST_GOOGLE_CLIENT], keys, now }),
    apple: idTokenVerifier({ issuers: APPLE_ISSUERS, audiences: [TEST_APPLE_AUDIENCE], keys, now }),
    adminGoogle: idTokenVerifier({
      issuers: GOOGLE_ISSUERS,
      audiences: [TEST_ADMIN_GOOGLE_CLIENT],
      keys,
      now,
    }),
    signGoogle: signer(GOOGLE_ISSUERS[0]!, TEST_GOOGLE_CLIENT),
    signAdminGoogle: signer(GOOGLE_ISSUERS[0]!, TEST_ADMIN_GOOGLE_CLIENT),
    signApple: signer(APPLE_ISSUERS[0]!, TEST_APPLE_AUDIENCE),
  };
}

export class TestClock {
  constructor(public t = Date.UTC(2026, 10, 2, 7, 0, 0)) {}
  now = () => this.t;
  advance(ms: number) {
    this.t += ms;
  }
}

export async function createTestApp(
  env: Record<string, string> = {},
  overrides: {
    auth?: Partial<AuthProviders>;
    partyTimings?: Partial<PartyTimings>;
    adKeys?: AdKeys;
    locateIp?: LocateIp;
    linkChecker?: LinkChecker;
    paystack?: Paystack | null;
    vatar?: Vatar | null;
  } = {},
) {
  const clock = new TestClock();
  const config = loadConfig({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_URL: inject('databaseUrl'),
    REDIS_URL: inject('redisUrl'),
    CORS_ORIGINS: 'http://localhost:8081',
    GUEST_SIGNUPS_PER_IP_PER_HOUR: '10000',
    ...env,
  });
  const pool = createPool(config.databaseUrl);
  const redis = new Redis(config.redisUrl);
  const tokens = await createTokenService({}, clock.now);
  const sms = new TestSms();
  const email = new TestEmail();
  const identity = await testIdentityProviders(clock.now);
  const auth: AuthProviders = {
    sms,
    email,
    // Only the token 'human' passes the Turnstile stand-in.
    captcha: { verify: async (token) => token === 'human' },
    google: identity.google,
    apple: identity.apple,
    adminGoogle: identity.adminGoogle,
    ...overrides.auth,
  };
  const app = await buildApp({
    config,
    pool,
    redis,
    tokens,
    clock,
    auth,
    partyTimings: overrides.partyTimings,
    adKeys: overrides.adKeys,
    locateIp: overrides.locateIp,
    linkChecker: overrides.linkChecker ?? testLinkChecker,
    paystack: overrides.paystack ?? null,
    vatar: overrides.vatar ?? null,
  });
  await app.ready();
  return {
    app,
    clock,
    config,
    pool,
    redis,
    tokens,
    auth,
    sms,
    email,
    signGoogle: identity.signGoogle,
    signApple: identity.signApple,
    signAdminGoogle: identity.signAdminGoogle,
    close: async () => {
      await app.close();
      await Promise.all([pool.end(), redis.quit()]);
    },
  };
}

export const newDeviceId = () => randomBytes(24).toString('base64url');

/**
 * A random username the profanity filter can't read a word into: it reads look-alike digits as
 * letters (`p680794559` is "p6bot9ass9"), so only 2, 6 and 9, which look like no letter.
 */
export const testUsername = (prefix: string) =>
  prefix + Array.from({ length: 14 }, () => '269'[randomInt(3)]).join('');

export async function signInGuest(
  app: FastifyInstance,
  platform: Platform = 'android',
  deviceId = newDeviceId(),
) {
  const res = await app.inject({
    method: 'POST',
    url: '/v1/auth/guest',
    payload: { device_id: deviceId, platform },
  });
  if (res.statusCode >= 300) throw new Error(`guest sign-in failed: ${res.statusCode} ${res.body}`);
  return { ...(res.json() as AuthResponse), deviceId, response: res };
}

export const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

/**
 * Make two players friends straight in the database. Direct duel challenges need friends or
 * past opponents (step 1.2b); tests about something else use this rather than the friends API.
 */
export async function befriend(
  pool: { query: (sql: string, params: unknown[]) => Promise<unknown> },
  a: string,
  b: string,
) {
  await pool.query(
    `INSERT INTO friendships (user_a, user_b, status, requested_by, source, created_at, updated_at)
     VALUES (LEAST($1::text, $2::text), GREATEST($1::text, $2::text), 'accepted', $1, 'username', now(), now())
     ON CONFLICT (user_a, user_b) DO UPDATE SET status = 'accepted'`,
    [a, b],
  );
}
