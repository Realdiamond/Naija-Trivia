import zlib from 'node:zlib';
import compress from '@fastify/compress';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import websocket from '@fastify/websocket';
import Fastify, { type FastifyBaseLogger, type FastifyInstance } from 'fastify';
import { PARTY_TIMINGS, type PartyTimings } from '@sheyyousabi/game-rules';
import type { Redis } from 'ioredis';
import { adminConsoleRoutes } from './admin/consoleRoutes';
import { adminRoutes } from './admin/routes';
import { createAuthProviders, type AuthProviders } from './auth/providers';
import { authRoutes } from './auth/routes';
import { registerAuth } from './auth/context';
import type { TokenService } from './auth/tokens';
import type { Clock } from './clock';
import type { Config } from './config';
import { guardianRoutes } from './compliance/guardian';
import { complianceRoutes } from './compliance/routes';
import { contentRoutes } from './content/routes';
import { dailyRoutes } from './daily/routes';
import { duelRoutes } from './duels/routes';
import { GoogleAdKeys, type AdKeys } from './economy/ads';
import { economyRoutes } from './economy/routes';
import { practiceRoutes } from './practice/routes';
import { onePhoneRoutes } from './onephone/routes';
import { supportRoutes } from './support/routes';
import { reminderEmailRoutes } from './reminders/routes';
import { robotRoutes } from './robot/routes';
import { coinPack, watDate } from '@sheyyousabi/game-rules';
import { raiseStaffAlert } from './admin/alerts';
import { makeLinkChecker, type LinkChecker } from './content/links';
import { fakePaystack, httpPaystack, type Paystack } from './economy/paystack';
import { fakeVatar, httpVatar, type Vatar } from './vatar/client';
import type { Pool } from './db';
import { registerErrorHandlers } from './errors';
import { ingestRoutes } from '@sheyyousabi/ingest';
import { loadIpLocator, type LocateIp } from './geo/ipLocation';
import { ServerEvents } from './events';
import { LiveOpsStore } from './liveops/store';
import { liveOpsRoutes } from './liveops/routes';
import { newId } from './ids';
import { PartyRooms } from './party/registry';
import { partyRoutes } from './party/routes';
import { profileRoutes } from './profile/routes';
import { pushRoutes } from './push/routes';
import { roundRoutes } from './rounds/routes';
import { rttRoutes } from './rtt';
import { playerReportRoutes } from './moderation/reports';
import { socialRoutes } from './social/routes';
import { ShareService } from './share/service';
import { shareRoutes } from './share/routes';
import { serveWebApp, serveWebGuest, webAppPage } from './web';

export interface AppDeps {
  config: Config;
  pool: Pool;
  redis: Redis;
  tokens: TokenService;
  clock: Clock;
  events: ServerEvents;
  log: FastifyBaseLogger;
  auth: AuthProviders;
  /** Flags, kill switches and the status banner (step 2.7c). */
  liveops: LiveOpsStore;
  /** Where an IP address is, roughly (DB-IP Lite, on this server). */
  locateIp: LocateIp;
  /** Whether a source link opens (content/links.ts); tests give their own. */
  linkChecker: LinkChecker;
  /** Website payments (economy/paystack.ts); null without a key. */
  paystack: Paystack | null;
  /** The game inside Lagos Life (vatar/client.ts); null without VATAR_SECRET. */
  vatar: Vatar | null;
}

export interface BuildOptions {
  config: Config;
  pool: Pool;
  redis: Redis;
  tokens: TokenService;
  clock: Clock;
  /** Stand-ins for SMS, Turnstile and Google/Apple sign-in (tests); real ones come from config. */
  auth?: Partial<AuthProviders>;
  /** Faster party rooms for tests. */
  partyTimings?: Partial<PartyTimings>;
  /** AdMob's verifier keys; tests sign callbacks with their own. */
  adKeys?: AdKeys;
  /** IP locations; tests give their own, otherwise from config.geoipDir's files. */
  locateIp?: LocateIp;
  /** Opens source links; tests give their own so they never go online. */
  linkChecker?: LinkChecker;
  /** Paystack; tests give a stand-in, otherwise from config.paystackSecretKey. */
  paystack?: Paystack | null;
  /** Vatar (Lagos Life); tests give a stand-in, otherwise from config.vatar. */
  vatar?: Vatar | null;
}

export async function buildApp(options: BuildOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger: { level: options.config.logLevel },
    genReqId: () => newId('req'),
    // Only the proxies in front of us (Heroku's router): request.ip is then the real client, not
    // an address the client put in X-Forwarded-For itself (rate limits and locations use it).
    trustProxy: (_address, hop) => hop < options.config.trustedProxies,
    bodyLimit: 64 * 1024,
  });

  const deps: AppDeps = {
    ...options,
    events: new ServerEvents(options.redis, options.config.analyticsKey, options.clock, app.log),
    log: app.log,
    auth: {
      ...createAuthProviders(options.config, app.log, options.clock.now, (problem) => {
        const now = options.clock.now();
        // Once a day at most: every player who tries meets the same problem.
        void raiseStaffAlert(options.pool, {
          kind: 'problem',
          title: 'Sign-in codes are failing: a setting is wrong',
          body: problem,
          dedupeKey: `auth-setup-${watDate(now)}`,
          now,
        }).catch((err: unknown) => app.log.error({ err }, 'could not raise the sign-in setup alert'));
      }),
      ...options.auth,
    },
    liveops: new LiveOpsStore(options.pool, options.clock.now),
    locateIp: options.locateIp ?? loadIpLocator(options.config.geoipDir, app.log),
    linkChecker: options.linkChecker ?? makeLinkChecker(),
    paystack:
      options.paystack !== undefined
        ? options.paystack
        : options.config.paystackSecretKey
          ? options.config.paystackSecretKey.startsWith('sk_fake_')
            ? fakePaystack(options.config.paystackSecretKey)
            : httpPaystack(options.config.paystackSecretKey)
          : null,
    vatar:
      options.vatar !== undefined
        ? options.vatar
        : options.config.vatar
          ? options.config.vatar.secret.startsWith('vtr_fake_')
            ? fakeVatar((sku) => coinPack(sku)?.price_ngn ?? null)
            : httpVatar(options.config.vatar)
          : null,
  };

  const { webAppDir, webGuestDir } = options.config;
  if (webAppDir || webGuestDir) {
    const pages = new ShareService(deps);
    registerErrorHandlers(
      app,
      webAppPage(webAppDir, (pathname) => pages.pageMeta(pathname), app.log, webGuestDir),
    );
  } else {
    registerErrorHandlers(app);
  }
  // Replies of 1 KB or more go out compressed (Data Saver, step 2.8b): JSON shrinks several
  // times over. Brotli at a low level is quick on the dyno; the web app's own files are
  // compressed once at build time (scripts/precompress.mjs). The event intake reads gzipped
  // batches itself, so request bodies are left alone.
  await app.register(compress, {
    encodings: ['br', 'gzip'],
    brotliOptions: { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } },
    globalDecompression: false,
  });
  await app.register(cors, {
    origin: options.config.corsOrigins,
    credentials: true,
    // The plugin only allows GET, HEAD and POST by default; profile edits and unfriending need these.
    methods: ['GET', 'HEAD', 'POST', 'PATCH', 'DELETE'],
    allowedHeaders: [
      'authorization',
      'content-type',
      'x-requested-with',
      'x-session-id',
      'x-app-version',
      'x-platform',
      'idempotency-key',
    ],
    exposedHeaders: ['retry-after'],
  });
  await app.register(cookie);
  await app.register(rateLimit, { global: false, redis: options.redis, nameSpace: 'rl:' });
  // Party rooms' WebSockets (step 2.2a): messages are small JSON.
  await app.register(websocket, { options: { maxPayload: 4096 } });
  registerAuth(app, options.tokens);

  // Public signing keys, so other services (ingest) can verify access tokens.
  app.get('/.well-known/jwks.json', async (_request, reply) => {
    void reply.header('cache-control', 'public, max-age=300');
    return options.tokens.jwks;
  });

  app.get('/health', async () => {
    await Promise.all([options.pool.query('SELECT 1'), options.redis.ping()]);
    return { ok: true };
  });

  authRoutes(app, deps);
  contentRoutes(app, deps);
  profileRoutes(app, deps);
  complianceRoutes(app, deps);
  guardianRoutes(app, deps);
  pushRoutes(app, deps);
  socialRoutes(app, deps);
  playerReportRoutes(app, deps);
  rttRoutes(app, deps);
  roundRoutes(app, deps);
  duelRoutes(app, deps);
  dailyRoutes(app, deps);
  economyRoutes(app, deps, options.adKeys ?? new GoogleAdKeys());
  practiceRoutes(app, deps);
  onePhoneRoutes(app, deps);
  supportRoutes(app, deps);
  reminderEmailRoutes(app, deps);
  robotRoutes(app, deps);
  shareRoutes(app, deps);
  liveOpsRoutes(app, deps);
  adminRoutes(app, deps);

  // Party rooms run in this process (doc 07 §5 at launch): one web dyno holds them all.
  const rooms = new PartyRooms(deps, { ...PARTY_TIMINGS, ...options.partyTimings });
  partyRoutes(app, deps, rooms);
  adminConsoleRoutes(app, deps, rooms);
  app.addHook('onClose', async () => rooms.closeAll());

  // One process for everything at launch (Heroku, doc 07 §5): the event intake and the web app.
  if (options.config.eventsInApi) {
    await app.register(ingestRoutes, {
      redis: options.redis,
      analyticsKey: options.config.analyticsKey,
      now: options.clock.now,
      verifyAccess: async (token) => ({ userId: (await options.tokens.verifyAccess(token)).userId }),
      // The state an event came from, when its address says (doc 10 §3.1).
      geoState: (ip) => deps.locateIp(ip).state ?? '',
    });
  }
  if (webAppDir) await serveWebApp(app, webAppDir);
  if (webGuestDir) await serveWebGuest(app, webGuestDir);
  return app;
}
