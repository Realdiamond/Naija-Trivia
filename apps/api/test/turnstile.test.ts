/**
 * The human check before a sign-in code (doc 10 §1): a refusal is logged with Cloudflare's reason,
 * and one that means our own secret is wrong is reported, since then nobody gets a code.
 */
import { describe, expect, it } from 'vitest';
import { TurnstileVerifier } from '../src/auth/providers';

const cloudflare = (body: object, status = 200) =>
  (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe('the Turnstile check', () => {
  it('passes a good token, and reports a wrong secret but not a bad token', async () => {
    const warned: unknown[] = [];
    const problems: string[][] = [];
    const log = { warn: (o: unknown) => warned.push(o) };
    const verifier = (body: object) =>
      new TurnstileVerifier('secret', cloudflare(body), log, (codes) => problems.push(codes));

    expect(await verifier({ success: true }).verify('token', '1.2.3.4')).toBe(true);
    expect(
      await verifier({ success: false, 'error-codes': ['invalid-input-response'] }).verify('bot', '1.2.3.4'),
    ).toBe(false);
    expect(problems).toEqual([]);
    expect(
      await verifier({ success: false, 'error-codes': ['invalid-input-secret'] }).verify('t', '1.2.3.4'),
    ).toBe(false);
    expect(problems).toEqual([['invalid-input-secret']]);
    expect(warned).toEqual([{ codes: ['invalid-input-response'] }, { codes: ['invalid-input-secret'] }]);
  });

  it('counts an unreachable Cloudflare as a failed check', async () => {
    const down = (async () => {
      throw new Error('down');
    }) as unknown as typeof fetch;
    expect(await new TurnstileVerifier('secret', down).verify('t', '1.2.3.4')).toBe(false);
  });
});
