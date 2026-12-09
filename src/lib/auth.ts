// Admin authentication: PBKDF2 password hashes, random session tokens stored as SHA-256 hashes.
import type { Context } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { Env } from '../env';
import { deviceLabel } from './device';
import { clientIp } from './security';

const ITERATIONS = 100_000; // Workers' WebCrypto PBKDF2 maximum
const SESSION_DAYS = 14;
/** A session nobody has used for this long ends by itself (a stolen session cannot be used for long). */
const IDLE_DAYS = 3;
export const SESSION_COOKIE = '__Host-pbt_admin';
/** Remembers a browser that has signed in before, so a sign-in from anywhere else can be reported. */
export const DEVICE_COOKIE = '__Host-pbt_dev';

const enc = new TextEncoder();
const b64 = (buf: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export function randomToken(bytes = 32): string {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return [...a].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export async function sha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', enc.encode(s));
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

async function pbkdf2(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return new Uint8Array(bits);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${ITERATIONS}$${b64(salt)}$${b64(await pbkdf2(password, salt, ITERATIONS))}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, iter, salt, hash] = stored.split('$');
  if (scheme !== 'pbkdf2' || !iter || !salt || !hash) return false;
  const got = await pbkdf2(password, unb64(salt), Number(iter));
  const want = unb64(hash);
  if (got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ want[i];
  return diff === 0;
}

export function passwordProblem(pw: string): string | null {
  if (pw.length < 10) return 'Use at least 10 characters.';
  if (pw.length > 200) return 'That password is too long.';
  return null;
}

export type AdminUser = { id: number; email: string; name: string; role: string; sid?: string; totp?: boolean; confirmedUntil?: string | null;
  /** the top-bar bell's list (filled in for page loads only) */ alerts?: { tone: 'red' | 'amber' | 'blue'; title: string; text: string; href?: string; link?: string }[] };

/** How long a typed password counts for the risky actions that ask for it again (see requirePassword). */
export const CONFIRM_MINUTES = 15;

export async function startSession(c: Context<{ Bindings: Env; Variables: any }>, userId: number) {
  const token = randomToken();
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_DAYS * 86400_000);
  // an older session in this same browser is replaced, not left behind
  const old = getCookie(c, SESSION_COOKIE);
  if (old && /^[0-9a-f]{64}$/.test(old)) await c.env.DB.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').bind(await sha256Hex(old)).run();
  // the password was just typed, so risky actions don't ask for it again for a few minutes
  const confirmed = new Date(now.getTime() + CONFIRM_MINUTES * 60_000).toISOString();
  await c.env.DB.prepare('INSERT INTO admin_sessions (token_hash, user_id, expires_at, sid, device, ip, last_seen_at, confirmed_until) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(await sha256Hex(token), userId, expires.toISOString(), randomToken(8), deviceLabel(c.req.header('User-Agent')), clientIp(c.req.raw).slice(0, 64), now.toISOString(), confirmed).run();
  setCookie(c, SESSION_COOKIE, token, { path: '/', secure: true, httpOnly: true, sameSite: 'Strict', expires });
}

export async function currentAdmin(c: Context<{ Bindings: Env; Variables: any }>): Promise<AdminUser | null> {
  const token = getCookie(c, SESSION_COOKIE);
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return null;
  const now = Date.now();
  const hash = await sha256Hex(token);
  const row = await c.env.DB.prepare(
    `SELECT u.id, u.email, u.name, u.role, s.sid, s.last_seen_at, s.confirmed_until, u.totp_on_at FROM admin_sessions s JOIN admin_users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND s.expires_at > ? AND (s.last_seen_at IS NULL OR s.last_seen_at > ?)`,
  ).bind(hash, new Date(now).toISOString(), new Date(now - IDLE_DAYS * 86400_000).toISOString())
    .first<{ id: number; email: string; name: string; role: string; sid: string | null; last_seen_at: string | null; confirmed_until: string | null; totp_on_at: string | null }>();
  if (!row) return null;
  // note when the session was last used (at most every 5 minutes, to keep writes low)
  if (!row.last_seen_at || now - Date.parse(row.last_seen_at) > 5 * 60_000) {
    await c.env.DB.prepare('UPDATE admin_sessions SET last_seen_at = ?, ip = ? WHERE token_hash = ?').bind(new Date(now).toISOString(), clientIp(c.req.raw).slice(0, 64), hash).run();
  }
  return { id: row.id, email: row.email, name: row.name, role: row.role, sid: row.sid ?? undefined, totp: !!row.totp_on_at, confirmedUntil: row.confirmed_until };
}

export async function endSession(c: Context<{ Bindings: Env; Variables: any }>) {
  const token = getCookie(c, SESSION_COOKIE);
  if (token) await c.env.DB.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').bind(await sha256Hex(token)).run();
  deleteCookie(c, SESSION_COOKIE, { path: '/', secure: true });
}

/**
 * Too many failed sign-ins in the last 15 minutes? Counted per email AND address (5), with a higher cap per email
 * alone (25) — so a stranger cannot easily lock the owner out, and one address cannot keep guessing.
 * The attempt being made right now is already recorded, hence ">" rather than ">=".
 */
export async function loginLocked(env: Env, email: string, ip: string): Promise<boolean> {
  const since = new Date(Date.now() - 15 * 60_000).toISOString();
  const row = await env.DB.prepare(
    'SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN ip = ? THEN 1 ELSE 0 END), 0) AS mine FROM login_attempts WHERE email = ? AND ok = 0 AND created_at > ?',
  ).bind(ip, email, since).first<{ n: number; mine: number }>();
  return (row?.mine ?? 0) > 5 || (row?.n ?? 0) > 25;
}

/**
 * What the sign-in records keep for a typed email: the address itself when it belongs to an admin, otherwise only a
 * short fingerprint ("unknown:…"). Someone who types a password into the email box by mistake leaves no trace of it,
 * and repeated guesses at the same unknown address are still counted together.
 */
export async function loginKey(env: Env, email: string): Promise<string> {
  const known = await env.DB.prepare('SELECT 1 FROM admin_users WHERE email = ?').bind(email).first();
  return known ? email : `unknown:${(await sha256Hex(email)).slice(0, 16)}`;
}

/** Records a sign-in attempt as failed; the caller flips it to ok after the password (and code) check out. */
export async function recordLogin(env: Env, email: string, ip: string, ua?: string | null): Promise<number> {
  const row = await env.DB.prepare("INSERT INTO login_attempts (email, ok, ip, device, result) VALUES (?, 0, ?, ?, 'wrong_password') RETURNING id")
    .bind(email, ip, deviceLabel(ua)).first<{ id: number }>();
  return row!.id;
}
export async function loginResult(env: Env, attemptId: number, result: 'ok' | 'wrong_password' | 'locked' | 'code_needed' | 'wrong_code') {
  await env.DB.prepare('UPDATE login_attempts SET ok = ?, result = ? WHERE id = ?').bind(result === 'ok' ? 1 : 0, result, attemptId).run();
}
