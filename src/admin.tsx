import { Hono } from 'hono';
import type { Child } from 'hono/jsx';
import type { Env } from './env';
import {
  currentAdmin, endSession, hashPassword, loginLocked, passwordProblem, recordLogin, sha256Hex, startSession,
  verifyPassword, type AdminUser,
} from './lib/auth';
import {
  deleteShortcut, getShortcut, linkChoices, listShortcuts, moveShortcut, saveShortcut, shortcutStatus,
  validateShortcut, type Shortcut, type ShortcutInput,
} from './db/shortcuts';
import { formatDate, todayIn } from './lib/format';

type Vars = { admin: AdminUser };
const admin = new Hono<{ Bindings: Env; Variables: Vars }>();

// ------------------------------------------------------------------ layout
function Page({ title, user, children, flash }: { title: string; user?: AdminUser; children: Child; flash?: string }) {
  return (
    <html lang="en-CA">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex, nofollow" />
        <title>{title} — Studio admin</title>
        <link rel="icon" href="/brand/logo.webp" type="image/webp" />
        <link rel="stylesheet" href="/admin.css" />
      </head>
      <body>
        <header class="a-top">
          <a class="a-brand" href="/admin"><img src="/brand/logo.webp" alt="" width="32" height="32" /> Studio admin</a>
          {user && (
            <nav class="a-nav">
              <a href="/" target="_blank" rel="noopener">View website</a>
              <form method="post" action="/admin/logout"><button class="a-linkbtn">Sign out</button></form>
            </nav>
          )}
        </header>
        <main class="a-main">
          {flash && <p class="a-flash" role="status">{flash}</p>}
          {children}
        </main>
      </body>
    </html>
  );
}
const html = (c: any, node: any, status = 200) => c.html('<!doctype html>' + node, status);
const FLASH: Record<string, string> = { saved: 'Saved. The website shows the change straight away.', deleted: 'Shortcut deleted.', password: 'Password set — welcome!' };

// ------------------------------------------------------------------ CSRF: admin forms must come from this site
admin.use('*', async (c, next) => {
  if (c.req.method === 'POST') {
    const origin = c.req.header('Origin');
    if (!origin || new URL(origin).host !== new URL(c.req.url).host) return c.text('Forbidden', 403);
  }
  c.header('Cache-Control', 'no-store');
  c.header('X-Robots-Tag', 'noindex, nofollow');
  await next();
});

// ------------------------------------------------------------------ first-time setup link
admin.get('/setup', async (c) => {
  const token = c.req.query('token') ?? '';
  const row = await validSetup(c.env, token);
  if (!row) return html(c, <Page title="Link expired"><div class="a-card a-narrow"><h1>This link has expired</h1><p>Ask your web developer for a new set-up link, or <a href="/admin/login">sign in</a> if you already have a password.</p></div></Page>, 410);
  return html(c, <SetupForm token={token} email={row.email} />);
});

admin.post('/setup', async (c) => {
  const f = await c.req.parseBody();
  const token = String(f.token ?? '');
  const row = await validSetup(c.env, token);
  if (!row) return c.redirect('/admin/setup');
  const pw = String(f.password ?? '');
  const problem = passwordProblem(pw) ?? (pw !== String(f.confirm ?? '') ? 'The two passwords don’t match.' : null);
  if (problem) return html(c, <SetupForm token={token} email={row.email} error={problem} />, 400);
  const hash = await hashPassword(pw);
  const user = await c.env.DB.prepare(
    `INSERT INTO admin_users (email, name, password_hash, role) VALUES (?, ?, ?, 'owner')
     ON CONFLICT(email) DO UPDATE SET password_hash = excluded.password_hash RETURNING id`,
  ).bind(row.email, row.name, hash).first<{ id: number }>();
  await c.env.DB.prepare("UPDATE admin_setup_tokens SET used_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE token_hash = ?")
    .bind(await sha256Hex(token)).run();
  await startSession(c, user!.id);
  return c.redirect('/admin?done=password');
});

async function validSetup(env: Env, token: string) {
  if (!/^[0-9a-f]{64}$/.test(token)) return null;
  return env.DB.prepare('SELECT email, name FROM admin_setup_tokens WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?')
    .bind(await sha256Hex(token), new Date().toISOString()).first<{ email: string; name: string }>();
}

function SetupForm({ token, email, error }: { token: string; email: string; error?: string }) {
  return (
    <Page title="Choose your password">
      <form class="a-card a-narrow a-form" method="post" action="/admin/setup">
        <h1>Choose your password</h1>
        <p class="a-muted">You’ll sign in with <strong>{email}</strong>.</p>
        {error && <p class="a-error" role="alert">{error}</p>}
        <input type="hidden" name="token" value={token} />
        <label>New password <span class="a-hint">At least 10 characters</span>
          <input type="password" name="password" autocomplete="new-password" minlength={10} required /></label>
        <label>Type it again
          <input type="password" name="confirm" autocomplete="new-password" minlength={10} required /></label>
        <button class="a-btn">Save password and sign in</button>
      </form>
    </Page>
  );
}

// ------------------------------------------------------------------ sign in / out
function LoginForm({ error, email }: { error?: string; email?: string }) {
  return (
    <Page title="Sign in">
      <form class="a-card a-narrow a-form" method="post" action="/admin/login">
        <h1>Sign in</h1>
        {error && <p class="a-error" role="alert">{error}</p>}
        <label>Email<input type="email" name="email" autocomplete="username" value={email ?? ''} required /></label>
        <label>Password<input type="password" name="password" autocomplete="current-password" required /></label>
        <button class="a-btn">Sign in</button>
      </form>
    </Page>
  );
}
admin.get('/login', (c) => html(c, <LoginForm />));
admin.post('/login', async (c) => {
  const f = await c.req.parseBody();
  const email = String(f.email ?? '').trim().toLowerCase();
  const password = String(f.password ?? '');
  if (await loginLocked(c.env, email)) return html(c, <LoginForm email={email} error="Too many tries. Wait 15 minutes and try again." />, 429);
  const user = await c.env.DB.prepare('SELECT id, password_hash FROM admin_users WHERE email = ?').bind(email).first<{ id: number; password_hash: string }>();
  const ok = !!user && (await verifyPassword(password, user.password_hash));
  await recordLogin(c.env, email, ok);
  if (!ok) return html(c, <LoginForm email={email} error="That email and password don’t match." />, 401);
  await startSession(c, user!.id);
  return c.redirect('/admin');
});
admin.post('/logout', async (c) => {
  await endSession(c);
  return c.redirect('/admin/login');
});

// ------------------------------------------------------------------ everything below needs a signed-in admin
admin.use('*', async (c, next) => {
  const user = await currentAdmin(c);
  if (!user) return c.redirect('/admin/login');
  c.set('admin', user);
  await next();
});

const SECTIONS = [
  { href: '/admin/shortcuts', title: 'Booking shortcuts', text: 'The “Book now” boxes at the top of the homepage, and the links for your ads.', ready: true },
  { href: '#', title: 'Calendar & bookings', text: 'See, add, cancel and refund bookings.', ready: false },
  { href: '#', title: 'Classes & start dates', text: '6-week classes, hand building, drop-in and private classes.', ready: false },
  { href: '#', title: 'Open studio', text: 'Packages, prices and the 7/9-day rules.', ready: false },
  { href: '#', title: 'Events & workshops', text: 'Birthday parties, Nerikomi, Advanced Throwing.', ready: false },
  { href: '#', title: 'Customers', text: 'History, package and gift card balances.', ready: false },
  { href: '#', title: 'Gift cards & codes', text: 'Gift cards, coupons and free open-studio codes.', ready: false },
  { href: '#', title: 'Website pages & photos', text: 'Homepage sections, banner, portfolio and page text.', ready: false },
  { href: '#', title: 'Messages', text: 'Contact, feedback and Glaze Lab sign-ups.', ready: false },
  { href: '#', title: 'Settings', text: 'Studio details, hours, tax, policies and emails.', ready: false },
];

admin.get('/', (c) => {
  const user = c.get('admin');
  return html(c, (
    <Page title="Home" user={user} flash={FLASH[c.req.query('done') ?? '']}>
      <h1>Hello, {user.name.split(' ')[0]}</h1>
      <p class="a-muted">What would you like to change?</p>
      <ul class="a-tiles">
        {SECTIONS.map((s) => (
          <li>
            {s.ready
              ? <a class="a-tile" href={s.href}><strong>{s.title}</strong><span>{s.text}</span></a>
              : <div class="a-tile is-soon" aria-disabled="true"><strong>{s.title}</strong><span>{s.text}</span><em>Coming soon</em></div>}
          </li>
        ))}
      </ul>
    </Page>
  ));
});

// ------------------------------------------------------------------ booking shortcuts
const STATUS_LABEL = { showing: 'Showing now', scheduled: 'Scheduled', ended: 'Ended', hidden: 'Hidden' } as const;

admin.get('/shortcuts', async (c) => {
  const list = await listShortcuts(c.env);
  const today = todayIn(c.env.TIMEZONE);
  const origin = new URL(c.req.url).origin;
  const site = c.env.PUBLIC_URL || origin;
  return html(c, (
    <Page title="Booking shortcuts" user={c.get('admin')} flash={FLASH[c.req.query('done') ?? '']}>
      <p class="a-back"><a href="/admin">← Admin home</a></p>
      <div class="a-head">
        <div>
          <h1>Booking shortcuts</h1>
          <p class="a-muted">These boxes sit at the top of the homepage so people can book in one tap.
            Each one has its own <strong>ad link</strong> — put it in your Facebook or Instagram ad, and people who tap the ad see that shortcut first.</p>
        </div>
        <a class="a-btn" href="/admin/shortcuts/new">+ Add a shortcut</a>
      </div>
      {list.length === 0 && <p class="a-card">No shortcuts yet. Add one to show it on the homepage.</p>}
      <ol class="a-list">
        {list.map((s, i) => {
          const st = shortcutStatus(s, today);
          const adLink = `${site}/go/${s.slug}`;
          return (
            <li class="a-card a-row">
              <div class="a-row-main">
                <span class={`a-pill is-${st}`}>{STATUS_LABEL[st]}</span>
                <h2>{s.heading}</h2>
                {s.detail && <p class="a-muted">{s.detail}</p>}
                <p class="a-small">Button “{s.button_label}” → <code>{s.target_url}</code></p>
                <p class="a-small">{dateWindow(s)}</p>
                <div class="a-copy">
                  <label class="a-small">Ad link <input readonly value={adLink} /></label>
                  <button type="button" class="a-btn a-btn-ghost" data-copy={adLink}>Copy</button>
                </div>
                <p class="a-small a-muted">{s.ad_visits} visits from the ad link · {s.book_clicks} taps on “{s.button_label}”</p>
              </div>
              <div class="a-row-actions">
                <a class="a-btn a-btn-ghost" href={`/admin/shortcuts/${s.id}`}>Edit</a>
                <form method="post" action={`/admin/shortcuts/${s.id}/move`}>
                  <input type="hidden" name="dir" value="up" />
                  <button class="a-btn a-btn-ghost" disabled={i === 0} aria-label={`Move “${s.heading}” up`}>↑</button>
                </form>
                <form method="post" action={`/admin/shortcuts/${s.id}/move`}>
                  <input type="hidden" name="dir" value="down" />
                  <button class="a-btn a-btn-ghost" disabled={i === list.length - 1} aria-label={`Move “${s.heading}” down`}>↓</button>
                </form>
              </div>
            </li>
          );
        })}
      </ol>
      <script dangerouslySetInnerHTML={{ __html: `document.addEventListener('click',e=>{const b=e.target.closest('[data-copy]');if(!b)return;navigator.clipboard.writeText(b.dataset.copy).then(()=>{b.textContent='Copied';setTimeout(()=>b.textContent='Copy',1500)})})` }} />
    </Page>
  ));
});

function dateWindow(s: Shortcut) {
  const f = (d: string) => formatDate(d, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  if (s.starts_on && s.ends_on) return `Shows ${f(s.starts_on)} – ${f(s.ends_on)}`;
  if (s.starts_on) return `Shows from ${f(s.starts_on)}`;
  if (s.ends_on) return `Shows until ${f(s.ends_on)}`;
  return 'Shows every day until you hide it';
}

async function renderForm(c: any, id: number | null, v: ShortcutInput, errors: Record<string, string> = {}, status = 200) {
  const choices = await linkChoices(c.env);
  const known = choices.some((ch) => ch.url === v.target_url);
  const err = (k: string) => errors[k] && <span class="a-error-text">{errors[k]}</span>;
  return html(c, (
    <Page title={id ? 'Edit shortcut' : 'New shortcut'} user={c.get('admin')}>
      <p class="a-back"><a href="/admin/shortcuts">← Booking shortcuts</a></p>
      <div class="a-split">
        <form class="a-card a-form" method="post" action={id ? `/admin/shortcuts/${id}` : '/admin/shortcuts/new'} id="sc-form">
          <h1>{id ? 'Edit shortcut' : 'New shortcut'}</h1>
          {Object.keys(errors).length > 0 && <p class="a-error" role="alert">Please fix the highlighted fields.</p>}
          <label>Main text <span class="a-hint">e.g. “Book 6 Weeks Class below”</span>
            <input name="heading" value={v.heading} maxlength={80} required data-preview="heading" />{err('heading')}</label>
          <label>Small text under it <span class="a-hint">Optional — dates, price or who it’s for</span>
            <input name="detail" value={v.detail} maxlength={140} data-preview="detail" />{err('detail')}</label>
          <label>Button text
            <input name="button_label" value={v.button_label} maxlength={30} required data-preview="button" />{err('button_label')}</label>
          <fieldset>
            <legend>Where the button goes</legend>
            <select id="target-pick" aria-label="Choose a page">
              {choices.map((ch) => <option value={ch.url} selected={ch.url === v.target_url}>{ch.label}</option>)}
              <option value="" selected={!known}>Another link…</option>
            </select>
            <input name="target_url" id="target-url" value={v.target_url} placeholder="/classes/hand-building or https://…" required />
            {err('target_url')}
          </fieldset>
          <fieldset>
            <legend>When to show it <span class="a-hint">Leave empty to show it every day</span></legend>
            <div class="a-two">
              <label>From<input type="date" name="starts_on" value={v.starts_on ?? ''} />{err('starts_on')}</label>
              <label>Until (last day)<input type="date" name="ends_on" value={v.ends_on ?? ''} />{err('ends_on')}</label>
            </div>
          </fieldset>
          <label>Ad link name <span class="a-hint">Your ad link will end in /go/<b>this-name</b></span>
            <input name="slug" value={v.slug} pattern="[a-zA-Z0-9-]{2,40}" required />{err('slug')}</label>
          <label class="a-check"><input type="checkbox" name="visible" checked={!!v.visible} /> Show on the website</label>
          <div class="a-actions">
            <button class="a-btn">Save</button>
            <a class="a-btn a-btn-ghost" href="/admin/shortcuts">Cancel</a>
          </div>
        </form>
        <aside class="a-preview" aria-label="Preview">
          <p class="a-small a-muted">Preview</p>
          <div class="sc-preview">
            <strong data-out="heading">{v.heading || 'Your text here'}</strong>
            <span data-out="detail">{v.detail}</span>
            <em data-out="button">{v.button_label || 'Book now'}</em>
          </div>
          {id && (
            <form method="post" action={`/admin/shortcuts/${id}/delete`} data-confirm="Delete this shortcut? Ads using its link will open the homepage instead.">
              <button class="a-btn a-btn-danger">Delete this shortcut</button>
            </form>
          )}
        </aside>
      </div>
      <script dangerouslySetInnerHTML={{ __html: `
        const pick=document.getElementById('target-pick'),url=document.getElementById('target-url');
        const sync=()=>{url.hidden=pick.value!=='';if(pick.value)url.value=pick.value;};
        pick.addEventListener('change',()=>{sync();if(!pick.value){url.value='';url.focus();}});sync();
        document.querySelectorAll('[data-preview]').forEach(i=>i.addEventListener('input',()=>{
          const o=document.querySelector('[data-out="'+i.dataset.preview+'"]');o.textContent=i.value||(i.dataset.preview==='heading'?'Your text here':i.dataset.preview==='button'?'Book now':'');}));
        const h=document.querySelector('[name=heading]'),s=document.querySelector('[name=slug]');
        if(!s.value)h.addEventListener('input',()=>{if(!s.dataset.touched)s.value=h.value.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,40)});
        s.addEventListener('input',()=>s.dataset.touched=1);
        document.querySelectorAll('form[data-confirm]').forEach(f=>f.addEventListener('submit',e=>{if(!confirm(f.dataset.confirm))e.preventDefault()}));` }} />
    </Page>
  ), status);
}

const EMPTY: ShortcutInput = { slug: '', heading: '', detail: '', button_label: 'Book now', target_url: '/classes/wheel-throwing', starts_on: null, ends_on: null, visible: 1 };

admin.get('/shortcuts/new', (c) => renderForm(c, null, EMPTY));
admin.get('/shortcuts/:id{[0-9]+}', async (c) => {
  const s = await getShortcut(c.env, Number(c.req.param('id')));
  if (!s) return c.redirect('/admin/shortcuts');
  return renderForm(c, s.id, s);
});

async function handleSave(c: any, id: number | null) {
  const { value, errors } = validateShortcut(await c.req.parseBody());
  if (Object.keys(errors).length) return renderForm(c, id, value, errors, 400);
  const res = await saveShortcut(c.env, id, value);
  if ('slugTaken' in res) return renderForm(c, id, value, { slug: 'Another shortcut already uses this ad link name.' }, 400);
  await audit(c, id ? 'update' : 'create', res.id, value);
  return c.redirect('/admin/shortcuts?done=saved');
}
admin.post('/shortcuts/new', (c) => handleSave(c, null));
admin.post('/shortcuts/:id{[0-9]+}', (c) => handleSave(c, Number(c.req.param('id'))));
admin.post('/shortcuts/:id{[0-9]+}/delete', async (c) => {
  const id = Number(c.req.param('id'));
  await deleteShortcut(c.env, id);
  await audit(c, 'delete', id, {});
  return c.redirect('/admin/shortcuts?done=deleted');
});
admin.post('/shortcuts/:id{[0-9]+}/move', async (c) => {
  const f = await c.req.parseBody();
  await moveShortcut(c.env, Number(c.req.param('id')), f.dir === 'up' ? 'up' : 'down');
  return c.redirect('/admin/shortcuts');
});

async function audit(c: any, action: string, id: number, detail: object) {
  await c.env.DB.prepare('INSERT INTO audit_log (actor, action, entity, entity_id, detail) VALUES (?, ?, ?, ?, ?)')
    .bind(c.get('admin').email, action, 'shortcut', String(id), JSON.stringify(detail)).run();
}

export default admin;
