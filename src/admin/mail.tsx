// Admin → Notifications → Email log (like Amelia's and LatePoint's): every email and calendar update the website
// sends, who it went to, and why one failed, in plain English. "Resend" sends a sent email again, "Try again"
// retries a failed one, "Send now" skips the wait, and "Retry all" catches up after a problem is fixed
// (e.g. a new email password). Nothing is ever deleted, so the history stays complete.
// Also: the email warning on the dashboard and the emails list + "Resend confirmation" on each booking.
import type { Hono } from 'hono';
import type { Env } from '../env';
import type { AdminUser } from '../lib/auth';
import { rateLimited } from '../lib/security';
import { processOutbox } from '../notify/outbox';
import { emailReady, explainError } from '../notify/mailbox';
import { audit } from './crud';
import { Box, ListTable, Pill, Shell, type Column } from './shell';

type Ctx = { Bindings: Env; Variables: { admin: AdminUser } };
const html = (c: any, node: any, status = 200) => c.html('<!doctype html>' + node, status);
const PAGE = '/admin/deliveries';
const PER_PAGE = 25;

const LABELS: Record<string, string> = {
  'booking.confirmed': 'Booking confirmation', 'cohort.confirmed': 'Class booking confirmation', 'service.confirmed': 'Booking confirmation',
  'event.confirmed': 'Event booking confirmation', 'package.confirmed': 'Open studio package receipt', 'gift_card.confirmed': 'Gift card receipt',
  'gift_card.deliver': 'Gift card sent to the recipient', 'booking.cancelled': 'Cancellation', 'booking.rescheduled': 'Booking moved to a new date',
  'booking.reminder': 'Reminder (day before)', 'booking.follow_up': 'Follow-up after the class', 'booking.waitlist_joined': 'Joined the waiting list',
  'booking.waitlist_spot_open': 'Waiting list: a seat opened', 'message.received': 'Website form message (to the studio)', 'admin.alert': 'Notice to the studio',
};
export function describe(kind: string, payload: string): string {
  if (kind === 'gcal_upsert') return 'Google Calendar: add / update';
  if (kind === 'gcal_delete') return 'Google Calendar: remove';
  let p: any = {};
  try { p = JSON.parse(payload); } catch { /* shown as plain "Email" */ }
  return LABELS[String(p.template ?? '')] ?? 'Email';
}

type Row = {
  id: number; kind: string; payload: string; status: string; attempts: number; last_error: string | null; created_at: string; next_attempt_at: string;
  sent_at: string | null; sent_info: string | null; resent_from: number | null; requested_by: string | null;
  cust_name: string | null; cust_email: string | null; booking_id: number | null; tz?: string; back?: string;
};
// who an item is about: its booking's customer, or its order's customer
const ROWS = `SELECT o.id, o.kind, o.payload, o.status, o.attempts, o.last_error, o.created_at, o.next_attempt_at, o.sent_at, o.sent_info, o.resent_from, o.requested_by,
    COALESCE(cb.name, co.name) cust_name, COALESCE(cb.email, co.email) cust_email,
    COALESCE(b.id, (SELECT x.id FROM bookings x WHERE x.order_id = ord.id ORDER BY x.id LIMIT 1)) booking_id
  FROM outbox o
  LEFT JOIN bookings b ON b.id = json_extract(o.payload, '$.bookingId') LEFT JOIN customers cb ON cb.id = b.customer_id
  LEFT JOIN orders ord ON ord.id = json_extract(o.payload, '$.orderId') LEFT JOIN customers co ON co.id = ord.customer_id`;

const stamp = (iso: string | null, tz: string) => {
  if (!iso) return '';
  const d = new Date(iso.endsWith('Z') || iso.includes('+') ? iso : iso.replace(' ', 'T') + 'Z');
  return isNaN(+d) ? iso : new Intl.DateTimeFormat('en-CA', { timeZone: tz, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(d);
};
const sentList = (r: Row): { to: string; subject: string; skipped?: string }[] => { try { return r.sent_info ? JSON.parse(r.sent_info) : []; } catch { return []; } };

const StatusPill = ({ r }: { r: Row }) => {
  if (r.status === 'sent') return r.kind === 'email' && r.sent_info === '[]' ? <Pill tone="grey">Nothing to send</Pill> : <Pill tone="green">Sent</Pill>;
  if (r.status === 'failed') return <Pill tone="red">Failed</Pill>;
  return r.attempts > 0 ? <Pill tone="amber">Retrying</Pill> : <Pill tone="blue">Waiting</Pill>;
};

/** The button for one row; `back` = the page to return to (the log, or a booking). */
const RowAction = ({ r }: { r: Row }) => {
  const to = sentList(r).map((x) => x.to).join(', ') || r.cust_email || 'the same people';
  const btn = (doIt: string, label: string, ask?: string) => (
    <form method="post" action={`${PAGE}/${r.id}`} data-confirm={ask}>
      <input type="hidden" name="do" value={doIt} />{r.back && <input type="hidden" name="back" value={r.back} />}
      <button class="wpa-btn-small">{label}</button>
    </form>
  );
  if (r.status === 'sent') return r.kind === 'email' ? btn('resend', 'Resend', `Send this email again to ${to}?`) : btn('resend', 'Send again');
  if (r.status === 'failed') return btn('retry', 'Try again');
  return btn('now', 'Send now');
};

const Problem = ({ r }: { r: Row }) => {
  const why = explainError(r.last_error);
  if (!why) return null;
  return (
    <div class="wpa-mail-problem">
      <span>{why.text}</span>
      <details><summary>Technical details</summary><code>{r.last_error}</code></details>
    </div>
  );
};

function columns(): Column<Row>[] {
  return [
    { key: 'what', label: 'What', primary: true, render: (r) => (
      <>
        <strong>{describe(r.kind, r.payload)}</strong>
        {r.resent_from && <span class="wpa-muted"> · resend of #{r.resent_from}</span>}
        {r.requested_by && <div class="wpa-muted">Requested by {r.requested_by}</div>}
      </>
    ) },
    { key: 'to', label: 'To', render: (r) => {
      const sent = sentList(r);
      if (r.kind !== 'email') return <span class="wpa-muted">Google Calendar{r.cust_name ? ` — ${r.cust_name}` : ''}</span>;
      if (sent.length) return <>{sent.map((x) => <div>{x.to}{x.skipped && <span class="wpa-muted"> (not sent: {x.skipped})</span>}<div class="wpa-muted">{x.subject}</div></div>)}</>;
      return r.cust_email ? <div>{r.cust_name}<div class="wpa-muted">{r.cust_email}</div></div> : <span class="wpa-muted">The studio</span>;
    } },
    { key: 'booking', label: 'Booking', render: (r) => (r.booking_id ? <a href={`/admin/bookings/${r.booking_id}`}>#{r.booking_id}</a> : '—') },
    { key: 'status', label: 'Status', render: (r) => (
      <>
        <StatusPill r={r} />
        <div class="wpa-muted">
          {r.status === 'sent' ? stamp(r.sent_at ?? r.next_attempt_at, r.tz!) : r.status === 'pending' ? `${r.attempts ? `Try ${r.attempts + 1} · ` : ''}next ${stamp(r.next_attempt_at, r.tz!)}` : `${r.attempts} tries`}
        </div>
        <div class="wpa-muted">Queued {stamp(r.created_at, r.tz!)}</div>
      </>
    ) },
    { key: 'problem', label: 'Problem', render: (r) => (r.status === 'sent' ? '' : <Problem r={r} />) },
    { key: 'action', label: '', width: '110px', render: (r) => <RowAction r={r} /> },
  ];
}

/** Counts for the dashboard warning and the menu badge. */
export async function mailHealth(env: Env) {
  const { results } = await env.DB.prepare(
    "SELECT status, kind, attempts > 0 retrying, COUNT(*) n FROM outbox WHERE status IN ('pending','failed') GROUP BY status, kind, attempts > 0",
  ).all<{ status: string; kind: string; retrying: number; n: number }>();
  const sum = (f: (x: typeof results[number]) => boolean) => results.filter(f).reduce((a, x) => a + x.n, 0);
  const last = await env.DB.prepare("SELECT last_error FROM outbox WHERE status IN ('pending','failed') AND last_error IS NOT NULL ORDER BY id DESC LIMIT 1").first<{ last_error: string }>();
  return {
    ready: await emailReady(env),
    failed: sum((x) => x.status === 'failed'),
    retrying: sum((x) => x.status === 'pending' && !!x.retrying),
    waitingEmails: sum((x) => x.status === 'pending' && x.kind === 'email'),
    reason: explainError(last?.last_error)?.text ?? null,
  };
}
export const problemCount = async (env: Env) => {
  try { const h = await mailHealth(env); return h.failed + h.retrying; } catch { return 0; }
};

/** Shown at the top of the dashboard when emails are not going out. */
export function MailWarning({ h, owner = true }: { h: Awaited<ReturnType<typeof mailHealth>>; owner?: boolean }) {
  if (!h.ready) {
    return (
      <div class={`wpa-notice ${h.waitingEmails ? 'is-error' : 'is-info'}`}><p>
        <strong>Emails are not being sent yet:</strong> the website has no email password.{' '}
        {h.waitingEmails ? `${h.waitingEmails} email${h.waitingEmails === 1 ? ' is' : 's are'} waiting and will go out as soon as it is added. ` : ''}
        {owner ? <><a href="/admin/connections">Add it in Settings → Connections</a>.</> : 'Please tell the owner.'}
      </p></div>
    );
  }
  if (!h.failed && !h.retrying) return null;
  return (
    <div class="wpa-notice is-error"><p>
      <strong>Some emails are not going out.</strong> {h.reason}{' '}
      ({[h.failed ? `${h.failed} failed` : '', h.retrying ? `${h.retrying} retrying` : ''].filter(Boolean).join(', ')}) <a href={`${PAGE}?status=problems`}>Open the email log</a>
    </p></div>
  );
}

/** The emails list on one booking (its own emails and its order's). */
export async function emailsFor(env: Env, bookingId: number, orderId: number | null): Promise<Row[]> {
  const { results } = await env.DB.prepare(`${ROWS} WHERE o.kind = 'email' AND (json_extract(o.payload, '$.bookingId') = ? OR (? IS NOT NULL AND json_extract(o.payload, '$.orderId') = ?)) ORDER BY o.id DESC LIMIT 30`)
    .bind(bookingId, orderId, orderId).all<Row>();
  return results.map((r) => ({ ...r, tz: env.TIMEZONE, back: `/admin/bookings/${bookingId}` }));
}
export function BookingEmails({ rows, bookingId, canConfirm }: { rows: Row[]; bookingId: number; canConfirm: boolean }) {
  const cols = columns().filter((c) => c.key !== 'booking');
  return (
    <Box title="Emails">
      {rows.length === 0 ? <p class="wpa-muted">No emails for this booking yet.</p> : (
        <div class="wpa-table-wrap"><table class="wpa-table wpa-mail-table">
          <thead><tr>{cols.map((c) => <th scope="col">{c.label}</th>)}</tr></thead>
          <tbody>{rows.map((r) => <tr>{cols.map((c) => <td data-label={c.label}>{c.render(r)}</td>)}</tr>)}</tbody>
        </table></div>
      )}
      {canConfirm && (
        <form method="post" action={`/admin/bookings/${bookingId}/resend-confirmation`} data-confirm="Send the booking confirmation to the customer again?">
          <p class="wpa-box-foot"><button class="wpa-btn-secondary">Resend confirmation to the customer</button></p>
        </form>
      )}
    </Box>
  );
}

/** Sends right after the answer is returned (the timer would otherwise pick it up within 5 minutes). */
export function sendSoon(c: any, env: Env, opts?: { ids?: number[]; emailOnly?: boolean; limit?: number }) {
  c.executionCtx.waitUntil(processOutbox(env, opts).catch((e) => console.log(JSON.stringify({ event: 'send_soon_failed', error: String(e).slice(0, 300) }))));
}

const FLASH: Record<string, string> = {
  sending: 'Sending now — refresh in a few seconds to see the result.',
  queued: 'Saved. It will go out as soon as the email password is added (Settings → Connections).',
  all: 'Trying again now. The first emails go out straight away, the rest within a few minutes.',
  none: 'There was nothing to retry.',
  busy: 'Too many resends in a short time. Wait a few minutes and try again.',
};
/** Only our own admin pages may be returned to (never an outside address). */
const safeBack = (v: unknown) => (typeof v === 'string' && /^\/admin\/bookings\/\d{1,10}$/.test(v) ? v : PAGE);
const withFlash = (to: string, k: string) => `${to}${to.includes('?') ? '&' : '?'}mail=${k}`;

export function registerMail(admin: Hono<Ctx>) {
  admin.get('/deliveries', async (c) => {
    const env = c.env;
    const status = String(c.req.query('status') ?? '');
    const q = String(c.req.query('q') ?? '').trim().slice(0, 100);
    const pg = Math.max(1, Number(c.req.query('paged')) || 1);
    const where: string[] = [];
    const args: unknown[] = [];
    if (status === 'pending') where.push("o.status = 'pending'");
    else if (status === 'sent') where.push("o.status = 'sent'");
    else if (status === 'failed') where.push("o.status = 'failed'");
    else if (status === 'problems') where.push("(o.status = 'failed' OR (o.status = 'pending' AND o.attempts > 0))");
    if (q) {
      const like = `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
      where.push("(COALESCE(cb.email, co.email, '') LIKE ? ESCAPE '\\' OR COALESCE(cb.name, co.name, '') LIKE ? ESCAPE '\\' OR COALESCE(o.sent_info, '') LIKE ? ESCAPE '\\')");
      args.push(like, like, like);
    }
    const w = where.length ? ` WHERE ${where.join(' AND ')}` : '';
    const [rows, total, counts, h] = await Promise.all([
      env.DB.prepare(`${ROWS}${w} ORDER BY o.id DESC LIMIT ? OFFSET ?`).bind(...args, PER_PAGE, (pg - 1) * PER_PAGE).all<Row>().then((r) => r.results.map((x) => ({ ...x, tz: env.TIMEZONE }))),
      env.DB.prepare(`SELECT COUNT(*) n FROM (${ROWS}${w})`).bind(...args).first<{ n: number }>().then((r) => r?.n ?? 0),
      env.DB.prepare('SELECT status, COUNT(*) n FROM outbox GROUP BY status').all<{ status: string; n: number }>().then((r) => r.results),
      mailHealth(env),
    ]);
    const n = (k: string) => counts.find((x) => x.status === k)?.n ?? 0;
    const href = (s: string) => `${PAGE}${s ? `?status=${s}` : ''}`;
    const filters = [
      { label: 'All', href: href(''), count: counts.reduce((a, x) => a + x.n, 0), current: !status },
      { label: 'Problems', href: href('problems'), count: h.failed + h.retrying, current: status === 'problems' },
      { label: 'Waiting', href: href('pending'), count: n('pending'), current: status === 'pending' },
      { label: 'Sent', href: href('sent'), count: n('sent'), current: status === 'sent' },
      { label: 'Failed', href: href('failed'), count: n('failed'), current: status === 'failed' },
    ];
    return html(c, (
      <Shell title="Email log" user={c.get('admin')} active="deliveries" flash={FLASH[c.req.query('mail') ?? '']} badges={{ notifications: h.failed + h.retrying }}
        actions={(h.failed + h.retrying) > 0 ? (
          <form method="post" action={`${PAGE}/retry-all`} data-confirm="Try sending every failed and retrying item again now?" style="display:inline">
            <button class="wpa-btn-secondary">Retry all failed ({h.failed + h.retrying})</button>
          </form>
        ) : undefined}>
        <p class="wpa-intro">Every email and Google Calendar update the website sends. A failed item is tried again by itself (about 8 times over 8 hours); after that it stays here under “Failed” until you press “Try again”. Nothing is ever deleted.</p>
        <MailWarning h={h} />
        <ListTable rows={rows} columns={columns()} filters={filters} search={{ name: 'q', value: q, placeholder: 'Search by customer name or email' }}
          total={total} page={pg} perPage={PER_PAGE} baseHref={status ? href(status) : PAGE} empty="Nothing here." />
      </Shell>
    ));
  });

  admin.post('/deliveries/retry-all', async (c) => {
    const env = c.env, who = c.get('admin').email, now = new Date().toISOString();
    const [failed, waiting] = await env.DB.batch([
      env.DB.prepare("UPDATE outbox SET status = 'pending', attempts = 0, next_attempt_at = ?, requested_by = ? WHERE status = 'failed' RETURNING id").bind(now, who),
      env.DB.prepare("UPDATE outbox SET next_attempt_at = ? WHERE status = 'pending' AND attempts > 0 AND next_attempt_at > ? RETURNING id").bind(now, now),
    ]);
    const ids = [...(failed.results ?? []), ...(waiting.results ?? [])].map((r: any) => Number(r.id));
    if (!ids.length) return c.redirect(withFlash(PAGE, 'none'));
    await audit(c, 'retry_all', 'outbox', '', { count: ids.length });
    sendSoon(c, env, { ids: ids.slice(0, 20), limit: 20 }); // the rest go with the timer within 5 minutes
    return c.redirect(withFlash(PAGE, (await emailReady(env)) ? 'all' : 'queued'));
  });

  admin.post('/deliveries/:id{[0-9]+}', async (c) => {
    const env = c.env, id = Number(c.req.param('id')), who = c.get('admin').email, now = new Date().toISOString();
    const b = await c.req.parseBody();
    const back = safeBack(b.back);
    if (await rateLimited(env, `resend:${who}`, 40, 600)) return c.redirect(withFlash(back, 'busy'));
    let target: number | null = null;
    if (b.do === 'resend') {
      // a new row (copy), so the original stays in the history
      const row = await env.DB.prepare(`INSERT INTO outbox (kind, dedupe_key, payload, resent_from, requested_by)
          SELECT kind, ?, payload, id, ? FROM outbox WHERE id = ? AND status = 'sent' RETURNING id`).bind(`resend:${id}:${crypto.randomUUID()}`, who, id).first<{ id: number }>();
      target = row?.id ?? null;
    } else if (b.do === 'retry') {
      const row = await env.DB.prepare("UPDATE outbox SET status = 'pending', attempts = 0, next_attempt_at = ?, requested_by = ? WHERE id = ? AND status = 'failed' RETURNING id").bind(now, who, id).first<{ id: number }>();
      target = row?.id ?? null;
    } else if (b.do === 'now') {
      const row = await env.DB.prepare("UPDATE outbox SET next_attempt_at = ?, requested_by = ? WHERE id = ? AND status = 'pending' RETURNING id").bind(now, who, id).first<{ id: number }>();
      target = row?.id ?? null;
    }
    if (!target) return c.redirect(back);
    await audit(c, String(b.do), 'outbox', id, target !== id ? { new_id: target } : {});
    sendSoon(c, env, { ids: [target] });
    return c.redirect(withFlash(back, (await emailReady(env)) ? 'sending' : 'queued'));
  });

  // "Resend confirmation" on a booking: the customer's confirmation email only (no studio copy).
  admin.post('/bookings/:id{[0-9]+}/resend-confirmation', async (c) => {
    const env = c.env, id = Number(c.req.param('id')), who = c.get('admin').email;
    const back = `/admin/bookings/${id}`;
    if (await rateLimited(env, `resend:${who}`, 40, 600)) return c.redirect(withFlash(back, 'busy'));
    const row = await env.DB.prepare(`INSERT INTO outbox (kind, dedupe_key, payload, requested_by)
        SELECT 'email', ?, json_object('template', 'booking.confirmed', 'bookingId', id, 'customerOnly', json('true')), ? FROM bookings WHERE id = ? AND status IN ('confirmed','attended') RETURNING id`)
      .bind(`resend-confirmation:${id}:${crypto.randomUUID()}`, who, id).first<{ id: number }>();
    if (!row) return c.redirect(back);
    await audit(c, 'resend_confirmation', 'booking', id, { outbox: row.id });
    sendSoon(c, env, { ids: [row.id] });
    return c.redirect(withFlash(back, (await emailReady(env)) ? 'sending' : 'queued'));
  });
}

export const MAIL_FLASH = FLASH;
