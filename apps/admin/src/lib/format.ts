/**
 * How the console shows times and events. WAT everywhere, UTC on hover (doc 18 §17); the
 * timeline reads like the User 360 mockup: "Q1 correct in 2.1 s · +186".
 */
import type { AdminTimelineEvent } from '@sheyyousabi/shared-types';

const WAT = 'Africa/Lagos';

export function watDateTime(iso: string | null): string {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: WAT,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

/**
 * A day, the one way the console writes dates (UX audit L51): "5 Nov 2026", as in watDateTime.
 * Takes a WAT calendar date ('2026-11-05') or a moment (an ISO time, shown on its WAT day).
 * `weekday` puts "Thu" in front; `year: false` drops the year, for chart axes.
 */
export function watDay(
  value: string | null,
  { weekday = false, year = true }: { weekday?: boolean; year?: boolean } = {},
): string {
  if (!value) return '—';
  const at = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00+01:00`) : new Date(value);
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: WAT,
    ...(weekday ? { weekday: 'short' as const } : {}),
    day: 'numeric',
    month: 'short',
    ...(year ? { year: 'numeric' as const } : {}),
  }).format(at);
}

export function watTime(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: WAT,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(new Date(iso));
}

// Shared with the Staff tab in the app (step 2.9a).
export { describeEvent, duration } from '@sheyyousabi/shared-types';

export interface SessionGroup {
  sessionId: string;
  platform: string;
  appVersion: string;
  start: string;
  end: string;
  /** Oldest first, as the session happened. */
  events: AdminTimelineEvent[];
}

/** Events (newest first, as the API sends them) into sessions, newest session first. */
export function groupSessions(events: readonly AdminTimelineEvent[]): SessionGroup[] {
  const groups: SessionGroup[] = [];
  for (const event of events) {
    const last = groups.at(-1);
    // Server events can lack a session; they join the session around them.
    if (last && (event.session_id === last.sessionId || !event.session_id)) {
      last.events.unshift(event);
      last.start = event.ts;
      continue;
    }
    groups.push({
      sessionId: event.session_id,
      platform: event.platform,
      appVersion: event.app_version,
      start: event.ts,
      end: event.ts,
      events: [event],
    });
  }
  return groups;
}
