// Admin (owner only): who can sign in, and the launch-day import of customers, bookings and gift cards.
import type { Hono } from 'hono';
import type { Env } from '../env';
import { randomToken, sha256Hex, type AdminUser } from '../lib/auth';
import { addDays, addMinutes, formatDate, formatTime, money, todayIn } from '../lib/format';
import { isEmail } from '../notify/mime';
import { audit } from './crud';
import { securityAlert } from '../lib/watch';
import { requirePassword } from './security';
import { mapHeaders, norm, parseCsv, parseDate, parseMoney, parseTime } from './import';
import { Pill, Shell } from './shell';

type Ctx = { Bindings: Env; Variables: { admin: AdminUser } };
const html = (c: any, node: any, status = 200) => c.html('<!doctype html>' + node, status);
const ownerOnly = (c: any) => (c.get('admin').role === 'owner' ? null : html(c, (
  <Shell title="Owner only" user={c.get('admin')} active="dashboard"><div class="wpa-notice is-error"><p>Only the studio owner can open this page.</p></div></Shell>
), 403));

export function registerLaunch(admin: Hono<Ctx>) {
  // ================================================================ admin users
  type U = { id: number; email: string; name: string; role: string; created_at: string; last: string | null; totp_on_at: string | null; devices: number; staff_id: number | null };
  async function usersPage(c: any, opts: { error?: string; link?: { url: string; email: string; reset: boolean }; flash?: string } = {}, status = 200) {
    const users = (await c.env.DB.prepare(
      `SELECT u.id, u.email, u.name, u.role, u.created_at, u.totp_on_at, u.staff_id,
         (SELECT MAX(created_at) FROM login_attempts l WHERE l.email = u.email AND l.ok = 1) last,
         (SELECT COUNT(*) FROM admin_sessions s WHERE s.user_id = u.id AND s.expires_at > ?) devices
       FROM admin_users u ORDER BY u.role, u.name`,
    ).bind(new Date().toISOString()).all()).results as U[];
    const staffList = (await c.env.DB.prepare('SELECT id, name FROM staff WHERE active = 1 ORDER BY name').all()).results as { id: number; name: string }[];
    const me = c.get('admin').id;
    const day = (iso: string | null) => (iso ? formatDate(iso.slice(0, 10), { month: 'short', day: 'numeric', year: 'numeric' }) : 'Never');
    return html(c, (
      <Shell title="Admin users" user={c.get('admin')} active="users" flash={opts.flash}>
        {opts.error && <div class="wpa-notice is-error"><p>{opts.error}</p></div>}
        {opts.link && (
          <div class="wpa-notice is-success">
            <p><strong>{opts.link.reset ? 'Password reset link' : 'Invitation link'} for {opts.link.email}</strong> — send it to them yourself (email or text). It works once and expires in 7 days. It is only shown this one time.</p>
            <p class="wpa-copy"><code>{opts.link.url}</code> <button type="button" class="wpa-btn-small" data-copy={opts.link.url}>Copy</button></p>
          </div>
        )}
        {users.some((u) => !u.totp_on_at) && <div class="wpa-notice is-warning"><p><strong>Recommended:</strong> everyone should switch on 2-step login (Settings → Your account), so a stolen password alone cannot open the admin. The table shows who has.</p></div>}
        <p class="wpa-intro">People who can sign in to this admin. <strong>Owners</strong> can do everything. <strong>Staff</strong> can manage bookings, classes, customers and website content, but cannot see payments or takings, refund, change settings, import data or manage users.</p>
        <div class="wpa-table-wrap"><table class="wpa-table">
          <thead><tr><th class="primary">Name</th><th>Email</th><th>Role</th><th>Teaches as</th><th>2-step login</th><th>Last sign-in</th><th>Signed in on</th></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr>
                <td class="primary" data-label="Name"><strong>{u.name}</strong>{u.id === me && ' (you)'}
                  <div class="row-actions">
                    <form method="post" action={`/admin/users/${u.id}/reset`} data-confirm={`Create a password reset link for ${u.name}? Their current password keeps working until they use the link.`}><button class="link-plain">Reset password</button></form>
                    {u.id !== me && <> | <form method="post" action={`/admin/users/${u.id}/role`}><button class="link-plain">{u.role === 'owner' ? 'Make staff' : 'Make owner'}</button></form></>}
                    {u.devices > 0 && u.id !== me && <> | <form method="post" action={`/admin/users/${u.id}/signout`} data-confirm={`Sign ${u.name} out on every device?`}><button class="link-plain">Sign out everywhere</button></form></>}
                    {u.totp_on_at && u.id !== me && <> | <form method="post" action={`/admin/users/${u.id}/2fa-off`} data-confirm={`Turn off 2-step login for ${u.name} (for example, they lost their phone)? They will be signed out and should set it up again.`}><button class="link-plain">Turn off 2-step login</button></form></>}
                    {u.id !== me && <> | <form method="post" action={`/admin/users/${u.id}/remove`} data-confirm={`Remove ${u.name}? They will be signed out and can no longer log in.`}><button class="link-delete">Remove</button></form></>}
                  </div>
                </td>
                <td data-label="Email">{u.email}</td>
                <td data-label="Role"><Pill tone={u.role === 'owner' ? 'green' : 'blue'}>{u.role === 'owner' ? 'Owner' : 'Staff'}</Pill></td>
                <td data-label="Teaches as">
                  <form method="post" action={`/admin/users/${u.id}/staff`} class="wpa-inline-form" data-staff-link>
                    <select name="staff_id" aria-label={`Staff profile for ${u.name}`}><option value="">— Not linked —</option>{staffList.map((s) => <option value={s.id} selected={u.staff_id === s.id}>{s.name}</option>)}</select>
                    <button class="wpa-btn-small">Save</button>
                  </form>
                </td>
                <td data-label="2-step login">{u.totp_on_at ? <Pill tone="green">On</Pill> : <Pill tone="amber">Off</Pill>}</td>
                <td data-label="Last sign-in">{day(u.last)}</td>
                <td data-label="Signed in on">{u.devices === 1 ? '1 device' : `${u.devices} devices`}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
        <h2 class="wpa-h2">Add a user</h2>
        <form method="post" action="/admin/users/invite" class="wpa-edit-main">
          <div class="wpa-box"><div class="wpa-box-in"><table class="wpa-form-table"><tbody>
            <tr><th><label for="un">Name *</label></th><td><input id="un" name="name" maxlength={80} required /></td></tr>
            <tr><th><label for="ue">Email *</label></th><td><input id="ue" type="email" name="email" maxlength={254} required /></td></tr>
            <tr><th><label for="ur">Role</label></th><td><select id="ur" name="role"><option value="staff">Staff</option><option value="owner">Owner</option></select></td></tr>
          </tbody></table></div></div>
          <p><button class="wpa-btn-primary">Create invitation link</button></p>
        </form>
      </Shell>
    ), status);
  }
  async function setupLink(c: any, email: string, name: string, role: string) {
    const token = randomToken();
    await c.env.DB.batch([
      c.env.DB.prepare('DELETE FROM admin_setup_tokens WHERE email = ? AND used_at IS NULL').bind(email), // only the newest link works
      c.env.DB.prepare('INSERT INTO admin_setup_tokens (token_hash, email, name, role, expires_at) VALUES (?, ?, ?, ?, ?)').bind(await sha256Hex(token), email, name, role, new Date(Date.now() + 7 * 86400_000).toISOString()),
    ]);
    return `${new URL(c.req.url).origin}/admin/setup#${token}`;
  }
  const owners = async (env: Env) => (await env.DB.prepare("SELECT COUNT(*) n FROM admin_users WHERE role = 'owner'").first<{ n: number }>())?.n ?? 0;
  const userById = (env: Env, id: number) => env.DB.prepare('SELECT id, email, name, role FROM admin_users WHERE id = ?').bind(id).first<{ id: number; email: string; name: string; role: string }>();

  admin.get('/users', async (c) => ownerOnly(c) ?? (await requirePassword(c, '/admin/users')) ?? usersPage(c, { flash: c.req.query('done') ? 'Saved.' : undefined }));
  admin.post('/users/invite', async (c) => {
    const no = ownerOnly(c); if (no) return no;
    const need = await requirePassword(c, '/admin/users'); if (need) return need;
    const f = await c.req.parseBody();
    const name = String(f.name ?? '').trim().slice(0, 80);
    const email = String(f.email ?? '').trim().toLowerCase();
    const role = f.role === 'owner' ? 'owner' : 'staff';
    if (!name || !isEmail(email)) return usersPage(c, { error: 'Enter a name and a valid email address.' }, 400);
    if (await c.env.DB.prepare('SELECT 1 FROM admin_users WHERE email = ?').bind(email).first()) return usersPage(c, { error: 'That person already has an account. Use “Reset password” instead.' }, 400);
    const url = await setupLink(c, email, name, role);
    await audit(c, 'invite', 'admin_user', email, { role });
    await securityAlert(c.env, 'owners', `New admin invitation for ${email}`, `${c.get('admin').name} (${c.get('admin').email}) created an invitation link for ${name} (${email}) as ${role}. If this was not expected, remove that user in Settings → Admin users.`);
    return usersPage(c, { link: { url, email, reset: false } });
  });
  admin.post('/users/:id{[0-9]+}/reset', async (c) => {
    const no = ownerOnly(c); if (no) return no;
    const need = await requirePassword(c, '/admin/users'); if (need) return need;
    const u = await userById(c.env, Number(c.req.param('id')));
    if (!u) return c.redirect('/admin/users');
    const url = await setupLink(c, u.email, u.name, u.role);
    await audit(c, 'reset_link', 'admin_user', u.email, {});
    await securityAlert(c.env, 'owners', `Password reset link made for ${u.email}`, `${c.get('admin').name} (${c.get('admin').email}) created a password reset link for ${u.name} (${u.email}).`);
    return usersPage(c, { link: { url, email: u.email, reset: true } });
  });
  admin.post('/users/:id{[0-9]+}/role', async (c) => {
    const no = ownerOnly(c); if (no) return no;
    const need = await requirePassword(c, '/admin/users'); if (need) return need;
    const u = await userById(c.env, Number(c.req.param('id')));
    if (!u || u.id === c.get('admin').id) return c.redirect('/admin/users');
    const role = u.role === 'owner' ? 'staff' : 'owner';
    if (role === 'staff' && (await owners(c.env)) <= 1) return usersPage(c, { error: 'There must always be at least one owner.' }, 400);
    await c.env.DB.prepare('UPDATE admin_users SET role = ? WHERE id = ?').bind(role, u.id).run();
    await audit(c, 'role', 'admin_user', u.email, { role });
    await securityAlert(c.env, 'owners', `${u.email} is now ${role === 'owner' ? 'an owner' : 'staff'}`, `${c.get('admin').name} (${c.get('admin').email}) changed ${u.name} (${u.email}) to ${role === 'owner' ? 'owner (can do everything, including refunds and users)' : 'staff'}.`);
    return c.redirect('/admin/users?done=1');
  });
  // Which staff profile a login belongs to (used for "employees manage their own days off").
  admin.post('/users/:id{[0-9]+}/staff', async (c) => {
    const no = ownerOnly(c); if (no) return no;
    const need = await requirePassword(c, '/admin/users'); if (need) return need;
    const u = await userById(c.env, Number(c.req.param('id')));
    if (!u) return c.redirect('/admin/users');
    const raw = String((await c.req.parseBody()).staff_id ?? '');
    const staffId = /^[0-9]+$/.test(raw) ? Number(raw) : null;
    if (staffId != null && !(await c.env.DB.prepare('SELECT 1 FROM staff WHERE id = ? AND active = 1').bind(staffId).first())) return usersPage(c, { error: 'Choose a staff member from the list.' }, 400);
    if (staffId != null && (await c.env.DB.prepare('SELECT 1 FROM admin_users WHERE staff_id = ? AND id <> ?').bind(staffId, u.id).first())) return usersPage(c, { error: 'Another login is already linked to that staff member.' }, 400);
    await c.env.DB.prepare('UPDATE admin_users SET staff_id = ? WHERE id = ?').bind(staffId, u.id).run();
    await audit(c, 'staff_link', 'admin_user', u.email, { staff_id: staffId });
    return c.redirect('/admin/users?done=1');
  });
  admin.post('/users/:id{[0-9]+}/remove', async (c) => {
    const no = ownerOnly(c); if (no) return no;
    const need = await requirePassword(c, '/admin/users'); if (need) return need;
    const u = await userById(c.env, Number(c.req.param('id')));
    if (!u || u.id === c.get('admin').id) return c.redirect('/admin/users');
    if (u.role === 'owner' && (await owners(c.env)) <= 1) return usersPage(c, { error: 'There must always be at least one owner.' }, 400);
    await c.env.DB.batch([
      c.env.DB.prepare('DELETE FROM admin_sessions WHERE user_id = ?').bind(u.id),
      c.env.DB.prepare('DELETE FROM admin_setup_tokens WHERE email = ?').bind(u.email),
      c.env.DB.prepare('DELETE FROM admin_users WHERE id = ?').bind(u.id),
    ]);
    await audit(c, 'remove', 'admin_user', u.email, {});
    await securityAlert(c.env, 'owners', `${u.email} was removed from the admin`, `${c.get('admin').name} (${c.get('admin').email}) removed ${u.name} (${u.email}). They were signed out and can no longer sign in.`);
    return c.redirect('/admin/users?done=1');
  });

  // ================================================================ launch import
  type Kind = 'customers' | 'bookings' | 'gift-cards';
  const KINDS: Record<Kind, { title: string; columns: string; note: string }> = {
    customers: { title: 'Customers', columns: 'Name (or First name + Last name), Email, Phone', note: 'People already in the list are left as they are.' },
    bookings: {
      title: 'Upcoming bookings', columns: 'Customer name, Customer email, Phone, Service (the class name), Date (with or without the time), Time, Persons, Status',
      note: 'Each row is matched to a class start date or service by name and date. Cancelled and past rows are skipped. No emails are sent for imported bookings (reminders still go out the day before). A 6-week class exported as six rows becomes one booking.',
    },
    'gift-cards': { title: 'Gift cards & codes', columns: 'Code, Balance, Recipient email, Recipient name, Expires — and for free studio codes a Session column (morning or evening)', note: 'Codes already in the list are skipped. Cards with no balance left are skipped.' },
  };
  type Line = { n: number; ok: boolean; text: string; warn?: string };
  type Plan = { lines: Line[]; run: () => Promise<void>; error?: string };
  const MAX_BYTES = 1_000_000;
  const MAX_ROWS = 5000;

  async function plan(env: Env, kind: Kind, text: string): Promise<Plan> {
    const rows = parseCsv(text);
    if (rows.length < 2) return { lines: [], run: async () => {}, error: 'That file has no rows. The first row must be the column names.' };
    if (rows.length - 1 > MAX_ROWS) return { lines: [], run: async () => {}, error: `That is more than ${MAX_ROWS} rows. Please split the file.` };
    const [header, ...body] = rows;
    const lines: Line[] = [];
    const stmts: D1PreparedStatement[] = [];
    const col = (r: string[], i: number) => (i >= 0 ? (r[i] ?? '').trim() : '');
    const person = (r: string[], m: { name: number; first: number; last: number }) => (col(r, m.name) || `${col(r, m.first)} ${col(r, m.last)}`).replace(/\s+/g, ' ').trim().slice(0, 120);
    const need = (m: Record<string, number>, keys: string[], labels: string[]) => keys.map((k, i) => (m[k] < 0 ? labels[i] : '')).filter(Boolean);

    if (kind === 'customers') {
      const m = mapHeaders(header, { name: ['name', 'full name', 'customer', 'customer name', 'customers'], first: ['first name', 'firstname'], last: ['last name', 'lastname'], email: ['email', 'e-mail', 'customer email', 'email address'], phone: ['phone', 'customer phone', 'phone number', 'mobile'] });
      if (m.email < 0 || (m.name < 0 && m.first < 0)) return { lines, run: async () => {}, error: 'The file needs an Email column and a Name column (or First name and Last name).' };
      const have = new Set((await env.DB.prepare('SELECT email FROM customers').all<{ email: string }>()).results.map((x) => x.email.toLowerCase()));
      body.forEach((r, i) => {
        const email = col(r, m.email).toLowerCase(); const name = person(r, m);
        if (!isEmail(email)) return lines.push({ n: i + 2, ok: false, text: `“${col(r, m.email)}” is not a valid email` });
        if (!name) return lines.push({ n: i + 2, ok: false, text: `${email}: no name` });
        if (have.has(email)) return lines.push({ n: i + 2, ok: false, text: `${email} is already a customer` });
        have.add(email);
        stmts.push(env.DB.prepare('INSERT INTO customers (name, email, phone) VALUES (?, ?, ?) ON CONFLICT(email) DO NOTHING').bind(name, email, col(r, m.phone).slice(0, 40) || null));
        lines.push({ n: i + 2, ok: true, text: `${name} — ${email}` });
      });
    } else if (kind === 'gift-cards') {
      const m = mapHeaders(header, { code: ['code', 'gift card code', 'coupon code', 'card number', 'gift card', 'number'], balance: ['balance', 'remaining', 'remaining balance', 'amount left', 'current balance'], initial: ['amount', 'initial', 'initial amount', 'value', 'original amount'],
        email: ['recipient email', 'email', 'customer email', 'to'], name: ['recipient name', 'recipient', 'name', 'customer name'], expires: ['expires', 'expiry', 'expiry date', 'expiration', 'expiration date', 'valid until'], session: ['session', 'time of day', 'type'] });
      if (m.code < 0) return { lines, run: async () => {}, error: 'The file needs a Code column.' };
      const have = new Set([...(await env.DB.prepare('SELECT code FROM gift_cards').all<{ code: string }>()).results, ...(await env.DB.prepare('SELECT code FROM coupons').all<{ code: string }>()).results].map((x) => x.code.toUpperCase()));
      body.forEach((r, i) => {
        const code = col(r, m.code).toUpperCase().replace(/\s+/g, '');
        if (!/^[A-Z0-9-]{3,32}$/.test(code)) return lines.push({ n: i + 2, ok: false, text: `“${col(r, m.code)}”: codes may only use letters, numbers and dashes (3–32 characters)` });
        if (have.has(code)) return lines.push({ n: i + 2, ok: false, text: `${code} already exists` });
        const exp = col(r, m.expires) ? parseDate(col(r, m.expires)) : null;
        if (col(r, m.expires) && !exp) return lines.push({ n: i + 2, ok: false, text: `${code}: can’t read the expiry date “${col(r, m.expires)}”` });
        const session = norm(col(r, m.session));
        const email = col(r, m.email).toLowerCase();
        const warn = code.replace(/-/g, '').length < 8 ? 'Short code — easier to guess. Consider replacing it with a new card.' : undefined;
        have.add(code);
        if (session === 'morning' || session === 'evening') {
          stmts.push(env.DB.prepare("INSERT OR IGNORE INTO gift_cards (code, kind, reward_time_of_day, expires_at, recipient_email) VALUES (?, 'reward', ?, ?, ?)").bind(code, session, exp ? `${exp}T23:59:59Z` : null, isEmail(email) ? email : null));
          return lines.push({ n: i + 2, ok: true, text: `${code} — free ${session} studio session${exp ? `, expires ${exp}` : ''}`, warn });
        }
        const bal = parseMoney(col(r, m.balance) || col(r, m.initial));
        if (bal == null) return lines.push({ n: i + 2, ok: false, text: `${code}: can’t read the balance` });
        if (bal <= 0) return lines.push({ n: i + 2, ok: false, text: `${code}: no balance left` });
        if (bal > 500_000) return lines.push({ n: i + 2, ok: false, text: `${code}: balance over $5,000 — please check` });
        const initial = Math.max(bal, parseMoney(col(r, m.initial)) ?? bal);
        stmts.push(env.DB.prepare("INSERT OR IGNORE INTO gift_cards (code, kind, initial_cents, balance_cents, recipient_name, recipient_email, expires_at) VALUES (?, 'purchased', ?, ?, ?, ?, ?)")
          .bind(code, initial, bal, col(r, m.name).slice(0, 80) || null, isEmail(email) ? email : null, exp ? `${exp}T23:59:59Z` : null));
        lines.push({ n: i + 2, ok: true, text: `${code} — ${money(bal)}${exp ? `, expires ${exp}` : ''}`, warn });
      });
    } else {
      const m = mapHeaders(header, { name: ['customer name', 'customer', 'customers', 'name', 'full name', 'attendee'], first: ['first name', 'customer first name', 'firstname'], last: ['last name', 'customer last name', 'lastname'],
        email: ['customer email', 'email', 'e-mail', 'email address'], phone: ['customer phone', 'phone', 'phone number'], service: ['service', 'class', 'service name', 'event', 'event name', 'what'],
        date: ['date', 'start time', 'start date', 'appointment date', 'start', 'appointment start', 'date and time', 'start date & time'], time: ['time', 'start hour', 'appointment time'], seats: ['persons', 'people', 'seats', 'number of persons', 'spots', 'tickets', 'attendees'], status: ['status', 'booking status', 'appointment status'] });
      const missing = need(m as any, ['email', 'service', 'date'], ['Customer email', 'Service', 'Date']);
      if (missing.length || (m.name < 0 && m.first < 0)) return { lines, run: async () => {}, error: `The file is missing: ${[...missing, ...(m.name < 0 && m.first < 0 ? ['Customer name'] : [])].join(', ')}.` };
      const today = todayIn(env.TIMEZONE);
      const services = (await env.DB.prepare('SELECT id, name, duration_minutes d FROM services').all<{ id: number; name: string; d: number }>()).results;
      const events = (await env.DB.prepare('SELECT id, name, duration_minutes d, capacity FROM events').all<{ id: number; name: string; d: number; capacity: number }>()).results;
      const cohorts = (await env.DB.prepare(
        `SELECT c.id, c.service_id, c.start_date, c.start_time, c.weeks, c.capacity, s.duration_minutes d,
                COALESCE((SELECT SUM(seats) FROM bookings b WHERE b.cohort_id = c.id AND b.status IN ('held','confirmed','attended')), 0) booked
           FROM cohorts c JOIN services s ON s.id = c.service_id WHERE c.status <> 'cancelled'`).all<{ id: number; service_id: number; start_date: string; start_time: string; weeks: number; capacity: number; d: number; booked: number }>()).results;
      const existing = new Set((await env.DB.prepare(
        `SELECT lower(cu.email) || '|' || COALESCE(b.cohort_id, '') || '|' || COALESCE(b.service_id, '') || '|' || COALESCE(o.event_id, '') || '|' || b.date || '|' || b.start_time k
           FROM bookings b JOIN customers cu ON cu.id = b.customer_id LEFT JOIN event_occurrences o ON o.id = b.event_occurrence_id WHERE b.status IN ('held','confirmed','attended')`).all<{ k: string }>()).results.map((x) => x.k));
      const match = <T extends { name: string }>(list: T[], raw: string): T | null => {
        const n = norm(raw); if (!n) return null;
        const exact = list.filter((x) => norm(x.name) === n);
        if (exact.length === 1) return exact[0];
        const loose = list.filter((x) => norm(x.name).includes(n) || n.includes(norm(x.name)));
        return loose.length === 1 ? loose[0] : null;
      };
      const seenCustomers = new Set<string>();
      body.forEach((r, i) => {
        const n = i + 2;
        const email = col(r, m.email).toLowerCase(); const name = person(r, m); const what = col(r, m.service);
        const status = norm(col(r, m.status));
        if (/cancel|reject|noshow|pending|waiting/.test(status)) return lines.push({ n, ok: false, text: `${name || email}: status “${col(r, m.status)}” — skipped` });
        if (!isEmail(email) || !name) return lines.push({ n, ok: false, text: `Row needs a customer name and a valid email (got “${col(r, m.email)}”)` });
        const date = parseDate(col(r, m.date));
        if (!date) return lines.push({ n, ok: false, text: `${name}: can’t read the date “${col(r, m.date)}”` });
        const time = parseTime(col(r, m.time)) ?? parseTime(col(r, m.date));
        const seats = Math.max(1, Math.min(20, parseInt(col(r, m.seats) || '1', 10) || 1));
        const addCustomer = () => { if (!seenCustomers.has(email)) { seenCustomers.add(email); stmts.push(env.DB.prepare('INSERT INTO customers (name, email, phone) VALUES (?, ?, ?) ON CONFLICT(email) DO NOTHING').bind(name, email, col(r, m.phone).slice(0, 40) || null)); } };
        const svc = match(services, what);
        if (svc) {
          // a class with start dates: the row may be any of its weekly sessions
          const co = cohorts.filter((x) => x.service_id === svc.id).find((x) => {
            const diff = Math.round((Date.parse(date) - Date.parse(x.start_date)) / 86400_000);
            return diff >= 0 && diff % 7 === 0 && diff / 7 < x.weeks && (!time || time === x.start_time || cohorts.filter((y) => y.service_id === svc.id && y.start_date === x.start_date).length === 1);
          });
          if (co) {
            const last = addDays(co.start_date, 7 * (co.weeks - 1));
            if (last < today) return lines.push({ n, ok: false, text: `${name}: ${svc.name} has already finished — skipped` });
            const key = `${email}|${co.id}|${svc.id}||${co.start_date}|${co.start_time}`;
            if (existing.has(key)) return lines.push({ n, ok: false, text: `${name}: already booked in ${svc.name} (${co.start_date})` });
            existing.add(key); addCustomer();
            co.booked += seats;
            stmts.push(env.DB.prepare(
              `INSERT INTO bookings (public_id, customer_id, service_id, cohort_id, date, start_time, end_time, seats, status, imported, notes)
               SELECT ?, cu.id, ?, ?, ?, ?, ?, ?, 'confirmed', 1, 'Imported from the old website' FROM customers cu WHERE cu.email = ?`).bind(crypto.randomUUID(), svc.id, co.id, co.start_date, co.start_time, addMinutes(co.start_time, co.d), seats, email));
            return lines.push({ n, ok: true, text: `${name} → ${svc.name}, starts ${formatDate(co.start_date, { month: 'short', day: 'numeric' })} ${formatTime(co.start_time)}${seats > 1 ? ` × ${seats}` : ''}`, warn: co.booked > co.capacity ? `Class is now over its limit (${co.booked}/${co.capacity})` : undefined });
          }
          if (cohorts.some((x) => x.service_id === svc.id)) return lines.push({ n, ok: false, text: `${name}: no start date for ${svc.name} matches ${date}. Add the start date under Classes → Start dates first.` });
          if (date < today) return lines.push({ n, ok: false, text: `${name}: ${date} is in the past — skipped` });
          if (!time) return lines.push({ n, ok: false, text: `${name}: ${svc.name} on ${date} needs a time` });
          const key = `${email}||${svc.id}||${date}|${time}`;
          if (existing.has(key)) return lines.push({ n, ok: false, text: `${name}: already booked for ${svc.name} on ${date}` });
          existing.add(key); addCustomer();
          stmts.push(env.DB.prepare(
            `INSERT INTO bookings (public_id, customer_id, service_id, date, start_time, end_time, seats, status, imported, notes)
             SELECT ?, cu.id, ?, ?, ?, ?, ?, 'confirmed', 1, 'Imported from the old website' FROM customers cu WHERE cu.email = ?`).bind(crypto.randomUUID(), svc.id, date, time, addMinutes(time, svc.d), seats, email));
          return lines.push({ n, ok: true, text: `${name} → ${svc.name}, ${formatDate(date, { month: 'short', day: 'numeric' })} ${formatTime(time)}${seats > 1 ? ` × ${seats}` : ''}` });
        }
        const ev = match(events, what);
        if (ev) {
          if (date < today) return lines.push({ n, ok: false, text: `${name}: ${date} is in the past — skipped` });
          if (!time) return lines.push({ n, ok: false, text: `${name}: ${ev.name} on ${date} needs a time` });
          const key = `${email}|||${ev.id}|${date}|${time}`;
          if (existing.has(key)) return lines.push({ n, ok: false, text: `${name}: already booked for ${ev.name} on ${date}` });
          existing.add(key); addCustomer();
          stmts.push(env.DB.prepare('INSERT OR IGNORE INTO event_occurrences (event_id, date, start_time, capacity) VALUES (?, ?, ?, ?)').bind(ev.id, date, time, ev.capacity));
          stmts.push(env.DB.prepare(
            `INSERT INTO bookings (public_id, customer_id, event_occurrence_id, date, start_time, end_time, seats, status, imported, notes)
             SELECT ?, cu.id, o.id, ?, ?, ?, ?, 'confirmed', 1, 'Imported from the old website' FROM customers cu, event_occurrences o WHERE cu.email = ? AND o.event_id = ? AND o.date = ? AND o.start_time = ?`).bind(crypto.randomUUID(), date, time, addMinutes(time, ev.d), seats, email, ev.id, date, time));
          return lines.push({ n, ok: true, text: `${name} → ${ev.name}, ${formatDate(date, { month: 'short', day: 'numeric' })} ${formatTime(time)}${seats > 1 ? ` × ${seats}` : ''}` });
        }
        lines.push({ n, ok: false, text: `${name}: no class, service or event is called “${what}”. Use the exact name from this admin.` });
      });
    }
    return { lines, run: async () => { for (let i = 0; i < stmts.length; i += 40) await env.DB.batch(stmts.slice(i, i + 40)); } };
  }

  async function importPage(c: any, kind: Kind | null, state: { text?: string; plan?: Plan; done?: number; error?: string } = {}, status = 200) {
    const k = kind ? KINDS[kind] : null;
    const ok = state.plan?.lines.filter((l) => l.ok) ?? [];
    const bad = state.plan?.lines.filter((l) => !l.ok) ?? [];
    const warns = ok.filter((l) => l.warn);
    return html(c, (
      <Shell title={k ? `Import: ${k.title}` : 'Import from the old website'} user={c.get('admin')} active="import">
        {!k && (
          <>
            <p class="wpa-intro">Bring over what already exists on the old website, on launch day. Export a spreadsheet (CSV) from the old admin, then load it here. You always see a check of every row first — nothing is saved until you press Import. It is safe to load the same file twice: rows that are already here are skipped.</p>
            <div class="wpa-cards">
              {(Object.keys(KINDS) as Kind[]).map((key, i) => (
                <a class="wpa-card" href={`/admin/import/${key}`}><span class="wpa-card-n">Step {i + 1}</span><strong>{KINDS[key].title}</strong><span>{KINDS[key].note}</span></a>
              ))}
            </div>
            <p class="description">Do them in this order. Before bookings, make sure every class start date exists under Classes → Start dates.</p>
          </>
        )}
        {k && (
          <>
            <p class="wpa-back"><a href="/admin/import">← All imports</a></p>
            {state.error && <div class="wpa-notice is-error"><p>{state.error}</p></div>}
            {state.done != null && <div class="wpa-notice is-success"><p><strong>Imported {state.done} row{state.done === 1 ? '' : 's'}.</strong></p></div>}
            <p class="wpa-intro"><strong>Columns:</strong> {k.columns}. The first row must be the column names; extra columns are ignored. {k.note}</p>
            {state.plan && !state.plan.error && state.done == null && (
              <div class="wpa-box"><h2 class="wpa-box-h">Check: {ok.length} will be imported, {bad.length} skipped{warns.length ? `, ${warns.length} to look at` : ''}</h2><div class="wpa-box-in">
                {warns.length > 0 && <><p><strong>Please look at these</strong></p><ul class="wpa-lines">{warns.slice(0, 100).map((l) => <li><span class="wpa-pill is-amber">Row {l.n}</span> {l.text} — {l.warn}</li>)}</ul></>}
                {bad.length > 0 && <><p><strong>Skipped</strong></p><ul class="wpa-lines">{bad.slice(0, 200).map((l) => <li><span class="wpa-pill is-grey">Row {l.n}</span> {l.text}</li>)}{bad.length > 200 && <li>…and {bad.length - 200} more</li>}</ul></>}
                {ok.length > 0 && <><p><strong>Will be imported</strong></p><ul class="wpa-lines">{ok.slice(0, 200).map((l) => <li><span class="wpa-pill is-green">Row {l.n}</span> {l.text}</li>)}{ok.length > 200 && <li>…and {ok.length - 200} more</li>}</ul></>}
                {ok.length > 0 && (
                  <form method="post" action={`/admin/import/${kind}`} data-confirm={`Import ${ok.length} row${ok.length === 1 ? '' : 's'}?`}>
                    <input type="hidden" name="confirm" value="1" /><textarea name="csv" hidden>{state.text}</textarea>
                    <p><button class="wpa-btn-primary">Import {ok.length} row{ok.length === 1 ? '' : 's'}</button></p>
                  </form>
                )}
              </div></div>
            )}
            <form method="post" action={`/admin/import/${kind}`} enctype="multipart/form-data" class="wpa-edit-main">
              <div class="wpa-box"><div class="wpa-box-in"><table class="wpa-form-table"><tbody>
                <tr><th><label for="file">CSV file</label></th><td><input type="file" id="file" name="file" accept=".csv,text/csv,text/plain" /></td></tr>
                <tr><th><label for="csv">…or paste it</label></th><td><textarea id="csv" name="csv" rows={6} placeholder="Name,Email,Phone">{state.done != null ? '' : state.text ?? ''}</textarea></td></tr>
              </tbody></table></div></div>
              <p><button class="wpa-btn-secondary">Check the file</button></p>
            </form>
          </>
        )}
      </Shell>
    ), status);
  }
  admin.get('/import', async (c) => ownerOnly(c) ?? (await requirePassword(c, '/admin/import')) ?? importPage(c, null));
  admin.get('/import/:kind{customers|bookings|gift-cards}', async (c) => ownerOnly(c) ?? (await requirePassword(c, `/admin/import/${c.req.param('kind')}`)) ?? importPage(c, c.req.param('kind') as Kind));
  admin.post('/import/:kind{customers|bookings|gift-cards}', async (c) => {
    const no = ownerOnly(c); if (no) return no;
    const need = await requirePassword(c, `/admin/import/${c.req.param('kind')}`); if (need) return need;
    const kind = c.req.param('kind') as Kind;
    const f = await c.req.parseBody();
    let text = typeof f.csv === 'string' ? f.csv : '';
    if (f.file instanceof File && f.file.size > 0) {
      if (f.file.size > MAX_BYTES) return importPage(c, kind, { error: 'That file is larger than 1 MB. Please split it.' }, 400);
      text = await f.file.text();
    }
    if (text.length > MAX_BYTES) return importPage(c, kind, { error: 'That is more than 1 MB of text. Please split it.' }, 400);
    if (!text.trim()) return importPage(c, kind, { error: 'Choose a CSV file or paste its contents.' }, 400);
    const p = await plan(c.env, kind, text);
    if (p.error) return importPage(c, kind, { text, error: p.error }, 400);
    if (f.confirm !== '1') return importPage(c, kind, { text, plan: p });
    await p.run();
    const n = p.lines.filter((l) => l.ok).length;
    await audit(c, 'import', kind, '', { rows: n, skipped: p.lines.length - n });
    await securityAlert(c.env, 'owners', `${n} ${kind.replace('-', ' ')} imported`, `${c.get('admin').name} (${c.get('admin').email}) imported ${n} ${kind.replace('-', ' ')} from a spreadsheet.`);
    return importPage(c, kind, { text, plan: p, done: n });
  });
}
