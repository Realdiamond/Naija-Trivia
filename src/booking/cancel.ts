// What must happen every time the admin cancels bookings, whichever button was used (Cancel on the booking, or the
// "Also cancel the booking" box when refunding): tell the customer, take the booking out of Google Calendar, and switch
// off the free open-studio codes the booking came with that have not been used yet (a used code stays used).
import type { Env } from '../env';

export function afterCancel(env: Env, bookingIds: number[]): D1PreparedStatement[] {
  return bookingIds.flatMap((id) => [
    env.DB.prepare("INSERT OR IGNORE INTO outbox (kind, dedupe_key, payload) VALUES ('email', ?, ?)").bind(`cancel:${id}`, JSON.stringify({ template: 'booking.cancelled', bookingId: id })),
    env.DB.prepare("INSERT OR IGNORE INTO outbox (kind, dedupe_key, payload) VALUES ('gcal_delete', ?, ?)").bind(`gcal-del:${id}`, JSON.stringify({ bookingId: id })),
    env.DB.prepare("UPDATE gift_cards SET status = 'void' WHERE kind = 'reward' AND reward_source_booking_id = ? AND status = 'active'").bind(id),
  ]);
}
