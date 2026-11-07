/**
 * Flags, kill switches, the status banner (doc 18 §11, build plan step 2.7c), the game and
 * economy values staff tuned (step 2.7g; some set apart for a platform, step 2.7t) and the Home
 * banners and events running (step 2.7h),
 * worked out on the server. Each API process keeps them for 10 seconds and apps look again every 45, so a
 * kill switch reaches every player within a minute (doc 18 AD-7); a change made through this
 * process applies here at once.
 */
import type { FastifyRequest } from 'fastify';
import {
  DEFAULT_CONFIG,
  eventLive,
  flagOn,
  KILL_SWITCHES,
  MAX_HOME_BANNERS,
  TUNABLE,
  tunable,
  variantFor,
  XP_BOOST_MULTIPLIER,
  type Experiment,
  type Flag,
  type FlagAudience,
  type FlagPlatform,
  type GameConfig,
  type XpBoost,
} from '@sheyyousabi/game-rules';
import {
  ErrorCode,
  StatusBanner,
  type ClientConfig,
  type HomeBanner,
  AppVersionsByStore,
} from '@sheyyousabi/shared-types';
import type { Pool } from '../db';
import { ApiError } from '../errors';

const CACHE_MS = 10_000;
export const CONFIG_REFRESH_S = 45;
export const BANNER_KEY = 'status_banner';
/** The store versions the apps compare themselves with (console: LiveOps → App versions). */
export const APP_VERSIONS_KEY = 'app_versions';
export const NO_VERSIONS: AppVersionsByStore = {
  android: { latest: null, min: null },
  ios: { latest: null, min: null },
};

interface EventRow {
  id: string;
  kind: HomeBanner['kind'];
  title_en: string;
  title_pcm: string | null;
  body_en: string | null;
  body_pcm: string | null;
  action: HomeBanner['action'];
  category_id: string | null;
  platforms: FlagPlatform[] | null;
  starts_at: Date;
  ends_at: Date;
}

interface Snapshot {
  at: number;
  flags: Map<string, Flag>;
  banner: StatusBanner | null;
  appVersions: AppVersionsByStore;
  /** The defaults with staff's changes on top (step 2.7g). */
  values: GameConfig;
  /** The same with each platform's own values on top (step 2.7t). */
  byPlatform: Record<FlagPlatform, GameConfig>;
  /** Running, or starting before the next look at the database (step 2.7h). */
  events: EventRow[];
  /** Running experiments (step 2.7s). */
  experiments: Experiment[];
}

const live = (e: EventRow, now: number) =>
  eventLive({ starts_at: e.starts_at.getTime(), ends_at: e.ends_at.getTime(), ended_at: null }, now);

/** A stored value counts only if it is one staff may change, and within its bounds. */
export function tunedValue(key: string, value: unknown): number | null {
  const t = tunable(key);
  return t && typeof value === 'number' && Number.isInteger(value) && value >= t.min && value <= t.max
    ? value
    : null;
}

const PLATFORMS: readonly FlagPlatform[] = ['android', 'ios', 'web'];

/**
 * A value set apart for one platform (step 2.7t) is kept beside the value, as `key@platform`.
 * Only the values the apps show and use can be: the server charges and pays those by the
 * player's platform too, so what a player sees is what they pay.
 */
export const platformKey = (key: string, platform: FlagPlatform) => `${key}@${platform}`;

export function platformValue(row: string): { key: string; platform: FlagPlatform } | null {
  const [key, platform, extra] = row.split('@');
  if (extra !== undefined || !key || !PLATFORMS.includes(platform as FlagPlatform)) return null;
  return tunable(key)?.client ? { key, platform: platform as FlagPlatform } : null;
}

/** Who is asking: the signed-in player, or what the app says about itself. */
export function audienceOf(request: FastifyRequest): FlagAudience {
  const header = (name: string) => {
    const value = request.headers[name];
    return typeof value === 'string' && value.length <= 32 ? value : null;
  };
  const claimed = header('x-platform') as FlagPlatform | null;
  return {
    userId: request.auth?.userId ?? null,
    platform: request.auth?.platform ?? (claimed && PLATFORMS.includes(claimed) ? claimed : null),
    appVersion: header('x-app-version'),
  };
}

export class LiveOpsStore {
  private snapshot: Snapshot | null = null;

  constructor(
    private readonly pool: Pool,
    private readonly now: () => number,
  ) {}

  private async current(): Promise<Snapshot> {
    const now = this.now();
    if (this.snapshot && now - this.snapshot.at < CACHE_MS) return this.snapshot;
    const [flags, config, events, experiments] = await Promise.all([
      this.pool.query<{ key: string; enabled: boolean; rules: Flag['rules'] }>(
        'SELECT key, enabled, rules FROM feature_flags',
      ),
      this.pool.query<{ key: string; value: unknown }>('SELECT key, value FROM app_config'),
      this.pool.query<EventRow>(
        `SELECT id, kind, title_en, title_pcm, body_en, body_pcm, action, category_id, platforms, starts_at, ends_at
           FROM live_events
          WHERE ended_at IS NULL AND ends_at > $1 AND starts_at <= $2
          ORDER BY starts_at DESC, id DESC LIMIT 50`,
        [new Date(now), new Date(now + CACHE_MS)],
      ),
      this.pool.query<Experiment>(
        "SELECT key, status, variants, audience FROM experiments WHERE status = 'running'",
      ),
    ]);
    const values: Record<string, number> = { ...DEFAULT_CONFIG };
    const own: Record<FlagPlatform, Record<string, number>> = { android: {}, ios: {}, web: {} };
    let banner: unknown = null;
    let versions: unknown = null;
    for (const row of config.rows) {
      if (row.key === BANNER_KEY) banner = row.value;
      if (row.key === APP_VERSIONS_KEY) versions = row.value;
      const tuned = tunedValue(row.key, row.value);
      if (tuned !== null) values[row.key] = tuned;
      const apart = platformValue(row.key);
      const value = apart ? tunedValue(apart.key, row.value) : null;
      if (apart && value !== null) own[apart.platform][apart.key] = value;
    }
    const shown = StatusBanner.safeParse(banner);
    const appVersions = AppVersionsByStore.safeParse(versions);
    this.snapshot = {
      at: now,
      flags: new Map(flags.rows.map((f) => [f.key, f])),
      banner: shown.success ? shown.data : null,
      appVersions: appVersions.success ? appVersions.data : NO_VERSIONS,
      values: values as GameConfig,
      byPlatform: {
        android: { ...values, ...own.android } as GameConfig,
        ios: { ...values, ...own.ios } as GameConfig,
        web: { ...values, ...own.web } as GameConfig,
      },
      events: events.rows,
      experiments: experiments.rows,
    };
    return this.snapshot;
  }

  /** After a change made here: the next look reads the database. */
  forget(): void {
    this.snapshot = null;
  }

  /** A flag nobody has made is off; a kill switch is on until someone switches it off. */
  async isOn(key: string, who: FlagAudience): Promise<boolean> {
    const flag = (await this.current()).flags.get(key);
    if (!flag) return (KILL_SWITCHES as readonly string[]).includes(key);
    return flagOn(flag, who);
  }

  /** A 503 `FEATURE_OFF` with words for the player when `key` is off for them. */
  async require(key: string, who: FlagAudience, detail: string): Promise<void> {
    if (!(await this.isOn(key, who))) {
      throw new ApiError(503, ErrorCode.featureOff, 'Switched off for now', detail);
    }
  }

  async forClient(who: FlagAudience): Promise<ClientConfig> {
    const snap = await this.current();
    const keys = new Set<string>([...KILL_SWITCHES, ...snap.flags.keys()]);
    const flags: Record<string, boolean> = {};
    for (const key of [...keys].sort()) flags[key] = await this.isOn(key, who);
    const mine = who.platform ? snap.byPlatform[who.platform] : snap.values;
    const values: Record<string, number> = {};
    for (const t of TUNABLE) if (t.client) values[t.key] = mine[t.key];
    const experiments: Record<string, string> = {};
    for (const e of snap.experiments) {
      const variant = variantFor(e, who);
      if (variant) experiments[e.key] = variant;
    }
    return {
      flags,
      banner: snap.banner,
      home: this.home(snap, who),
      values,
      experiments,
      app_version:
        who.platform === 'android' || who.platform === 'ios' ? snap.appVersions[who.platform] : null,
      refresh_s: CONFIG_REFRESH_S,
    };
  }

  /** The store versions as staff set them, for the console. */
  async appVersions(): Promise<AppVersionsByStore> {
    return (await this.current()).appVersions;
  }

  /** A player's variant in a running experiment, for the server's own code; null when not in it. */
  async variant(key: string, who: FlagAudience): Promise<string | null> {
    const experiment = (await this.current()).experiments.find((e) => e.key === key);
    return experiment ? variantFor(experiment, who) : null;
  }

  /** The Home banners running now for this platform, newest first. */
  private home(snap: Snapshot, who: FlagAudience): HomeBanner[] {
    const now = this.now();
    return snap.events
      .filter(
        (e) => live(e, now) && (!e.platforms || (who.platform != null && e.platforms.includes(who.platform))),
      )
      .slice(0, MAX_HOME_BANNERS)
      .map((e) => ({
        id: Number(e.id),
        kind: e.kind,
        title_en: e.title_en,
        title_pcm: e.title_pcm,
        body_en: e.body_en,
        body_pcm: e.body_pcm,
        action: e.action,
        category_id: e.category_id,
        ends_at: e.ends_at.toISOString(),
      }));
  }

  /** Weekend Wahala's double XP running at `now`, for duels finishing then (step 2.7h). */
  async xpBoosts(now: number): Promise<XpBoost[]> {
    return (await this.current()).events
      .filter((e) => e.kind === 'double_xp' && live(e, now))
      .map((e) => ({ category: e.category_id, multiplier: XP_BOOST_MULTIPLIER }));
  }

  /** The game and economy values in force (step 2.7g), for a player on `platform` if given (step 2.7t). */
  async values(platform?: FlagPlatform | null): Promise<GameConfig> {
    const snap = await this.current();
    return platform ? snap.byPlatform[platform] : snap.values;
  }
}

/** The values in force, or the defaults for callers without the store (some jobs and tests). */
export async function configOf(
  deps: { liveops?: LiveOpsStore },
  platform?: FlagPlatform | null,
): Promise<GameConfig> {
  return deps.liveops ? deps.liveops.values(platform) : DEFAULT_CONFIG;
}
