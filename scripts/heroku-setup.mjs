/**
 * Gives a new Heroku game app its settings (docs/deploy/heroku.md, step 2), so nobody copies a
 * secret by hand. GitHub Actions runs it from the "Set up Heroku app" button with the same
 * HEROKU_API_KEY secret as the cost guard:
 *
 *  - new secret keys (the ES256 pair that signs sessions, the analytics key, the key for sign-in
 *    codes and the web push key), made here and sent straight to Heroku, never printed;
 *  - the fixed settings (SHEYYOUSABI_APP, NODE_ENV, the TLS switches, EVENTS_IN_API) and the app's
 *    own address as PUBLIC_WEB_URL and CORS_ORIGINS.
 *
 * It only fills in what is missing, so running it again changes nothing. With
 * REPLACE_KEYS=true it makes new secret keys even when the app has them, which signs everyone out.
 *
 *   HEROKU_API_KEY=… HEROKU_APP=sheyyousabi-staging node scripts/heroku-setup.mjs
 */
import { createECDH, generateKeyPairSync, randomBytes } from 'node:crypto';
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

async function main(env = process.env) {
  if (!env.HEROKU_API_KEY)
    throw new Error('HEROKU_API_KEY is not set: add it under Settings → Secrets and variables → Actions.');
  const app = (env.HEROKU_APP || 'sheyyousabi-staging').trim();
  const request = async (path, { method = 'GET', body } = {}) => {
    const res = await fetch(`https://api.heroku.com${path}`, {
      method,
      headers: {
        Accept: 'application/vnd.heroku+json; version=3',
        Authorization: `Bearer ${env.HEROKU_API_KEY}`,
        'Content-Type': 'application/json',
        'User-Agent': 'sheyyousabi-setup',
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      const detail = await res.json().catch(() => ({}));
      throw new Error(`Heroku ${method} ${path}: ${res.status} ${detail.message ?? ''}`.trim());
    }
    return res.json();
  };

  const info = await request(`/apps/${encodeURIComponent(app)}`);
  const existing = await request(`/apps/${info.id}/config-vars`);
  const secrets = newSecrets();
  const changes = plan({ existing, webUrl: info.web_url, replaceKeys: env.REPLACE_KEYS === 'true', secrets });
  const names = Object.keys(changes);
  if (names.length) await request(`/apps/${info.id}/config-vars`, { method: 'PATCH', body: changes });
  const kept = Object.keys(existing).filter((n) => !names.includes(n));
  console.log(`${app} (${info.web_url})`);
  console.log(names.length ? `Set: ${names.join(', ')}` : 'Nothing to set: the app has all its settings.');
  if (kept.length) console.log(`Left as they were: ${kept.join(', ')}`);
  if (env.GITHUB_STEP_SUMMARY) {
    const { appendFileSync } = await import('node:fs');
    appendFileSync(
      env.GITHUB_STEP_SUMMARY,
      `**${app}** (${info.web_url})\n\n${names.length ? `Set: ${names.map((n) => `\`${n}\``).join(', ')}` : 'Nothing to set.'}\n\nNext: Deploy tab → Deploy Branch.\n`,
    );
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
