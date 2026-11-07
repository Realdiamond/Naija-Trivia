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
 *  6. With DOMAIN=sheyyousabi.app: connects the domain (the game: it and www.; the console:
 *     admin.) with Heroku's free certificates, and says which DNS records to add. Once the DNS
 *     points at Heroku and the certificate is issued, it switches the app's addresses to the
 *     domain; until then nothing changes, so running it again later finishes the job.
 *
 * It only adds what is missing, so running it again is safe. REPLACE_KEYS=true makes new secret
 * keys even when the app has them, which signs everyone out.
 *
 *   HEROKU_API_KEY=… HEROKU_APP=sheyyousabi-staging DEPLOY=true node scripts/heroku-setup.mjs
 */
import { createECDH, generateKeyPairSync, randomBytes } from 'node:crypto';
import { promises as dns } from 'node:dns';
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
    // Essential-0 allows 20 connections: web and worker take 4 each, leaving room for one-off
    // jobs and for the old and new dynos overlapping while a deploy restarts them.
    DATABASE_POOL_MAX: '4',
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
// The values come from the dyno's environment, so nothing typed into the button reaches the shell.
const OWNER_COMMAND = 'cd apps/api && node dist/scripts/admin-add.js "$OWNER_EMAIL" "$OWNER_NAME" owner';
const EMAIL = /^[^\s@"$`\\]+@[^\s@"$`\\]+\.[^\s@"$`\\]+$/;
const CLIENT_ID = /^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/;

/** The admin console's settings: what is missing, plus the Google client when it changed. */
export function adminPlan({ existing, gameUrl, clientId }) {
  const fixed = {
    SHEYYOUSABI_APP: 'admin',
    NODE_ENV: 'production',
    NEXT_TELEMETRY_DISABLED: '1',
    API_URL: gameUrl.replace(/\/+$/, ''),
  };
  const changes = {};
  for (const [name, value] of Object.entries(fixed)) if (!existing[name]) changes[name] = value;
  if (clientId && existing.ADMIN_GOOGLE_CLIENT_ID !== clientId) changes.ADMIN_GOOGLE_CLIENT_ID = clientId;
  return changes;
}

/**
 * What the game app needs for a Google client: staff sign-in always (ADMIN_GOOGLE_CLIENT_IDS, and
 * the console's address for links when given), player sign-in only when `players`.
 */
export function googleChanges({ existing, clientId, players, adminUrl }) {
  const changes = {};
  const add = (name) => {
    const items = (existing[name] ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!items.includes(clientId)) changes[name] = [...items, clientId].join(',');
  };
  add('ADMIN_GOOGLE_CLIENT_IDS');
  if (players) {
    add('GOOGLE_CLIENT_IDS');
    if (existing.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID !== clientId)
      changes.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = clientId;
  }
  const url = adminUrl?.replace(/\/+$/, '');
  if (url && existing.ADMIN_WEB_URL !== url) changes.ADMIN_WEB_URL = url;
  return changes;
}

/** The hostnames for an app on `domain`: the game gets it and www., the console admin. */
export function domainHosts(kind, domain) {
  const root = domain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/+$/, '');
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(root)) throw new Error(`"${domain}" is not a domain name.`);
  return kind === 'admin' ? [`admin.${root}`] : [root, `www.${root}`];
}

/** The game's settings once its domain works: its address, and the domain allowed to call it. */
export function gameDomainChanges({ existing, domain }) {
  const url = `https://${domain}`;
  const origins = (existing.CORS_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const changes = {};
  if (existing.PUBLIC_WEB_URL !== url) changes.PUBLIC_WEB_URL = url;
  const wanted = [...new Set([...origins, url, `https://www.${domain}`])];
  if (wanted.length !== origins.length) changes.CORS_ORIGINS = wanted.join(',');
  return changes;
}

/** The DNS records to add, as a table for the run's summary. */
export function dnsTable(domains) {
  const rows = domains.map((d) => {
    const apex = d.hostname.split('.').length === 2;
    const now = d.ready ? 'working ✅' : d.dns ? 'DNS working ✅, HTTPS on its way' : 'not yet';
    return `| ${apex ? 'ANAME (or ALIAS)' : 'CNAME'} | ${apex ? '@ (leave empty)' : d.hostname.split('.')[0]} | \`${d.cname}\` | ${now} |`;
  });
  return ['| Type | Host | Points to | Now |', '|---|---|---|---|', ...rows].join('\n');
}

/** Whether `hostname` already reaches Heroku's `target`: a CNAME to it, or the same addresses. */
async function pointsAt(hostname, target) {
  const cname = await dns.resolveCname(hostname).catch(() => []);
  if (cname.some((c) => c.replace(/\.$/, '') === target)) return true;
  const [mine, theirs] = await Promise.all([
    dns.resolve4(hostname).catch(() => []),
    dns.resolve4(target).catch(() => []),
  ]);
  return mine.length > 0 && mine.some((ip) => theirs.includes(ip));
}

/**
 * Adds the hostnames to the app (once), turns on Automated Certificate Management, and checks
 * each one's DNS and certificate. Returns whether all of them work over HTTPS.
 */
async function connectDomain(request, info, hostnames, summary) {
  const have = await request(`/apps/${info.id}/domains`);
  for (const hostname of hostnames) {
    if (have.some((d) => d.hostname === hostname)) continue;
    await request(`/apps/${info.id}/domains`, { method: 'POST', body: { hostname, sni_endpoint: null } });
    summary(`Added ${hostname} to ${info.name}.`);
  }
  await request(`/apps/${info.id}/acm`, { method: 'POST' }).catch((error) =>
    // Already on: nothing to do.
    error.status === 422 || error.status === 409 ? null : Promise.reject(error),
  );
  const domains = (await request(`/apps/${info.id}/domains`)).filter((d) => hostnames.includes(d.hostname));
  const checked = await Promise.all(
    domains.map(async (d) => {
      const dnsOk = await pointsAt(d.hostname, d.cname);
      return {
        hostname: d.hostname,
        cname: d.cname,
        dns: dnsOk,
        acm: d.acm_status ?? 'waiting',
        ready: dnsOk && d.acm_status === 'cert issued',
      };
    }),
  );
  summary(
    `DNS records to add at your domain's registrar (name.com: Domains → DNS records):\n\n${dnsTable(checked)}`,
  );
  // A certificate asked for before the DNS pointed here fails, and Heroku doesn't try again by
  // itself (what `heroku certs:auto:refresh` does).
  if (checked.some((d) => d.dns && /^fail/.test(d.acm))) {
    await request(`/apps/${info.id}/acm`, {
      method: 'PATCH',
      body: { acm_refresh: true },
      variant: 'cedar-acm',
    });
    summary('The DNS works now, so Heroku was asked to issue the certificates again.');
  }
  for (const d of checked.filter((c) => c.dns && !c.ready)) {
    summary(`${d.hostname}: the DNS works; the certificate is ${d.acm}. Heroku issues it within an hour.`);
  }
  return checked.length === hostnames.length && checked.every((d) => d.ready);
}

function heroku(env) {
  return async function request(path, { method = 'GET', body, variant } = {}) {
    const res = await fetch(`https://api.heroku.com${path}`, {
      method,
      headers: {
        Accept: `application/vnd.heroku+json; version=3${variant ? `.${variant}` : ''}`,
        Authorization: `Bearer ${env.HEROKU_API_KEY}`,
        'Content-Type': 'application/json',
        'User-Agent': 'sheyyousabi-setup',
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
}

/** Prints a build or release log as it streams in. */
async function stream(url) {
  if (!url) return;
  const res = await fetch(url).catch(() => null);
  if (!res?.body) return;
  for await (const chunk of res.body) process.stdout.write(chunk);
}

/** Eco first: a build starts a web dyno, and without the Eco plan Heroku makes it Basic (US$7).
 * Heroku also reports this quota to accounts without the plan, so `startOnEco` checks again. */
async function checkEco(request) {
  const account = await request('/account');
  const quota = await request(`/accounts/${account.id}/actions/get-quota`, {
    variant: 'account-quotas',
  }).catch((error) => (error.status === 404 ? null : Promise.reject(error)));
  if (!quota?.account_quota) {
    throw new Error(
      'The Eco plan is not on. On Heroku: Account settings → Billing → Subscribe to Eco, then run this again. Nothing was built or started, so no dyno is charged.',
    );
  }
}

/**
 * Where Heroku downloads this commit from. With the job's GitHub token it asks GitHub for a signed
 * link, which works for a private repository too; the link lasts a few minutes, and Heroku fetches
 * it as soon as the build starts. Without a token, the public archive link.
 */
export async function sourceUrl(env) {
  const sha = env.GITHUB_SHA;
  const repo = env.GITHUB_REPOSITORY ?? 'Realdiamond/Naija-Trivia';
  if (!sha) throw new Error('GITHUB_SHA is not set: which commit should be built?');
  if (!env.GITHUB_TOKEN) return `https://github.com/${repo}/archive/${sha}.tar.gz`;
  const res = await fetch(`https://api.github.com/repos/${repo}/tarball/${sha}`, {
    headers: {
      authorization: `Bearer ${env.GITHUB_TOKEN}`,
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
    },
    redirect: 'manual',
  });
  const location = res.headers.get('location');
  if (res.status < 300 || res.status >= 400 || !location) {
    throw new Error(`GitHub gave no download link for ${sha.slice(0, 7)} (HTTP ${res.status}).`);
  }
  return location;
}

/** Builds this commit and waits for the release (the game's runs the migrations). */
async function buildAndRelease(request, info, env, summary) {
  const sha = env.GITHUB_SHA;
  const url = await sourceUrl(env);
  let build = await request(`/apps/${info.id}/builds`, {
    method: 'POST',
    body: { source_blob: { url, version: sha } },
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
  if (release.status !== 'succeeded') throw new Error('The release failed: its log is above.');
  summary(`Built and released ${sha.slice(0, 7)} as v${release.version}.`);
}

/** Runs the given process types on one Eco dyno each and stops the rest; stops all if Eco is refused. */
async function startOnEco(request, info, running, stopped, summary) {
  const sizes = await request('/dyno-sizes');
  const eco = sizes.find((s) => String(s.name).toLowerCase() === 'eco');
  const ecoSize = eco ? { id: eco.id } : { name: 'eco' };
  try {
    await request(`/apps/${info.id}/formation`, {
      method: 'PATCH',
      body: {
        updates: [
          ...running.map((type) => ({ type, quantity: 1, dyno_size: ecoSize })),
          ...stopped.map((type) => ({ type, quantity: 0 })),
        ],
      },
    });
  } catch (error) {
    // Heroku starts the web dyno at the release, on Basic (US$7) without the Eco plan: stop it now.
    await request(`/apps/${info.id}/formation`, {
      method: 'PATCH',
      body: { updates: [...running, ...stopped].map((type) => ({ type, quantity: 0 })) },
    });
    throw new Error(
      `Couldn't start ${info.name} on Eco (${error.message}). Its dynos are stopped, so nothing runs on Basic. If the Eco plan is off, subscribe on Heroku (Account settings → Billing → Subscribe to Eco) and run this again.`,
      { cause: error },
    );
  }
  summary(`Running ${running.join(' and ')} on one Eco dyno each.`);
}

/** Runs a command in a one-off Eco dyno on the app and returns the log lines it wrote. */
async function runOnce(request, info, command, dynoEnv) {
  const dyno = await request(`/apps/${info.id}/dynos`, {
    method: 'POST',
    body: { command, env: dynoEnv, attach: false, size: 'eco', time_to_live: 900 },
  });
  console.log(`Running in ${dyno.name}…`);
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
  return text
    .split('\n')
    .filter((line) => line.includes(`[${dyno.name}]`))
    .map((line) => line.replace(/^.*?: /, ''));
}

async function waitUntilUp(url, what, summary) {
  for (let i = 0; i < 24; i++) {
    const ok = await fetch(url)
      .then((r) => r.ok)
      .catch(() => false);
    if (ok) {
      summary(`${what} is up: ${url.replace(/\/(health|login)$/, '/')}`);
      return;
    }
    await sleep(5_000);
  }
  throw new Error(
    `${what} didn't answer at ${url} within two minutes: check its logs on Heroku (More → View logs).`,
  );
}

/** Makes OWNER_EMAIL the console's owner, in the game app's database. */
async function addOwner(request, game, env, summary) {
  const email = (env.OWNER_EMAIL ?? '').trim().toLowerCase();
  if (!email) return;
  if (!EMAIL.test(email)) throw new Error(`"${email}" is not an email address.`);
  const name = (env.OWNER_NAME ?? '').trim().replace(/["$`\\]/g, '') || 'Owner';
  const lines = await runOnce(request, game, OWNER_COMMAND, { OWNER_EMAIL: email, OWNER_NAME: name });
  // admin-add prints "<email>: owner (<id>)"; Heroku's own "Starting process" line also says owner.
  const done = lines.find((l) => l.startsWith(`${email}: `));
  if (!done) {
    throw new Error(
      `Couldn't confirm ${email} is the owner. The one-off dyno said: ${lines.join(' | ') || 'nothing'}`,
    );
  }
  summary(`Owner: ${done}`);
}

export async function main(env = process.env) {
  if (!env.HEROKU_API_KEY)
    throw new Error('HEROKU_API_KEY is not set: add it under Settings → Secrets and variables → Actions.');
  const kind = env.KIND === 'admin' ? 'admin' : 'game';
  const clientId = (env.GOOGLE_CLIENT_ID ?? '').trim();
  if (clientId && !CLIENT_ID.test(clientId)) {
    throw new Error('That is not a Google client ID: it looks like 1234-abc.apps.googleusercontent.com.');
  }
  const summary = (text) => {
    console.log(text);
    if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${text}\n\n`);
  };
  const request = heroku(env);
  if (kind === 'admin') return admin(request, env, clientId, summary);

  const app = (env.HEROKU_APP || 'sheyyousabi-staging').trim();
  const deploy = env.DEPLOY === 'true';
  const seed = env.SEED === 'true';
  const info = await request(`/apps/${encodeURIComponent(app)}`);
  summary(`**${app}** (${info.web_url})`);
  if (deploy || seed) await checkEco(request);

  // The database and Redis.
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

  // Settings, and Google sign-in for players when a client is given.
  const changes = {
    ...plan({
      existing,
      webUrl: info.web_url,
      replaceKeys: env.REPLACE_KEYS === 'true',
      secrets: newSecrets(),
    }),
    ...(clientId ? googleChanges({ existing, clientId, players: true }) : {}),
  };
  const names = Object.keys(changes);
  if (names.length) await request(`/apps/${info.id}/config-vars`, { method: 'PATCH', body: changes });
  summary(
    names.length
      ? `Settings set: ${names.map((n) => `\`${n}\``).join(', ')}.`
      : 'The app already has all its settings.',
  );

  if (deploy) {
    await buildAndRelease(request, info, env, summary);
    await startOnEco(request, info, ['web', 'worker'], [], summary);
  }
  if (seed) {
    const lines = await runOnce(request, info, SEED_COMMAND, { SEED_LIVE_ALLOWED: 'yes' });
    summary(
      lines.find((l) => l.includes('Seeded')) ?? "Questions: no result line yet; check the app's logs.",
    );
  }
  await addOwner(request, info, env, summary);
  if (deploy) await waitUntilUp(`${info.web_url.replace(/\/+$/, '')}/health`, 'The game', summary);
  if (env.DOMAIN?.trim()) {
    const [domain] = domainHosts('game', env.DOMAIN);
    if (await connectDomain(request, info, domainHosts('game', env.DOMAIN), summary)) {
      const switched = gameDomainChanges({ existing: await request(`/apps/${info.id}/config-vars`), domain });
      if (Object.keys(switched).length)
        await request(`/apps/${info.id}/config-vars`, { method: 'PATCH', body: switched });
      summary(`The game now lives at https://${domain} (the Heroku address keeps working).`);
    } else {
      summary(
        'Once the records above say "working", run this again with the same domain to switch the game to it.',
      );
    }
  }
}

/** The admin console: created if missing, pointed at the game, started on Eco (web only). */
async function admin(request, env, clientId, summary) {
  const app = (env.HEROKU_APP || 'sheyyousabi-admin-staging').trim();
  const gameName = (env.GAME_APP || 'sheyyousabi-staging').trim();
  const deploy = env.DEPLOY === 'true';
  const game = await request(`/apps/${encodeURIComponent(gameName)}`);
  if (deploy) await checkEco(request);
  let info = await request(`/apps/${encodeURIComponent(app)}`).catch((error) =>
    error.status === 404 ? null : Promise.reject(error),
  );
  if (!info) {
    info = await request('/apps', { method: 'POST', body: { name: app, region: game.region?.name ?? 'eu' } });
    summary(`Created ${app}.`);
  }
  summary(`**${app}** (${info.web_url}), for the game at ${game.web_url}`);

  const existing = await request(`/apps/${info.id}/config-vars`);
  const changes = adminPlan({ existing, gameUrl: game.web_url, clientId });
  if (Object.keys(changes).length)
    await request(`/apps/${info.id}/config-vars`, { method: 'PATCH', body: changes });
  if (clientId) {
    const gameVars = await request(`/apps/${game.id}/config-vars`);
    const forGame = googleChanges({ existing: gameVars, clientId, players: false, adminUrl: info.web_url });
    if (Object.keys(forGame).length)
      await request(`/apps/${game.id}/config-vars`, { method: 'PATCH', body: forGame });
    summary(`Staff sign-in with Google is on: the game accepts ${clientId}.`);
  }
  if (deploy) {
    await buildAndRelease(request, info, env, summary);
    await startOnEco(request, info, ['web'], ['worker'], summary);
  }
  await addOwner(request, game, env, summary);
  if (deploy) await waitUntilUp(`${info.web_url.replace(/\/+$/, '')}/login`, 'The admin console', summary);
  summary(
    `Next: in Google Cloud, add ${info.web_url.replace(/\/+$/, '')} to the client's Authorized JavaScript origins.`,
  );
  if (env.DOMAIN?.trim()) {
    const [host] = domainHosts('admin', env.DOMAIN);
    const [gameDomain] = domainHosts('game', env.DOMAIN);
    if (await connectDomain(request, info, [host], summary)) {
      const url = `https://${host}`;
      const gameVars = await request(`/apps/${game.id}/config-vars`);
      if (gameVars.ADMIN_WEB_URL !== url)
        await request(`/apps/${game.id}/config-vars`, { method: 'PATCH', body: { ADMIN_WEB_URL: url } });
      // The console calls the game at its domain once the game has moved there.
      if (
        gameVars.PUBLIC_WEB_URL === `https://${gameDomain}` &&
        existing.API_URL !== `https://${gameDomain}`
      ) {
        await request(`/apps/${info.id}/config-vars`, {
          method: 'PATCH',
          body: { API_URL: `https://${gameDomain}` },
        });
      }
      summary(
        `The console now lives at ${url}. In Google Cloud, add ${url} to the staff client's Authorized JavaScript origins.`,
      );
    } else {
      summary(
        'Once the record above says "working", run this again with the same domain to switch the console to it.',
      );
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
