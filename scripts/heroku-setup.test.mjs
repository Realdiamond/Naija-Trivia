/** node --test scripts/heroku-setup.test.mjs (run by `pnpm test`) */
import assert from 'node:assert/strict';
import { createPrivateKey, createPublicKey } from 'node:crypto';
import { afterEach, describe, it } from 'node:test';
import { addonsToCreate, main, newSecrets, plan } from './heroku-setup.mjs';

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
    await assert.rejects(main(env), /Couldn't start the game on Eco.*Its dynos are stopped/);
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
