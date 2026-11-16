// Google Calendar via a service account (the studio shares its calendar with the service account's email).
// The private key is a Worker secret (GOOGLE_SA_KEY); access tokens are short-lived and never stored.
import type { Env } from '../env';

export const gcalReady = (env: Env) => !!(env.GOOGLE_SA_EMAIL && env.GOOGLE_SA_KEY && env.GCAL_ID);

const b64url = (b: ArrayBuffer | Uint8Array | string) => {
  const bytes = typeof b === 'string' ? new TextEncoder().encode(b) : new Uint8Array(b);
  let s = ''; for (const x of bytes) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

let cached: { token: string; exp: number } | null = null;

async function accessToken(env: Env): Promise<string> {
  if (cached && cached.exp > Date.now() + 60_000) return cached.token;
  const pem = env.GOOGLE_SA_KEY!.replace(/\\n/g, '\n').replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), (ch) => ch.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(JSON.stringify({
    iss: env.GOOGLE_SA_EMAIL, scope: 'https://www.googleapis.com/auth/calendar.events', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
  }))}`;
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned));
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${b64url(sig)}` }),
    signal: AbortSignal.timeout(10_000),
  });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok || !json.access_token) throw new Error(`google token ${res.status} ${json.error ?? ''}`);
  cached = { token: json.access_token, exp: Date.now() + Number(json.expires_in ?? 3600) * 1000 };
  return cached.token;
}

export type CalEvent = { summary: string; description: string; location: string; date: string; start: string; end: string; tz: string; weeks?: number; privateKey: string };

const cal = (env: Env) => `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(env.GCAL_ID!)}/events`;

/** Creates or updates the event (found by our private key, so retries never create duplicates). Returns the Google event id. */
export async function upsertEvent(env: Env, ev: CalEvent, existingId: string | null): Promise<string> {
  const token = await accessToken(env);
  const body = {
    summary: ev.summary, description: ev.description, location: ev.location,
    start: { dateTime: `${ev.date}T${ev.start}:00`, timeZone: ev.tz }, end: { dateTime: `${ev.date}T${ev.end}:00`, timeZone: ev.tz },
    ...(ev.weeks && ev.weeks > 1 ? { recurrence: [`RRULE:FREQ=WEEKLY;COUNT=${ev.weeks}`] } : {}),
    extendedProperties: { private: { pbt: ev.privateKey } },
  };
  let id = existingId;
  if (!id) {
    const found = await fetch(`${cal(env)}?privateExtendedProperty=${encodeURIComponent(`pbt=${ev.privateKey}`)}&maxResults=1`, { headers: { Authorization: `Bearer ${token}` } });
    const fj: any = await found.json().catch(() => ({}));
    id = fj.items?.[0]?.id ?? null;
  }
  const res = await fetch(id ? `${cal(env)}/${encodeURIComponent(id)}` : cal(env), {
    method: id ? 'PUT' : 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000),
  });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`google calendar ${res.status} ${json.error?.message ?? ''}`.slice(0, 200));
  return json.id;
}

export async function deleteEvent(env: Env, id: string): Promise<void> {
  const token = await accessToken(env);
  const res = await fetch(`${cal(env)}/${encodeURIComponent(id)}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) });
  if (!res.ok && res.status !== 404 && res.status !== 410) throw new Error(`google calendar delete ${res.status}`);
}
