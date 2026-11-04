/** node --test scripts/heroku-setup.test.mjs (run by `pnpm test`) */
import assert from 'node:assert/strict';
import { createPrivateKey, createPublicKey } from 'node:crypto';
import { describe, it } from 'node:test';
import { newSecrets, plan } from './heroku-setup.mjs';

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
