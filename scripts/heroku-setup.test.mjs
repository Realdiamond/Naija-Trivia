/** node --test scripts/heroku-setup.test.mjs (run by `pnpm test`) */
import assert from 'node:assert/strict';
import { createPrivateKey, createPublicKey } from 'node:crypto';
import { afterEach, describe, it } from 'node:test';
import {
  addonsToCreate,
  adminPlan,
  dnsTable,
  domainHosts,
  gameDomainChanges,
  googleChanges,
  main,
  newSecrets,
  plan,
  sourceUrl,
} from './heroku-setup.mjs';

const SECRETS = {
  JWT_PRIVATE_KEY: 'new-private',
  JWT_PUBLIC_KEY: 'new-public',
  ANALYTICS_KEY: 'new-analytics',
  OTP_SECRET: 'new-otp',
  VAPID_PRIVATE_KEY: 'new-vapid',
};
const WEB_URL = 'https://sheyyousabi-staging-abc123.herokuapp.com/';

describe('plan', () => {
  it('gives a new app everything, with its address and no slash at the end', () => {
    const changes = plan({
      existing: { DATABASE_URL: 'postgres://…' },
      webUrl: WEB_URL,
      replaceKeys: false,
      secrets: SECRETS,
    });
    assert.deepEqual(Object.keys(changes).sort(), [
      'ANALYTICS_KEY',
      'CORS_ORIGINS',
      'DATABASE_POOL_MAX',
      'EVENTS_IN_API',
      'JWT_PRIVATE_KEY',
      'JWT_PUBLIC_KEY',
      'NODE_ENV',
      'OTP_SECRET',
      'PGSSLMODE',
      'PUBLIC_WEB_URL',
      'REDIS_TLS_VERIFY',
      'SHEYYOUSABI_APP',
      'VAPID_PRIVATE_KEY',
    ]);
    assert.equal(changes.PUBLIC_WEB_URL, 'https://sheyyousabi-staging-abc123.herokuapp.com');
    assert.equal(changes.CORS_ORIGINS, changes.PUBLIC_WEB_URL);
    assert.equal(changes.SHEYYOUSABI_APP, 'game');
  });

  it('changes nothing on an app that has it all, such as a custom domain', () => {
    const existing = {
      ...SECRETS,
      SHEYYOUSABI_APP: 'game',
      NODE_ENV: 'production',
      PGSSLMODE: 'no-verify',
      REDIS_TLS_VERIFY: 'false',
      EVENTS_IN_API: 'true',
      PUBLIC_WEB_URL: 'https://sheyyousabi.app',
      CORS_ORIGINS: 'https://sheyyousabi.app',
      DATABASE_POOL_MAX: '4',
    };
    assert.deepEqual(plan({ existing, webUrl: WEB_URL, replaceKeys: false, secrets: newSecrets() }), {});
  });

  it('makes a new key pair when either half is missing', () => {
    const changes = plan({
      existing: { JWT_PRIVATE_KEY: 'old', ANALYTICS_KEY: 'old', OTP_SECRET: 'old', VAPID_PRIVATE_KEY: 'old' },
      webUrl: WEB_URL,
      replaceKeys: false,
      secrets: SECRETS,
    });
    assert.equal(changes.JWT_PRIVATE_KEY, 'new-private');
    assert.equal(changes.JWT_PUBLIC_KEY, 'new-public');
    assert.equal(changes.ANALYTICS_KEY, undefined);
  });

  it('replaces every secret key only when asked', () => {
    const existing = Object.fromEntries(Object.keys(SECRETS).map((k) => [k, 'old']));
    const changes = plan({ existing, webUrl: WEB_URL, replaceKeys: true, secrets: SECRETS });
    for (const name of Object.keys(SECRETS)) assert.equal(changes[name], SECRETS[name]);
  });
});

describe('newSecrets', () => {
  it('makes a matching P-256 pair in PEM, and fresh keys every time', () => {
    const a = newSecrets();
    const b = newSecrets();
    const privateKey = createPrivateKey(a.JWT_PRIVATE_KEY);
    assert.equal(privateKey.asymmetricKeyDetails.namedCurve, 'prime256v1');
    assert.equal(
      createPublicKey(privateKey).export({ type: 'spki', format: 'pem' }).toString().trim(),
      a.JWT_PUBLIC_KEY,
    );
    assert.match(a.ANALYTICS_KEY, /^[0-9a-f]{64}$/);
    assert.notEqual(a.ANALYTICS_KEY, b.ANALYTICS_KEY);
    assert.notEqual(a.JWT_PRIVATE_KEY, b.JWT_PRIVATE_KEY);
  });
});

describe('addonsToCreate', () => {
  it('adds the database and Redis to a bare app', () => {
    assert.deepEqual(
      addonsToCreate([]).map((a) => a.plan),
      ['heroku-postgresql:essential-0', 'heroku-redis:mini'],
    );
  });

  it('leaves an add-on the app already has, at any plan', () => {
    const existing = [
      { addon_service: { name: 'heroku-postgresql' }, plan: { name: 'heroku-postgresql:essential-1' } },
    ];
    assert.deepEqual(
      addonsToCreate(existing).map((a) => a.plan),
      ['heroku-redis:mini'],
    );
  });
});

describe('sourceUrl', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it('uses the public archive link without a GitHub token', async () => {
    assert.equal(
      await sourceUrl({ GITHUB_SHA: 'abc1234', GITHUB_REPOSITORY: 'o/r' }),
      'https://github.com/o/r/archive/abc1234.tar.gz',
    );
  });

  it("asks GitHub for a signed link with the job's token, so a private repository builds too", async () => {
    let asked;
    globalThis.fetch = async (url, init) => {
      asked = { url: String(url), init };
      return new Response(null, {
        status: 302,
        headers: { location: 'https://codeload.github.com/o/r/x?token=t' },
      });
    };
    const url = await sourceUrl({ GITHUB_SHA: 'abc1234', GITHUB_REPOSITORY: 'o/r', GITHUB_TOKEN: 'gh' });
    assert.equal(url, 'https://codeload.github.com/o/r/x?token=t');
    assert.equal(asked.url, 'https://api.github.com/repos/o/r/tarball/abc1234');
    assert.equal(asked.init.headers.authorization, 'Bearer gh');
    assert.equal(asked.init.redirect, 'manual');
  });

  it('stops when GitHub gives no link', async () => {
    globalThis.fetch = async () => new Response('{}', { status: 404 });
    await assert.rejects(
      sourceUrl({ GITHUB_SHA: 'abc1234', GITHUB_REPOSITORY: 'o/r', GITHUB_TOKEN: 'gh' }),
      /no download link for abc1234 \(HTTP 404\)/,
    );
  });
});

describe('main', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  /** A fake Heroku: the longest route that matches "METHOD url-part" answers; calls are recorded. */
  function fake(routes) {
    const calls = [];
    globalThis.fetch = async (url, init = {}) => {
      const method = init.method ?? 'GET';
      calls.push({ method, url: String(url), body: init.body ? JSON.parse(init.body) : undefined });
      const key = Object.keys(routes)
        .filter((k) => {
          const [m, part] = k.split(' ');
          return m === method && String(url).includes(part);
        })
        .sort((a, b) => b.length - a.length)[0];
      const reply = key ? routes[key] : undefined;
      const value = typeof reply === 'function' ? reply() : reply;
      if (value === undefined) return new Response(JSON.stringify({ message: 'not found' }), { status: 404 });
      return new Response(JSON.stringify(value), { status: 200 });
    };
    return calls;
  }

  const app = {
    id: 'app-1',
    name: 'sheyyousabi-staging',
    web_url: 'https://sheyyousabi-staging-abc.herokuapp.com/',
  };
  const env = {
    HEROKU_API_KEY: 'k',
    HEROKU_APP: 'sheyyousabi-staging',
    DEPLOY: 'true',
    GITHUB_SHA: 'abc1234def',
    GITHUB_REPOSITORY: 'o/r',
  };
  const base = {
    'GET api.heroku.com/apps/sheyyousabi-staging': app,
    'GET api.heroku.com/account': { id: 'me' },
    'GET api.heroku.com/dyno-sizes': [{ id: 'size-eco', name: 'Eco' }],
  };

  it('stops before adding or building anything when the Eco plan is off', async () => {
    const calls = fake(base);
    await assert.rejects(main(env), /Eco plan is not on/);
    assert.equal(calls.filter((c) => c.method !== 'GET').length, 0);
  });

  it('adds the add-ons, sets the settings, builds this commit and starts web and worker on Eco', async () => {
    let added = 0;
    const calls = fake({
      ...base,
      'GET api.heroku.com/accounts/me/actions/get-quota': { account_quota: 3600000, quota_used: 0 },
      'GET api.heroku.com/apps/app-1/addons': [],
      'POST api.heroku.com/apps/app-1/addons': () => ({ id: `addon-${++added}` }),
      'GET api.heroku.com/apps/app-1/config-vars': { DATABASE_URL: 'postgres://x', REDIS_URL: 'rediss://y' },
      'PATCH api.heroku.com/apps/app-1/config-vars': {},
      'POST api.heroku.com/apps/app-1/builds': { id: 'b1', status: 'succeeded', release: { id: 'r1' } },
      'GET api.heroku.com/apps/app-1/releases/r1': { id: 'r1', status: 'succeeded', version: 3 },
      'PATCH api.heroku.com/apps/app-1/formation': [],
      'GET sheyyousabi-staging-abc.herokuapp.com/health': { ok: true },
    });
    await main(env);
    const posts = calls.filter((c) => c.method !== 'GET');
    assert.deepEqual(
      posts.filter((c) => c.url.endsWith('/addons')).map((c) => c.body.plan),
      ['heroku-postgresql:essential-0', 'heroku-redis:mini'],
    );
    const settings = posts.find((c) => c.url.endsWith('/config-vars')).body;
    assert.equal(settings.PUBLIC_WEB_URL, 'https://sheyyousabi-staging-abc.herokuapp.com');
    assert.ok(settings.JWT_PRIVATE_KEY.startsWith('-----BEGIN PRIVATE KEY-----'));
    const build = posts.find((c) => c.url.endsWith('/builds')).body;
    assert.equal(build.source_blob.url, 'https://github.com/o/r/archive/abc1234def.tar.gz');
    const formation = posts.find((c) => c.url.endsWith('/formation')).body.updates;
    assert.deepEqual(formation, [
      { type: 'web', quantity: 1, dyno_size: { id: 'size-eco' } },
      { type: 'worker', quantity: 1, dyno_size: { id: 'size-eco' } },
    ]);
    // Settings come before the build, so the build sees SHEYYOUSABI_APP.
    assert.ok(
      posts.indexOf(posts.find((c) => c.url.endsWith('/config-vars'))) <
        posts.indexOf(posts.find((c) => c.url.endsWith('/builds'))),
    );
  });

  it('stops the dynos at once when Heroku refuses Eco after the release', async () => {
    const patches = [];
    const calls = fake({
      ...base,
      'GET api.heroku.com/accounts/me/actions/get-quota': { account_quota: 3600000, quota_used: 0 },
      'GET api.heroku.com/apps/app-1/addons': [
        { addon_service: { name: 'heroku-postgresql' } },
        { addon_service: { name: 'heroku-redis' } },
      ],
      'GET api.heroku.com/apps/app-1/config-vars': { DATABASE_URL: 'postgres://x', REDIS_URL: 'rediss://y' },
      'PATCH api.heroku.com/apps/app-1/config-vars': {},
      'POST api.heroku.com/apps/app-1/builds': { id: 'b1', status: 'succeeded', release: { id: 'r1' } },
      'GET api.heroku.com/apps/app-1/releases/r1': { id: 'r1', status: 'succeeded', version: 6 },
      // The first PATCH (to Eco) is refused, the second (stop) goes through.
      'PATCH api.heroku.com/apps/app-1/formation': () => (patches.push(1) === 1 ? undefined : []),
    });
    await assert.rejects(main(env), /Couldn't start sheyyousabi-staging on Eco.*Its dynos are stopped/);
    const formation = calls.filter((c) => c.url.endsWith('/formation')).map((c) => c.body.updates);
    assert.deepEqual(formation[1], [
      { type: 'web', quantity: 0 },
      { type: 'worker', quantity: 0 },
    ]);
  });

  it('stops when the build fails, before starting any dyno', async () => {
    const calls = fake({
      ...base,
      'GET api.heroku.com/accounts/me/actions/get-quota': { account_quota: 3600000, quota_used: 0 },
      'GET api.heroku.com/apps/app-1/addons': [
        { addon_service: { name: 'heroku-postgresql' } },
        { addon_service: { name: 'heroku-redis' } },
      ],
      'GET api.heroku.com/apps/app-1/config-vars': { DATABASE_URL: 'postgres://x', REDIS_URL: 'rediss://y' },
      'PATCH api.heroku.com/apps/app-1/config-vars': {},
      'POST api.heroku.com/apps/app-1/builds': { id: 'b1', status: 'failed', release: null },
    });
    await assert.rejects(main(env), /build failed/);
    assert.equal(calls.filter((c) => c.url.endsWith('/formation')).length, 0);
    assert.equal(calls.filter((c) => c.method === 'POST' && c.url.endsWith('/addons')).length, 0);
  });
});

const CID = '50441350715-1r6hh7bhscjkc9f6b30vt6916l852a85.apps.googleusercontent.com';

describe('adminPlan', () => {
  it('points a new console at the game and its Google client', () => {
    assert.deepEqual(adminPlan({ existing: {}, gameUrl: 'https://game.herokuapp.com/', clientId: CID }), {
      SHEYYOUSABI_APP: 'admin',
      NODE_ENV: 'production',
      NEXT_TELEMETRY_DISABLED: '1',
      API_URL: 'https://game.herokuapp.com',
      ADMIN_GOOGLE_CLIENT_ID: CID,
    });
  });

  it('changes nothing once set', () => {
    const existing = {
      SHEYYOUSABI_APP: 'admin',
      NODE_ENV: 'production',
      NEXT_TELEMETRY_DISABLED: '1',
      API_URL: 'https://game.herokuapp.com',
      ADMIN_GOOGLE_CLIENT_ID: CID,
    };
    assert.deepEqual(adminPlan({ existing, gameUrl: 'https://game.herokuapp.com/', clientId: CID }), {});
  });
});

describe('googleChanges', () => {
  it('adds the client to the staff list and the console address, keeping other clients', () => {
    const changes = googleChanges({
      existing: { ADMIN_GOOGLE_CLIENT_IDS: 'other.apps.googleusercontent.com' },
      clientId: CID,
      players: false,
      adminUrl: 'https://admin.herokuapp.com/',
    });
    assert.deepEqual(changes, {
      ADMIN_GOOGLE_CLIENT_IDS: `other.apps.googleusercontent.com,${CID}`,
      ADMIN_WEB_URL: 'https://admin.herokuapp.com',
    });
  });

  it('turns on player sign-in only when asked, and only once', () => {
    const on = googleChanges({ existing: {}, clientId: CID, players: true });
    assert.equal(on.GOOGLE_CLIENT_IDS, CID);
    assert.equal(on.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID, CID);
    assert.deepEqual(
      googleChanges({ existing: { ...on, ADMIN_GOOGLE_CLIENT_IDS: CID }, clientId: CID, players: true }),
      {},
    );
  });
});

describe('main, admin console', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it('creates the console, points it at the game, sets staff sign-in on both and starts web only', async () => {
    const calls = [];
    let created = false;
    const admin = {
      id: 'adm-1',
      name: 'sheyyousabi-admin-staging',
      web_url: 'https://sheyyousabi-admin-staging-x.herokuapp.com/',
    };
    const routes = {
      'GET api.heroku.com/apps/sheyyousabi-staging': {
        id: 'game-1',
        name: 'sheyyousabi-staging',
        web_url: 'https://game-y.herokuapp.com/',
        region: { name: 'eu' },
      },
      'GET api.heroku.com/apps/sheyyousabi-admin-staging': () => (created ? admin : undefined),
      'POST api.heroku.com/apps': () => {
        created = true;
        return admin;
      },
      'GET api.heroku.com/account': { id: 'me' },
      'GET api.heroku.com/accounts/me/actions/get-quota': { account_quota: 3600000 },
      'GET api.heroku.com/apps/adm-1/config-vars': {},
      'PATCH api.heroku.com/apps/adm-1/config-vars': {},
      'GET api.heroku.com/apps/game-1/config-vars': { DATABASE_URL: 'x' },
      'PATCH api.heroku.com/apps/game-1/config-vars': {},
      'POST api.heroku.com/apps/adm-1/builds': { id: 'b', status: 'succeeded', release: { id: 'r' } },
      'GET api.heroku.com/apps/adm-1/releases/r': { id: 'r', status: 'succeeded', version: 1 },
      'GET api.heroku.com/dyno-sizes': [{ id: 'size-eco', name: 'Eco' }],
      'PATCH api.heroku.com/apps/adm-1/formation': [],
      'GET sheyyousabi-admin-staging-x.herokuapp.com/login': {},
    };
    globalThis.fetch = async (url, init = {}) => {
      const method = init.method ?? 'GET';
      calls.push({ method, url: String(url), body: init.body ? JSON.parse(init.body) : undefined });
      const key = Object.keys(routes)
        .filter((k) => k.split(' ')[0] === method && String(url).includes(k.split(' ')[1]))
        .sort((a, b) => b.length - a.length)[0];
      const reply = key ? routes[key] : undefined;
      const value = typeof reply === 'function' ? reply() : reply;
      if (value === undefined) return new Response('{}', { status: 404 });
      return new Response(JSON.stringify(value), { status: 200 });
    };
    await main({
      HEROKU_API_KEY: 'k',
      KIND: 'admin',
      HEROKU_APP: 'sheyyousabi-admin-staging',
      GAME_APP: 'sheyyousabi-staging',
      DEPLOY: 'true',
      GOOGLE_CLIENT_ID: CID,
      GITHUB_SHA: 'abc1234',
    });
    const patch = (id) =>
      calls.find((c) => c.method === 'PATCH' && c.url.endsWith(`/apps/${id}/config-vars`)).body;
    assert.equal(calls.find((c) => c.method === 'POST' && c.url.endsWith('/apps')).body.region, 'eu');
    assert.equal(patch('adm-1').API_URL, 'https://game-y.herokuapp.com');
    assert.equal(patch('adm-1').ADMIN_GOOGLE_CLIENT_ID, CID);
    assert.deepEqual(patch('game-1'), {
      ADMIN_GOOGLE_CLIENT_IDS: CID,
      ADMIN_WEB_URL: 'https://sheyyousabi-admin-staging-x.herokuapp.com',
    });
    assert.deepEqual(calls.find((c) => c.url.endsWith('/apps/adm-1/formation')).body.updates, [
      { type: 'web', quantity: 1, dyno_size: { id: 'size-eco' } },
      { type: 'worker', quantity: 0 },
    ]);
  });

  it('refuses something that is not a Google client ID', async () => {
    await assert.rejects(
      main({ HEROKU_API_KEY: 'k', GOOGLE_CLIENT_ID: 'my-secret-123' }),
      /not a Google client ID/,
    );
  });
});

describe('the domain', () => {
  it('gives the game the domain and www., and the console admin.', () => {
    assert.deepEqual(domainHosts('game', 'SheyYouSabi.app'), ['sheyyousabi.app', 'www.sheyyousabi.app']);
    assert.deepEqual(domainHosts('admin', 'https://sheyyousabi.app/'), ['admin.sheyyousabi.app']);
    assert.throws(() => domainHosts('game', 'not a domain'), /is not a domain name/);
  });

  it('moves the game to the domain and lets its pages call the game, keeping the old address', () => {
    const existing = { PUBLIC_WEB_URL: 'https://x.herokuapp.com', CORS_ORIGINS: 'https://x.herokuapp.com' };
    assert.deepEqual(gameDomainChanges({ existing, domain: 'sheyyousabi.app' }), {
      PUBLIC_WEB_URL: 'https://sheyyousabi.app',
      CORS_ORIGINS: 'https://x.herokuapp.com,https://sheyyousabi.app,https://www.sheyyousabi.app',
    });
    // Run again: nothing more to change.
    assert.deepEqual(
      gameDomainChanges({
        existing: {
          PUBLIC_WEB_URL: 'https://sheyyousabi.app',
          CORS_ORIGINS: 'https://x.herokuapp.com,https://sheyyousabi.app,https://www.sheyyousabi.app',
        },
        domain: 'sheyyousabi.app',
      }),
      {},
    );
  });

  it('lists the records to add: an ANAME for the bare domain, a CNAME for the others', () => {
    const table = dnsTable([
      { hostname: 'sheyyousabi.app', cname: 'a.herokudns.com', ready: false },
      { hostname: 'www.sheyyousabi.app', cname: 'b.herokudns.com', ready: true },
      { hostname: 'admin.sheyyousabi.app', cname: 'c.herokudns.com', dns: true, ready: false },
    ]);
    assert.match(table, /\| ANAME \(or ALIAS\) \| @ \(leave empty\) \| `a\.herokudns\.com` \| not yet \|/);
    assert.match(table, /\| CNAME \| www \| `b\.herokudns\.com` \| working ✅ \|/);
    assert.match(table, /\| CNAME \| admin \| `c\.herokudns\.com` \| DNS working ✅, HTTPS on its way \|/);
  });
});
