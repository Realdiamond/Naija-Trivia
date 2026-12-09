// Admin → Notifications → Email texts: the emails the website sends by itself.
// - List: grouped by what they are about, with an on/off switch for each and the subject as a customer would see it.
// - Editor: a simple text editor (or the HTML underneath), a list of shortcuts (%customer_first_name% …) to click in,
//   and a live preview filled with sample details, inside the studio's email frame. "Send me a test" emails the
//   text being edited, with sample details, to the admin's own address.
// Saved HTML is cleaned (src/lib/email-html.ts): no scripts, forms, frames or javascript: links. Every change is in the
// audit log together with the previous text, so an older version can always be found again.
import type { Hono } from 'hono';
import type { Env } from '../env';
import type { AdminUser } from '../lib/auth';
import { rateLimited } from '../lib/security';
import { cleanEmailHtml } from '../lib/email-html';
import { emailReady, previewFrame, reminderTime, sampleVars } from '../notify/outbox';
import { sendSoon } from './mail';
import { audit } from './crud';
import { Pill, Shell } from './shell';

type Ctx = { Bindings: Env; Variables: { admin: AdminUser } };
const html = (c: any, node: any, status = 200) => c.html('<!doctype html>' + node, status);
const safeJson = (x: unknown) => JSON.stringify(x).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const PAGE = '/admin/notifications';

type Row = { id: number; trigger: string; audience: 'customer' | 'staff'; name: string; subject: string; html: string; service_ids: string; enabled: number };

/** What each email is, when it goes out, and whether the new website sends it at all. */
const KINDS: Record<string, { label: string; when: string; whenStaff?: string; auto?: boolean; unused?: boolean }> = {
  'booking.confirmed': { label: 'Booking confirmed', when: 'Straight after a class or open studio session is booked and paid. A calendar file is attached.', whenStaff: 'To the studio, each time a class or open studio session is booked.' },
  'booking.cancelled': { label: 'Booking cancelled', when: 'When a booking is cancelled.', whenStaff: 'To the studio, when a booking is cancelled.' },
  'booking.rescheduled': { label: 'Booking moved', when: 'When you move a booking to another day or time and tick “Tell the customer”.', whenStaff: 'To the studio, when a booking is moved.' },
  'booking.reminder': { label: 'Reminder', when: 'The day before the class at {time} (before each week of a 6-week class).', whenStaff: 'To the studio, the day before each class, at {time}.', auto: true },
  'booking.follow_up': { label: 'Thank-you after the class', when: 'The morning after the last class, about 10 am.', auto: true },
  'booking.waitlist_joined': { label: 'Joined the waiting list', when: 'When someone joins the waiting list of a full class.', whenStaff: 'To the studio, when someone joins a waiting list.' },
  'booking.waitlist_spot_open': { label: 'A spot opened up', when: 'When a seat opens in a full class: sent to everyone on its waiting list.', auto: true },
  'booking.updated': { label: 'Booking details changed', when: 'Not sent by the new website (kept from the old site).', unused: true },
  'event.confirmed': { label: 'Workshop booked', when: 'Straight after a workshop or event is booked and paid. A calendar file is attached.', whenStaff: 'To the studio, each time a workshop is booked.' },
  'event.cancelled': { label: 'Workshop booking cancelled', when: 'When a workshop booking is cancelled.', whenStaff: 'To the studio, when a workshop booking is cancelled.' },
  'event.rescheduled': { label: 'Workshop booking moved', when: 'When you move a workshop booking and tick “Tell the customer”.', whenStaff: 'To the studio, when a workshop booking is moved.' },
  'event.reminder': { label: 'Workshop reminder', when: 'The day before the workshop at {time}.', whenStaff: 'To the studio, the day before each workshop, at {time}.', auto: true },
  'event.follow_up': { label: 'Thank-you after the workshop', when: 'The morning after the workshop, about 10 am.', auto: true },
  'event.updated': { label: 'Workshop details changed', when: 'Not sent by the new website (kept from the old site).', unused: true },
  'event.waitlist_joined': { label: 'Workshop waiting list', when: 'Not sent by the new website: workshops have no waiting list.', unused: true },
  'package.purchased': { label: 'Open studio package bought', when: 'When a 4-hour or Access package is bought. Lists every session booked.', whenStaff: 'To the studio, when a package is bought.' },
  'package.cancelled': { label: 'Package cancelled', when: 'Not sent by the new website (kept from the old site).', unused: true },
  'gift_card.pickup_ready': { label: 'Printed gift card — ready to collect', when: 'When someone buys a printed gift card to collect at the studio.', whenStaff: 'To the studio, when a printed gift card is sold, so it can be prepared.' },
};
const GROUPS: { key: string; title: string; note: string }[] = [
  { key: 'booking', title: 'Classes & open studio', note: 'Wheel throwing, hand building, kids classes and open studio sessions' },
  { key: 'event', title: 'Workshops & events', note: 'One-time workshops such as the Christmas ornament workshop' },
  { key: 'package', title: 'Open studio packages', note: '4-hour and Access packages' },
  { key: 'gift_card', title: 'Gift cards', note: 'Printed gift cards collected at the studio' },
];
const kindOf = (t: string) => KINDS[t] ?? { label: t, when: '' };
/** "17:00" → "5:00 pm" */
const clock = (hm: string) => { const h = Number(hm.slice(0, 2)); return `${h % 12 || 12}:${hm.slice(3)} ${h < 12 ? 'am' : 'pm'}`; };
const whenOf = (r: Pick<Row, 'trigger' | 'audience'>, time: string) => {
  const k = kindOf(r.trigger);
  return ((r.audience === 'staff' ? k.whenStaff : undefined) ?? k.when).replace('{time}', clock(time));
};
/** Reminder times offered: every half hour from 7 am to 9 pm (studio time). */
const TIMES = Array.from({ length: 29 }, (_, i) => `${String(7 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);
const titleOf = (r: Pick<Row, 'trigger' | 'name' | 'service_ids'>) => `${kindOf(r.trigger).label}${JSON.parse(r.service_ids || '[]').length ? ' — 6-week classes' : ''}`;
const plain = (s: string) => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const fill = (tpl: string, v: Record<string, string>) => tpl.replace(/%([a-z_]+)%/g, (m, k) => (k in v ? v[k] : ''));

/** The shortcuts shown in the editor, in groups. `for` limits a group to some kinds of email. */
const SHORTCUTS: { title: string; for?: string[]; items: [string, string][] }[] = [
  { title: 'Customer', items: [['customer_first_name', 'First name'], ['customer_full_name', 'Full name'], ['customer_email', 'Email address']] },
  { title: 'Class or session', for: ['booking'], items: [['service_name', 'Class name'], ['appointment_date', 'Date'], ['appointment_start_time', 'Start time'], ['appointment_end_time', 'End time'],
    ['appointment_date_time', 'Date and time'], ['class_dates', 'All the weeks (6-week classes)'], ['booked_persons', 'Number of people'], ['appointment_price', 'Price'], ['employee_full_name', 'Instructor'],
    ['appointment_approve_url', 'Link to book the class (waiting list)']] },
  { title: 'Workshop or event', for: ['event'], items: [['event_name', 'Workshop name'], ['event_start_date', 'Date'], ['event_start_time', 'Start time'], ['event_end_time', 'End time'],
    ['event_start_date_time', 'Date and time'], ['event_location', 'Where'], ['booked_persons', 'Number of people'], ['booking_price', 'Price'], ['employee_full_name', 'Instructor']] },
  { title: 'Open studio package', for: ['package'], items: [['package_name', 'Package name'], ['package_appointments_details', 'Every session booked'], ['appointment_price', 'Price']] },
  { title: 'Free open studio codes', for: ['booking'], items: [['giftcodes_morning', 'Morning codes'], ['giftcodes_evening', 'Evening codes'], ['giftcodes_expiry', 'Codes valid until']] },
  { title: 'Gift card', for: ['gift_card'], items: [['gift_card_amount', 'Gift card amount'], ['order_number', 'Order number'], ['printed_cards_link', 'Link to printed cards (studio)']] },
  { title: 'Links', for: ['booking', 'event', 'package', 'gift_card'], items: [['booking_link', 'Link to the booking or order']] },
  { title: 'Studio', items: [['company_name', 'Studio name'], ['location_name', 'Studio name (location)'], ['location_address', 'Studio address'], ['company_phone', 'Phone'], ['company_email', 'Email']] },
];
const shortcutsFor = (trigger: string) => {
  const kind = trigger.split('.')[0]!;
  return SHORTCUTS.filter((g) => !g.for || g.for.includes(kind)).map((g) => ({ ...g, items: kind === 'gift_card' && g.title === 'Studio' ? g.items.filter(([k]) => k !== 'location_name') : g.items }));
};

const FLASH: Record<string, string> = {
  saved: 'Saved. The next emails will use the new text.',
  on: 'Switched on: this email will be sent.',
  off: 'Switched off: this email will not be sent.',
};
const TEST_NOTE: Record<string, { tone: 'success' | 'error' | 'info'; text: string }> = {
  sent: { tone: 'success', text: 'Test email on its way to your inbox (with sample details). It wasn’t saved yet: press Save when you are happy.' },
  nomail: { tone: 'info', text: 'Email sending isn’t set up yet (Settings → Connections), so no test could be sent. The preview below shows exactly how the email will look.' },
  busy: { tone: 'error', text: 'Too many test emails in a short time. Please wait a few minutes.' },
};

const Switch = ({ id, on, back }: { id: number; on: boolean; back: string }) => (
  <form method="post" action={`${PAGE}/${id}/toggle`} class="nt-switch-form">
    <input type="hidden" name="on" value={on ? '0' : '1'} />
    <input type="hidden" name="back" value={back} />
    <button class={`nt-switch${on ? ' is-on' : ''}`} role="switch" aria-checked={on ? 'true' : 'false'} title={on ? 'On: tap to stop sending this email' : 'Off: tap to send this email'}>
      <span class="nt-switch-track"><span class="nt-switch-dot" /></span><span class="nt-switch-text">{on ? 'On' : 'Off'}</span>
    </button>
  </form>
);

export function registerNotifications(admin: Hono<Ctx>) {
  // ------------------------------------------------------------------ list
  admin.get('/notifications', async (c) => {
    const env = c.env;
    const tab = c.req.query('to') === 'studio' ? 'staff' : 'customer';
    const { results } = await env.DB.prepare('SELECT id, trigger, audience, name, subject, service_ids, enabled FROM email_templates ORDER BY trigger, id').all<Row>();
    const rows = results.filter((r) => r.audience === tab);
    const counts = { customer: results.filter((r) => r.audience === 'customer').length, staff: results.filter((r) => r.audience === 'staff').length };
    const { studio } = await previewFrame(env);
    const ready = await emailReady(env);
    const paused = env.AUTO_EMAILS === 'off';
    const rt = await reminderTime(env);
    const me = c.get('admin');
    const back = `${PAGE}${tab === 'staff' ? '?to=studio' : ''}`;
    const used = rows.filter((r) => !kindOf(r.trigger).unused);
    const unused = rows.filter((r) => kindOf(r.trigger).unused);
    const Item = ({ r }: { r: Row }) => {
      const k = kindOf(r.trigger);
      const subj = plain(fill(r.subject, sampleVars(r.trigger, studio, env)));
      return (
        <li class={`nt-row${r.enabled ? '' : ' is-off'}`} id={`nt-${r.id}`}>
          <a class="nt-row-main" href={`${PAGE}/${r.id}`}>
            <span class="nt-row-title">{titleOf(r)}</span>
            <span class="nt-row-subject" title="Subject, shown with sample details">{subj || <em>(no subject)</em>}</span>
            <span class="nt-row-when">{whenOf(r, rt)}{k.auto && paused && <Pill tone="amber">Starts on launch day</Pill>}</span>
          </a>
          <div class="nt-row-side">
            <Switch id={r.id} on={!!r.enabled} back={back} />
            <a class="wpa-btn-small" href={`${PAGE}/${r.id}`}>Edit</a>
          </div>
        </li>
      );
    };
    return html(c, (
      <Shell title="Email texts" user={me} active="notifications" flash={FLASH[c.req.query('done') ?? '']}>
        <div class="nt-intro">
          <div>
            <p>The emails the website sends by itself. Open one to change its words. Shortcuts like <code>%customer_first_name%</code> are replaced with the real details in every email.</p>
          </div>
          <div class="nt-intro-status">
            {ready ? <Pill tone="green">Email sending is on</Pill> : <Pill tone="amber">Email sending isn’t set up yet</Pill>}
            {!ready && me.role === 'owner' && <a href="/admin/connections">Set it up in Connections →</a>}
          </div>
        </div>
        <ul class="wpa-subsubsub nt-tabs">
          <li><a href={PAGE} class={tab === 'customer' ? 'current' : ''} aria-current={tab === 'customer' ? 'page' : undefined}>To customers <span class="count">({counts.customer})</span></a></li>
          <li><a href={`${PAGE}?to=studio`} class={tab === 'staff' ? 'current' : ''} aria-current={tab === 'staff' ? 'page' : undefined}>To the studio <span class="count">({counts.staff})</span></a></li>
        </ul>
        {tab === 'staff' && <p class="nt-muted">Sent to the studio’s address ({studio.email || 'not set'}) so you know what is happening.</p>}
        {GROUPS.map((g) => {
          const items = used.filter((r) => r.trigger.split('.')[0] === g.key);
          if (!items.length) return null;
          return (
            <section class="nt-group">
              <header class="nt-group-h"><h2>{g.title}</h2><p>{g.note}</p></header>
              <ul class="nt-list">{items.map((r) => <Item r={r} />)}</ul>
            </section>
          );
        })}
        {unused.length > 0 && (
          <details class="nt-group nt-unused">
            <summary class="nt-group-h"><h2>Not used by the new website</h2><p>{unused.length} email{unused.length === 1 ? '' : 's'} kept from the old site. The new website never sends these.</p></summary>
            <ul class="nt-list">{unused.map((r) => <Item r={r} />)}</ul>
          </details>
        )}
      </Shell>
    ));
  });

  // ------------------------------------------------------------------ on / off from the list
  admin.post('/notifications/:id{[0-9]+}/toggle', async (c) => {
    const id = Number(c.req.param('id'));
    const f = await c.req.parseBody();
    const on = f.on === '1' ? 1 : 0;
    const back = f.back === `${PAGE}?to=studio` ? `${PAGE}?to=studio` : PAGE;
    const row = await c.env.DB.prepare('UPDATE email_templates SET enabled = ? WHERE id = ? RETURNING id').bind(on, id).first();
    if (row) await audit(c, on ? 'switch_on' : 'switch_off', 'email_templates', id, {});
    return c.redirect(`${back}${back.includes('?') ? '&' : '?'}done=${on ? 'on' : 'off'}#nt-${id}`);
  });

  // ------------------------------------------------------------------ editor
  const editor = async (c: any, t: Row, values: { subject: string; html: string; enabled: number; send_time?: string | null }, notice?: { tone: string; text: string }, status = 200) => {
    const env = c.env as Env;
    const { studio, top, bottom } = await previewFrame(env);
    const vars = sampleVars(t.trigger, studio, env);
    const groups = shortcutsFor(t.trigger);
    const known = Object.keys(vars);
    const k = kindOf(t.trigger);
    const rt = await reminderTime(env);
    const services = JSON.parse(t.service_ids || '[]') as number[];
    const serviceNames = services.length
      ? (await env.DB.prepare(`SELECT name FROM services WHERE id IN (${services.map(() => '?').join(',')}) ORDER BY name`).bind(...services).all<{ name: string }>()).results.map((s) => s.name)
      : [];
    const extraLink = t.audience === 'customer' && t.trigger !== 'gift_card.pickup_ready' && !/waitlist|follow_up/.test(t.trigger);
    const boot = { vars, top, bottom, known, extraLink: extraLink ? `<p><a href="${vars.booking_link}">View your booking</a></p>` : t.trigger === 'gift_card.pickup_ready' && t.audience === 'customer' ? `<p><a href="${vars.booking_link}">View your order</a></p>` : '' };
    const back = `${PAGE}${t.audience === 'staff' ? '?to=studio' : ''}`;
    return html(c, (
      <Shell title={titleOf(t)} user={c.get('admin')} active="notifications" flash={FLASH[c.req.query('done') ?? '']}>
        <p class="wpa-back"><a href={back}>← All email texts</a></p>
        {notice && <div class={`wpa-notice is-${notice.tone}`} role={notice.tone === 'error' ? 'alert' : 'status'}><p>{notice.text}</p></div>}
        <form method="post" action={`${PAGE}/${t.id}`} class="nt-edit" id="nt-form" novalidate>
          <div class="nt-edit-main">
            <section class="nt-card nt-about">
              <div class="nt-about-text">
                <span class={`nt-to is-${t.audience}`}>{t.audience === 'staff' ? 'To the studio' : 'To the customer'}</span>
                <p><strong>When it is sent:</strong> {whenOf(t, rt)}</p>
                {t.trigger.endsWith('.reminder') && (
                  <p class="nt-sendat">
                    <label for="nt-time">Send at</label>
                    <select id="nt-time" name="send_time" class="nt-input">{TIMES.map((x) => <option value={x} selected={x === (values.send_time ?? rt)}>{clock(x)}</option>)}</select>
                    <span class="nt-muted">the day before. One time for every reminder (classes and workshops, customer and studio).</span>
                  </p>
                )}
                {serviceNames.length > 0 && <p class="nt-muted">Used instead of the general “{k.label}” email for: {serviceNames.join(', ')}.</p>}
                {k.auto && env.AUTO_EMAILS === 'off' && <p class="nt-muted">Sent automatically from launch day. Until then the old website still sends its own.</p>}
              </div>
              <label class="nt-onoff">
                <input type="checkbox" name="enabled" value="1" checked={!!values.enabled} />
                <span class="nt-switch" aria-hidden="true"><span class="nt-switch-track"><span class="nt-switch-dot" /></span></span>
                <span>Send this email</span>
              </label>
            </section>

            <section class="nt-card">
              <label class="nt-label" for="nt-subject">Subject</label>
              <input id="nt-subject" name="subject" class="nt-input" value={values.subject} maxlength={200} required autocomplete="off" data-nt-target />
              <div class="nt-label-row">
                <span class="nt-label" id="nt-body-label">Message</span>
                <div class="wpa-seg nt-mode" role="group" aria-label="How to edit">
                  <button type="button" data-nt-mode="visual" aria-pressed="true">Text</button>
                  <button type="button" data-nt-mode="html" aria-pressed="false">HTML</button>
                </div>
              </div>
              <div class="nt-editor">
                <div class="nt-toolbar" role="toolbar" aria-label="Formatting" hidden>
                  <button type="button" data-cmd="bold" title="Bold (Ctrl+B)" aria-label="Bold"><b>B</b></button>
                  <button type="button" data-cmd="italic" title="Italic (Ctrl+I)" aria-label="Italic"><i>I</i></button>
                  <button type="button" data-cmd="underline" title="Underline (Ctrl+U)" aria-label="Underline"><u>U</u></button>
                  <span class="nt-sep" />
                  <button type="button" data-cmd="formatBlock" data-val="h2" title="Heading" aria-label="Heading">H</button>
                  <button type="button" data-cmd="formatBlock" data-val="p" title="Normal text" aria-label="Normal text">¶</button>
                  <button type="button" data-cmd="insertUnorderedList" title="Bullet list" aria-label="Bullet list">•≡</button>
                  <button type="button" data-cmd="insertOrderedList" title="Numbered list" aria-label="Numbered list">1≡</button>
                  <span class="nt-sep" />
                  <button type="button" data-nt-link title="Add a link" aria-label="Add a link">🔗</button>
                  <button type="button" data-cmd="unlink" title="Remove the link" aria-label="Remove the link">⛓︎̸</button>
                  <button type="button" data-cmd="removeFormat" title="Clear formatting" aria-label="Clear formatting">T̸</button>
                  <span class="nt-sep" />
                  <button type="button" data-cmd="undo" title="Undo (Ctrl+Z)" aria-label="Undo">↶</button>
                  <button type="button" data-cmd="redo" title="Redo" aria-label="Redo">↷</button>
                </div>
                <div class="nt-linkbar" hidden>
                  <input type="text" class="nt-input" placeholder="https://… or a shortcut like %booking_link%" aria-label="Link address" maxlength={500} />
                  <button type="button" class="wpa-btn-small" data-nt-link-ok>Add link</button>
                  <button type="button" class="wpa-btn-small" data-nt-link-cancel>Cancel</button>
                </div>
                <div class="nt-rich" contenteditable={true} role="textbox" aria-multiline="true" aria-labelledby="nt-body-label" hidden data-nt-target></div>
                <textarea id="nt-html" name="html" class="nt-code" rows={16} spellcheck={false} aria-labelledby="nt-body-label" data-nt-target>{values.html}</textarea>
              </div>
              <p class="nt-warn" hidden role="status"></p>
              <p class="nt-muted nt-help">Tip: click in the text where you want a detail, then pick a shortcut on the right. Bold, links and lists are kept; anything unsafe (scripts, forms) is removed when you save.</p>
            </section>

            <section class="nt-card nt-preview-card" aria-labelledby="nt-pv-h">
              <div class="nt-label-row">
                <h2 id="nt-pv-h" class="nt-card-h">Preview <small>with sample details</small></h2>
                <div class="wpa-seg" role="group" aria-label="Preview size">
                  <button type="button" data-nt-size="wide" aria-pressed="true">Computer</button>
                  <button type="button" data-nt-size="phone" aria-pressed="false">Phone</button>
                </div>
              </div>
              <div class="nt-mail">
                <div class="nt-mail-head">
                  <p><span>From</span>{studio.short_name || studio.name} &lt;{studio.email}&gt;</p>
                  <p><span>To</span>{t.audience === 'staff' ? studio.email : 'Ana Sample <ana@example.com>'}</p>
                  <p class="nt-mail-subject"><span>Subject</span><strong data-nt-subject>{plain(fill(values.subject, vars))}</strong></p>
                </div>
                <div class="nt-frame-wrap"><iframe class="nt-frame" sandbox="" title="Email preview" srcdoc={`<!doctype html><meta charset="utf-8"><body style="margin:0;padding:20px;background:#fff">${top}${fill(cleanEmailHtml(values.html), vars)}${boot.extraLink}${bottom}</body>`} /></div>
              </div>
              {(t.trigger.endsWith('.confirmed') || t.trigger === 'package.purchased' || t.trigger.endsWith('.rescheduled') || t.trigger.endsWith('.reminder')) && t.audience === 'customer' &&
                <p class="nt-muted">The real email also has a calendar file attached.</p>}
            </section>
          </div>

          <aside class="nt-side">
            <details class="nt-card nt-picker" open>
              <summary class="nt-card-h">Shortcuts <small>click to add</small></summary>
              <input type="search" class="nt-input nt-find" placeholder="Find a shortcut…" aria-label="Find a shortcut" />
              <p class="nt-muted nt-picker-hint">Adds it where your cursor is, in the subject or the message.</p>
              {groups.map((g) => (
                <div class="nt-pick-group">
                  <h3>{g.title}</h3>
                  <ul>
                    {g.items.map(([key, label]) => (
                      <li><button type="button" class="nt-chip" data-ph={key} title={`Example: ${plain(vars[key] ?? '').slice(0, 120)}`}>
                        <span class="nt-chip-label">{label}</span><code>%{key}%</code>
                      </button></li>
                    ))}
                  </ul>
                </div>
              ))}
              <p class="nt-muted nt-none" hidden>No shortcut matches.</p>
            </details>
          </aside>

          <div class="nt-savebar">
            <span class="nt-dirty" hidden>Unsaved changes</span>
            <button type="submit" formaction={`${PAGE}/${t.id}/test`} class="wpa-btn-secondary" title={`Sends this text with sample details to ${c.get('admin').email}`}>Send me a test</button>
            <a class="wpa-btn-secondary" href={back}>Cancel</a>
            <button type="submit" class="wpa-btn-primary">Save changes</button>
          </div>
          <script type="application/json" id="nt-boot" dangerouslySetInnerHTML={{ __html: safeJson(boot) }}></script>
        </form>
        <script src="/js/notify.js" defer></script>
      </Shell>
    ), status);
  };

  const load = (env: Env, id: number) => env.DB.prepare('SELECT * FROM email_templates WHERE id = ?').bind(id).first<Row>();
  const read = (f: Record<string, unknown>) => {
    const subject = String(f.subject ?? '').replace(/[\r\n\t]+/g, ' ').trim();
    const rawHtml = String(f.html ?? '');
    const errors: string[] = [];
    if (!subject) errors.push('Please write a subject.');
    if (subject.length > 200) errors.push('The subject is too long (200 characters at most).');
    if (rawHtml.length > 100_000) errors.push('The message is too long.');
    const cleaned = rawHtml.length > 100_000 ? '' : cleanEmailHtml(rawHtml);
    if (!errors.length && !plain(cleaned).trim() && !/%[a-z_]+%/.test(cleaned)) errors.push('Please write the message.');
    const time = String(f.send_time ?? '');
    const send_time = TIMES.includes(time) ? time : null;
    return { subject: subject.slice(0, 200), html: cleaned, enabled: f.enabled === '1' ? 1 : 0, send_time, errors };
  };

  admin.get('/notifications/:id{[0-9]+}', async (c) => {
    const t = await load(c.env, Number(c.req.param('id')));
    if (!t) return c.redirect(PAGE);
    return editor(c, t, { ...t, send_time: null }, TEST_NOTE[c.req.query('test') ?? '']);
  });

  admin.post('/notifications/:id{[0-9]+}', async (c) => {
    const id = Number(c.req.param('id'));
    const t = await load(c.env, id);
    if (!t) return c.redirect(PAGE);
    const v = read(await c.req.parseBody());
    if (v.errors.length) return editor(c, t, v, { tone: 'error', text: v.errors.join(' ') }, 400);
    const newTime = t.trigger.endsWith('.reminder') ? v.send_time : null;
    const oldTime = newTime ? await reminderTime(c.env) : null;
    await c.env.DB.batch([
      c.env.DB.prepare('UPDATE email_templates SET subject = ?, html = ?, enabled = ? WHERE id = ?').bind(v.subject, v.html, v.enabled, id),
      // all reminders share one time
      ...(newTime ? [c.env.DB.prepare("UPDATE email_templates SET send_time = ? WHERE trigger IN ('booking.reminder','event.reminder')").bind(newTime)] : []),
    ]);
    // the previous text goes in the audit log, so it can always be found again
    await audit(c, 'update', 'email_templates', id, { before: { subject: t.subject, html: t.html, enabled: t.enabled, ...(newTime ? { send_time: oldTime } : {}) },
      after: { subject: v.subject, enabled: v.enabled, html_chars: v.html.length, ...(newTime ? { send_time: newTime } : {}) } });
    return c.redirect(`${PAGE}/${id}?done=saved`);
  });

  // "Send me a test": the text as it is on screen (not saved), sample details, to the admin who pressed it
  admin.post('/notifications/:id{[0-9]+}/test', async (c) => {
    const env = c.env, id = Number(c.req.param('id'));
    const t = await load(env, id);
    if (!t) return c.redirect(PAGE);
    const v = read(await c.req.parseBody());
    if (v.errors.length) return editor(c, t, v, { tone: 'error', text: v.errors.join(' ') }, 400);
    const me = c.get('admin');
    if (!(await emailReady(env))) return editor(c, t, v, TEST_NOTE.nomail);
    if (await rateLimited(env, `template-test:${me.email}`, 10, 600)) return editor(c, t, v, TEST_NOTE.busy, 429);
    const row = await env.DB.prepare("INSERT INTO outbox (kind, dedupe_key, payload, requested_by) VALUES ('email', ?, ?, ?) RETURNING id")
      .bind(`template-test:${id}:${crypto.randomUUID()}`, JSON.stringify({ template: 'template.test', trigger: t.trigger, subject: v.subject, html: v.html, to: me.email }), me.email).first<{ id: number }>();
    await audit(c, 'send_test', 'email_templates', id, { to: me.email });
    if (row) sendSoon(c, env, { ids: [row.id], emailOnly: true });
    return editor(c, t, v, TEST_NOTE.sent);
  });
}
