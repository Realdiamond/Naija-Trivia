/**
 * Sets up and deploys a Heroku game app (docs/deploy/heroku.md, steps 1 to 4) with nobody at a
 * computer and nobody copying a secret by hand. GitHub Actions runs it from the "Set up and deploy
 * Heroku app" button with the same HEROKU_API_KEY secret as the cost guard. In order:
 *
 *  1. Checks the Eco plan looks on before anything that starts a dyno (and step 4 stops the dynos
 *     at once if Heroku then refuses Eco, so nothing stays on Basic).
 *  2. Adds Heroku Postgres (Essential 0) and Key-Value Store (Mini) if the app has none.
 *  3. Fills in its settings: new secret keys (the ES256 pair that signs sessions, the analytics key,
 *     the key for sign-in codes and the web push key), made here and sent straight to Heroku and
 *     never printed, then the fixed settings and the app's own address.
 *  4. With DEPLOY=true: builds this commit of the repository, waits for the release (migrations),
 *     and runs web and worker on one Eco dyno each.
 *  5. With SEED=true: loads the repository's questions as live (staging only) in a one-off dyno.
 *
 * It only adds what is missing, so running it again is safe. REPLACE_KEYS=true makes new secret
 * keys even when the app has them, which signs everyone out.
 *
 *   HEROKU_API_KEY=… HEROKU_APP=sheyyousabi-staging DEPLOY=true node scripts/heroku-setup.mjs
 */
import { createECDH, generateKeyPairSync, randomBytes } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

/** New secret keys, in the formats `pnpm --filter @sheyyousabi/api keys` makes. */
export function newSecrets() {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const vapid = createECDH('prime256v1');
  vapid.generateKeys();
  return {
    JWT_PRIVATE_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString().trim(),
    JWT_PUBLIC_KEY: publicKey.export({ type: 'spki', format: 'pem' }).toString().trim(),
    ANALYTICS_KEY: randomBytes(32).toString('hex'),
    OTP_SECRET: randomBytes(32).toString('hex'),
    VAPID_PRIVATE_KEY: vapid.getPrivateKey().toString('base64url'),
  };
}

/**
 * What to set: everything missing from `existing`, and new secret keys too when `replaceKeys`.
 * The two JWT keys are a pair, so a new one means a new other.
 */
export function plan({ existing, webUrl, replaceKeys, secrets }) {
  const address = webUrl.replace(/\/+$/, '');
  const fixed = {
    SHEYYOUSABI_APP: 'game',
    NODE_ENV: 'production',
    PGSSLMODE: 'no-verify',
    REDIS_TLS_VERIFY: 'false',
    EVENTS_IN_API: 'true',
    PUBLIC_WEB_URL: address,
    CORS_ORIGINS: address,
  };
  const has = (name) => Boolean(existing[name]);
  const changes = {};
  for (const [name, value] of Object.entries(fixed)) if (!has(name)) changes[name] = value;
  const newPair = replaceKeys || !has('JWT_PRIVATE_KEY') || !has('JWT_PUBLIC_KEY');
  for (const [name, value] of Object.entries(secrets)) {
    const isPair = name === 'JWT_PRIVATE_KEY' || name === 'JWT_PUBLIC_KEY';
    if (isPair ? newPair : replaceKeys || !has(name)) changes[name] = value;
  }
  return changes;
}

/** The data add-ons the game needs, at the plans the US$13 budget allows. */
export const ADDONS = [
  { service: 'heroku-postgresql', plan: 'heroku-postgresql:essential-0', configVar: 'DATABASE_URL' },
  { service: 'heroku-redis', plan: 'heroku-redis:mini', configVar: 'REDIS_URL' },
];

/** The add-ons to create: those whose service the app doesn't have at any plan. */
export function addonsToCreate(existing) {
  return ADDONS.filter((a) => !existing.some((e) => e.addon_service?.name === a.service));
}

const SEED_COMMAND = 'cd apps/api && node dist/scripts/seed.js --live';

export async function main(env = process.env) {
  if (!env.HEROKU_API_KEY)
    throw new Error('HEROKU_API_KEY is not set: add it under Settings → Secrets and variables → Actions.');
  const app = (env.HEROKU_APP || 'sheyyousabi-staging').trim();
  const deploy = env.DEPLOY === 'true';
  const seed = env.SEED === 'true';
  const summary = (text) => {
    console.log(text);
    if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${text}\n\n`);
  };
  const request = async (path, { method = 'GET', body, variant, headers = {} } = {}) => {
    const res = await fetch(`https://api.heroku.com${path}`, {
      method,
      headers: {
        Accept: `application/vnd.heroku+json; version=3${variant ? `.${variant}` : ''}`,
        Authorization: `Bearer ${env.HEROKU_API_KEY}`,
        'Content-Type': 'application/json',
        'User-Agent': 'sheyyousabi-setup',
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      const detail = await res.json().catch(() => ({}));
      const error = new Error(`Heroku ${method} ${path}: ${res.status} ${detail.message ?? ''}`.trim());
      error.status = res.status;
      throw error;
    }
    return res.json();
  };
  /** Prints a build or release log as it streams in. */
  const stream = async (url) => {
    if (!url) return;
    const res = await fetch(url).catch(() => null);
    if (!res?.body) return;
    for await (const chunk of res.body) process.stdout.write(chunk);
  };

  const info = await request(`/apps/${encodeURIComponent(app)}`);
  const account = await request('/account');
  summary(`**${app}** (${info.web_url})`);

  // 1. Eco first: a build starts a web dyno, and without the Eco plan Heroku makes it Basic (US$7).
  // Heroku also reports this quota to accounts without the plan, so step 4 checks again for real.
  if (deploy || seed) {
    const quota = await request(`/accounts/${account.id}/actions/get-quota`, {
      variant: 'account-quotas',
    }).catch((error) => (error.status === 404 ? null : Promise.reject(error)));
    if (!quota?.account_quota) {
      throw new Error(
        'The Eco plan is not on. On Heroku: Account settings → Billing → Subscribe to Eco, then run this again. Nothing was built or started, so no dyno is charged.',
      );
    }
  }

  // 2. The database and Redis.
  const missing = addonsToCreate(await request(`/apps/${info.id}/addons`));
  for (const addon of missing) {
    await request(`/apps/${info.id}/addons`, { method: 'POST', body: { plan: addon.plan } });
    summary(`Added ${addon.plan}.`);
  }
  let existing = await request(`/apps/${info.id}/config-vars`);
  for (let i = 0; i < 60 && ADDONS.some((a) => !existing[a.configVar]); i++) {
    if (i === 0) console.log('Waiting for the new database and Redis to be ready…');
    await sleep(10_000);
    existing = await request(`/apps/${info.id}/config-vars`);
  }
  const notReady = ADDONS.filter((a) => !existing[a.configVar]).map((a) => a.configVar);
  if (notReady.length)
    throw new Error(`Still waiting for ${notReady.join(' and ')} after 10 minutes: run this again later.`);

  // 3. Settings.
  const changes = plan({
    existing,
    webUrl: info.web_url,
    replaceKeys: env.REPLACE_KEYS === 'true',
    secrets: newSecrets(),
  });
  const names = Object.keys(changes);
  if (names.length) await request(`/apps/${info.id}/config-vars`, { method: 'PATCH', body: changes });
  summary(
    names.length
      ? `Settings set: ${names.map((n) => `\`${n}\``).join(', ')}.`
      : 'The app already has all its settings.',
  );

  // 4. Build this commit, wait for the release (it runs the migrations), then start on Eco.
  if (deploy) {
    const sha = env.GITHUB_SHA;
    const repo = env.GITHUB_REPOSITORY ?? 'Realdiamond/Naija-Trivia';
    if (!sha) throw new Error('GITHUB_SHA is not set: which commit should be built?');
    let build = await request(`/apps/${info.id}/builds`, {
      method: 'POST',
      body: { source_blob: { url: `https://github.com/${repo}/archive/${sha}.tar.gz`, version: sha } },
    });
    console.log(`Building ${sha.slice(0, 7)} (5 to 10 minutes)…`);
    await stream(build.output_stream_url);
    while (build.status === 'pending') {
      await sleep(5_000);
      build = await request(`/apps/${info.id}/builds/${build.id}`);
    }
    if (build.status !== 'succeeded') throw new Error('The build failed: its log is above.');
    let release = await request(`/apps/${info.id}/releases/${build.release.id}`);
    await stream(release.output_stream_url);
    while (release.status === 'pending') {
      await sleep(5_000);
      release = await request(`/apps/${info.id}/releases/${release.id}`);
    }
    if (release.status !== 'succeeded')
      throw new Error('The release (database migrations) failed: its log is above.');
    summary(`Built and released ${sha.slice(0, 7)} as v${release.version}.`);

    const sizes = await request('/dyno-sizes');
    const eco = sizes.find((s) => String(s.name).toLowerCase() === 'eco');
    const ecoSize = eco ? { id: eco.id } : { name: 'eco' };
    try {
      await request(`/apps/${info.id}/formation`, {
        method: 'PATCH',
        body: {
          updates: [
            { type: 'web', quantity: 1, dyno_size: ecoSize },
            { type: 'worker', quantity: 1, dyno_size: ecoSize },
          ],
        },
      });
    } catch (error) {
      // Heroku starts the web dyno at the release, on Basic (US$7) without the Eco plan: stop it now.
      await request(`/apps/${info.id}/formation`, {
        method: 'PATCH',
        body: {
          updates: [
            { type: 'web', quantity: 0 },
            { type: 'worker', quantity: 0 },
          ],
        },
      });
      throw new Error(
        `Couldn't start the game on Eco (${error.message}). Its dynos are stopped, so nothing runs on Basic. If the Eco plan is off, subscribe on Heroku (Account settings → Billing → Subscribe to Eco) and run this again.`,
        { cause: error },
      );
    }
    summary('Running web and worker on one Eco dyno each.');
  }

  // 5. Questions, in a one-off dyno that has the built app.
  if (seed) {
    const dyno = await request(`/apps/${info.id}/dynos`, {
      method: 'POST',
      body: {
        command: SEED_COMMAND,
        env: { SEED_LIVE_ALLOWED: 'yes' },
        attach: false,
        size: 'eco',
        time_to_live: 900,
      },
    });
    console.log(`Loading questions in ${dyno.name}…`);
    for (let i = 0; i < 90; i++) {
      await sleep(5_000);
      const done = await request(`/apps/${info.id}/dynos/${dyno.name}`).then(
        () => false,
        (error) => (error.status === 404 ? true : Promise.reject(error)),
      );
      if (done) break;
    }
    await sleep(5_000);
    const logs = await request(`/apps/${info.id}/log-sessions`, {
      method: 'POST',
      body: { dyno_name: dyno.name, lines: 50 },
    });
    const text = await fetch(logs.logplex_url)
      .then((r) => r.text())
      .catch(() => '');
    const seeded = text.split('\n').find((line) => line.includes('Seeded'));
    summary(
      seeded
        ? seeded.replace(/^.*?: /, '')
        : "Questions: the log had no result line yet; check the app's logs.",
    );
  }

  // Is it up? An Eco dyno takes a few seconds to start.
  if (deploy) {
    const health = `${info.web_url.replace(/\/+$/, '')}/health`;
    for (let i = 0; i < 24; i++) {
      const ok = await fetch(health)
        .then((r) => r.ok)
        .catch(() => false);
      if (ok) {
        summary(`The game is up: ${info.web_url}`);
        return;
      }
      await sleep(5_000);
    }
    throw new Error(
      `The game didn't answer at ${health} within two minutes: check the app's logs on Heroku (More → View logs).`,
    );
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
