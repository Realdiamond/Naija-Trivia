import { describe, expect, it } from 'vitest';
import { seal, unseal } from './gconnect';

const key = btoa(String.fromCharCode(...new Uint8Array(32).map((_, i) => i * 7 + 3)));
const env = { GOOGLE_TOKEN_KEY: key } as any;

describe('stored Google tokens', () => {
  it('are encrypted, different every time, and can be read back', async () => {
    const a = await seal(env, 'refresh-token-value'), b = await seal(env, 'refresh-token-value');
    expect(a).toMatch(/^v1\./);
    expect(a).not.toContain('refresh-token-value');
    expect(a).not.toBe(b);
    expect(await unseal(env, a)).toBe('refresh-token-value');
  });
  it('cannot be read with another key or after being changed', async () => {
    const a = await seal(env, 'secret');
    const other = { GOOGLE_TOKEN_KEY: btoa(String.fromCharCode(...new Uint8Array(32).fill(9))) } as any;
    await expect(unseal(other, a)).rejects.toThrow();
    const parts = a.split('.'); parts[2] = parts[2].slice(0, -2) + (parts[2].endsWith('AA') ? 'BB' : 'AA');
    await expect(unseal(env, parts.join('.'))).rejects.toThrow();
  });
  it('only opens for the connection it was saved for', async () => {
    const a = await seal(env, 'secret', 'staff:3');
    expect(await unseal(env, a, 'staff:3')).toBe('secret');
    await expect(unseal(env, a, 'studio')).rejects.toThrow();
  });
  it('refuses a key that is not 32 bytes', async () => {
    await expect(seal({ GOOGLE_TOKEN_KEY: 'c2hvcnQ=' } as any, 'x')).rejects.toThrow(/32/);
  });
});
