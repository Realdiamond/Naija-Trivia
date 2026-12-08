// 2-step login codes (RFC 6238 "TOTP": 6 digits, a new code every 30 seconds), as used by Google Authenticator,
// Microsoft Authenticator, 1Password and similar apps. Runs on WebCrypto only.

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0, value = 0, out = '';
  for (const b of bytes) {
    value = (value << 8) | b; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(s: string): Uint8Array {
  const clean = s.toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const i = B32.indexOf(ch);
    if (i < 0) throw new Error('not base32');
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return new Uint8Array(out);
}

/** A new random secret (20 bytes, the size the apps expect), as base32. */
export const newTotpSecret = () => base32Encode(crypto.getRandomValues(new Uint8Array(20)));

/** The code for one 30-second step. */
export async function totpAt(secretB32: string, step: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', base32Decode(secretB32), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const msg = new Uint8Array(8);
  new DataView(msg.buffer).setUint32(0, Math.floor(step / 2 ** 32));
  new DataView(msg.buffer).setUint32(4, step >>> 0);
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg));
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1_000_000).padStart(6, '0');
}

export const currentStep = (now = Date.now()) => Math.floor(now / 30_000);

/**
 * Checks a 6-digit code, allowing for a phone clock up to 30 seconds off. Returns the step that matched,
 * or null. A code at or before `lastStep` is refused, so each code works only once.
 */
export async function verifyTotp(secretB32: string, code: string, lastStep: number | null, now = Date.now()): Promise<number | null> {
  const c = code.replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return null;
  const s = currentStep(now);
  for (const step of [s, s - 1, s + 1]) {
    if (lastStep !== null && step <= lastStep) continue;
    const want = await totpAt(secretB32, step);
    let diff = 0;
    for (let i = 0; i < 6; i++) diff |= want.charCodeAt(i) ^ c.charCodeAt(i);
    if (diff === 0) return step;
  }
  return null;
}

/** The link an authenticator app reads from the QR code. */
export function otpauthUrl(secretB32: string, account: string, issuer = 'Pottery by Tolu'): string {
  const label = encodeURIComponent(`${issuer}:${account}`);
  return `otpauth://totp/${label}?secret=${secretB32}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

/** Ten one-time backup codes like "k7q2-9xmd-4tpa" (for a lost phone). Only their SHA-256 is stored. */
export function newBackupCodes(n = 10): string[] {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789'; // no look-alikes (i, l, o, 0, 1)
  return Array.from({ length: n }, () => {
    let s = '';
    while (s.length < 12) {
      for (const x of crypto.getRandomValues(new Uint8Array(16))) if (x < 248 && s.length < 12) s += abc[x % 31]; // 248 = 8 × 31: no bias
    }
    return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
  });
}
export const normalizeBackupCode = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
