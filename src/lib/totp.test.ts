import { describe, expect, it } from 'vitest';
import { base32Decode, base32Encode, newBackupCodes, normalizeBackupCode, otpauthUrl, totpAt, verifyTotp } from './totp';

// RFC 6238 appendix B test secret ("12345678901234567890"), SHA-1; the RFC lists 8 digits, apps use the last 6.
const SECRET = base32Encode(new TextEncoder().encode('12345678901234567890'));

describe('totp', () => {
  it('base32 round-trips', () => {
    expect(SECRET).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(new TextDecoder().decode(base32Decode(SECRET))).toBe('12345678901234567890');
    expect(base32Decode('gezd gnbv-gy3t')).toEqual(base32Decode('GEZDGNBVGY3T'));
  });
  it('matches the RFC 6238 test vectors', async () => {
    expect(await totpAt(SECRET, Math.floor(59 / 30))).toBe('287082');
    expect(await totpAt(SECRET, Math.floor(1111111109 / 30))).toBe('081804');
    expect(await totpAt(SECRET, Math.floor(1234567890 / 30))).toBe('005924');
    expect(await totpAt(SECRET, Math.floor(2000000000 / 30))).toBe('279037');
  });
  it('accepts the current code and one step either side, once', async () => {
    const now = 1234567890_000;
    const step = Math.floor(now / 30_000);
    expect(await verifyTotp(SECRET, '005924', null, now)).toBe(step);
    expect(await verifyTotp(SECRET, '005 924', null, now)).toBe(step);
    expect(await verifyTotp(SECRET, await totpAt(SECRET, step - 1), null, now)).toBe(step - 1);
    expect(await verifyTotp(SECRET, await totpAt(SECRET, step + 1), null, now)).toBe(step + 1);
    expect(await verifyTotp(SECRET, await totpAt(SECRET, step - 2), null, now)).toBeNull();
    // a code already used (or an older one) is refused
    expect(await verifyTotp(SECRET, '005924', step, now)).toBeNull();
    expect(await verifyTotp(SECRET, '12345', null, now)).toBeNull();
    expect(await verifyTotp(SECRET, 'abcdef', null, now)).toBeNull();
  });
  it('makes an authenticator link and backup codes', () => {
    expect(otpauthUrl(SECRET, 'owner@example.com')).toBe('otpauth://totp/Pottery%20by%20Tolu%3Aowner%40example.com?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=Pottery%20by%20Tolu&algorithm=SHA1&digits=6&period=30');
    const codes = newBackupCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) expect(c).toMatch(/^[a-hjkmnp-z2-9]{4}-[a-hjkmnp-z2-9]{4}-[a-hjkmnp-z2-9]{4}$/);
    expect(normalizeBackupCode(' K7Q2-9XMD 4tpa ')).toBe('k7q29xmd4tpa');
  });
});
