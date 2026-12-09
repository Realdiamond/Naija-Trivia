// What must happen every time the admin cancels bookings, whichever button was used (Cancel on the booking, or the
// "Also cancel the booking" box when refunding): tell the customer, take the booking out of Google Calendar, and switch
// off the free open-studio codes the booking came with that have not been used yet (a used code stays used).
// For 6-week classes the admin also chooses whether free Open Studio sessions already booked with those codes are
// cancelled too (ticked by default); the cancel page and the refund page list them first.
import type { Env } from '../env';
import { todayIn } from '../lib/format';

export function afterCancel(env: Env, bookingIds: number[]): D1PreparedStatement[] {
  return bookingIds.flatMap((id) => [
    // keys use the booking's permanent code (public_id): numbers can come back after a record is deleted, codes never do
    env.DB.prepare("INSERT OR IGNORE INTO outbox (kind, dedupe_key, payload) SELECT 'email', 'cancel:' || public_id, ? FROM bookings WHERE id = ?").bind(JSON.stringify({ template: 'booking.cancelled', bookingId: id }), id),
    env.DB.prepare("INSERT OR IGNORE INTO outbox (kind, dedupe_key, payload) SELECT 'gcal_delete', 'gcal-del:' || public_id, ? FROM bookings WHERE id = ?").bind(JSON.stringify({ bookingId: id }), id),
    env.DB.prepare("UPDATE gift_cards SET status = 'void' WHERE kind = 'reward' AND reward_source_booking_id = ? AND status = 'active'").bind(id),
  ]);
}

export type FreeSession = { id: number; date: string; start_time: string; end_time: string; what: string };
export type CodeState = { codes: number; unused: number; sessions: FreeSession[] };

const marks = (ids: number[]) => ids.map(() => '?').join(',');

/** The free codes these bookings gave: how many, how many are still unused, and the sessions booked with them that are
 * still on and not in the past. Empty for bookings that gave no codes (every class except the 6-week ones). */
export async function codeState(env: Env, bookingIds: number[]): Promise<CodeState> {
  if (!bookingIds.length) return { codes: 0, unused: 0, sessions: [] };
  const n = await env.DB.prepare(
    `SELECT COUNT(*) codes, COALESCE(SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END), 0) unused
       FROM gift_cards WHERE kind = 'reward' AND reward_source_booking_id IN (${marks(bookingIds)})`,
  ).bind(...bookingIds).first<{ codes: number; unused: number }>();
  if (!n?.codes) return { codes: 0, unused: 0, sessions: [] };
  const { results } = await env.DB.prepare(
    `SELECT s.id, s.date, s.start_time, s.end_time, COALESCE(sv.name, 'Open Studio') what
       FROM bookings s JOIN orders o ON o.id = s.order_id JOIN gift_cards g ON g.id = o.gift_card_id LEFT JOIN services sv ON sv.id = s.service_id
      WHERE g.kind = 'reward' AND g.reward_source_booking_id IN (${marks(bookingIds)})
        AND s.status IN ('confirmed','held') AND s.date >= ? ORDER BY s.date, s.start_time`,
  ).bind(...bookingIds, todayIn(env.TIMEZONE)).all<FreeSession>();
  return { codes: Number(n.codes), unused: Number(n.unused), sessions: results };
}

/** Cancels the free sessions the admin chose to cancel (only ones still on), with the same follow-up as any cancellation. */
export async function cancelFreeSessions(env: Env, sessionIds: number[]): Promise<number[]> {
  if (!sessionIds.length) return [];
  const { results } = await env.DB.prepare(
    `UPDATE bookings SET status = 'cancelled', cancelled_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id IN (${marks(sessionIds)}) AND status IN ('confirmed','held') RETURNING id`,
  ).bind(...sessionIds).all<{ id: number }>();
  const ids = results.map((r) => r.id);
  if (ids.length) await env.DB.batch(afterCancel(env, ids));
  return ids;
}
