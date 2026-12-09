// Apple Pay domain check. Apple only shows Apple Pay on a website that proves it belongs to the Square account:
// Square gives the studio a small text file, and the website must show it at
// /.well-known/apple-developer-merchantid-domain-association. The studio owner uploads that file on
// Admin → Settings → Connections; it is stored in the settings table and served as plain text.
// The file is public by design (Apple reads it), so it is not a secret; changing it still needs the owner's password.
import type { Env } from '../env';

export const APPLE_PAY_PATH = '/.well-known/apple-developer-merchantid-domain-association';
const KEY = 'apple_pay_domain';
export type ApplePayFile = { file: string; by: string; at: string };

/** Checks an uploaded file and returns its text, or an error the owner can act on. */
export function checkApplePayFile(raw: string): { ok: true; file: string } | { ok: false; error: string } {
  const file = raw.replace(/^﻿/, '');
  if (!file.trim()) return { ok: false, error: 'The file is empty. Download it again from Square and upload it here.' };
  if (file.length > 20000) return { ok: false, error: 'This file is too big to be the Apple Pay file. Upload the file named apple-developer-merchantid-domain-association.' };
  // Apple's file is plain text (letters and numbers). Anything else is the wrong file — and is never served.
  if (!/^[\x20-\x7E\r\n\t]+$/.test(file) || /[<>]/.test(file)) return { ok: false, error: 'This doesn’t look like the Apple Pay file. Upload the file named apple-developer-merchantid-domain-association, exactly as Square gave it.' };
  if (file.trim().length < 32) return { ok: false, error: 'This file is too short to be the Apple Pay file.' };
  return { ok: true, file };
}

export async function applePayFile(env: Env): Promise<ApplePayFile | null> {
  const row = await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind(KEY).first<{ value: string }>();
  if (!row) return null;
  try { const v = JSON.parse(row.value) as ApplePayFile; return v && typeof v.file === 'string' && v.file ? v : null; } catch { return null; }
}

export async function saveApplePayFile(env: Env, file: string, by: string) {
  const value = JSON.stringify({ file, by, at: new Date().toISOString() } satisfies ApplePayFile);
  await env.DB.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ','now')").bind(KEY, value).run();
}

export async function clearApplePayFile(env: Env) {
  await env.DB.prepare('DELETE FROM settings WHERE key = ?').bind(KEY).run();
}
