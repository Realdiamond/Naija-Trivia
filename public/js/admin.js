// Studio admin scripts.

          document.addEventListener('click',e=>{const b=e.target.closest('[data-copy]');if(b){const t=b.querySelector('[data-copy-label]')||b;if(t.dataset.was==null)t.dataset.was=t.textContent;const say=(w)=>{t.textContent=w;clearTimeout(t._c);t._c=setTimeout(()=>{t.textContent=t.dataset.was},1500)};if(!navigator.clipboard){say('Copy failed');return}navigator.clipboard.writeText(b.dataset.copy).then(()=>say('Copied'),()=>say('Copy failed'))}});
          document.querySelectorAll('form[data-confirm]').forEach(f=>f.addEventListener('submit',e=>{if(!confirm(f.dataset.confirm))e.preventDefault()}));
          document.querySelectorAll('[data-check-all]').forEach(c=>c.addEventListener('change',()=>document.querySelectorAll('input[name=ids]').forEach(x=>x.checked=c.checked)));
// booking shortcut form
(()=>{const pick=document.getElementById('target-pick');if(!pick)return;
        const url=document.getElementById('target-url');
        const sync=()=>{url.hidden=pick.value!=='';if(pick.value)url.value=pick.value;};
        pick.addEventListener('change',()=>{sync();if(!pick.value){url.value='';url.focus();}});sync();
        document.querySelectorAll('[data-preview]').forEach(i=>i.addEventListener('input',()=>{const o=document.querySelector('[data-out="'+i.dataset.preview+'"]');o.textContent=i.value||(i.dataset.preview==='heading'?'Your text here':i.dataset.preview==='button'?'Book now':'');}));
        const h=document.querySelector('[name=heading]'),s=document.querySelector('[name=slug]');
        if(!s.value)h.addEventListener('input',()=>{if(!s.dataset.touched)s.value=h.value.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,40)});
        s.addEventListener('input',()=>s.dataset.touched=1);})();
// confirm before money-moving buttons
document.querySelectorAll('[data-confirm-click]').forEach((b) => b.addEventListener('click', (e) => { if (!confirm(b.dataset.confirmClick)) e.preventDefault(); }));

// choose-password page: the one-time code is in the link's #fragment (never sent to the server in the address)
(() => {
  const f = document.querySelector('form[data-setup]'); if (!f) return;
  const t = f.querySelector('[name=token]');
  if (!t.value && /^#[0-9a-f]{64}$/.test(location.hash)) { t.value = location.hash.slice(1); history.replaceState(null, '', location.pathname); }
  const intro = f.querySelector('[data-setup-intro]');
  const dead = () => { intro.textContent = 'This link has expired or was already used. Ask the studio owner for a new one.'; f.querySelectorAll('input,button').forEach((x) => (x.disabled = true)); };
  if (!t.value) return dead();
  fetch('/admin/setup/check', { method: 'POST', body: new URLSearchParams({ token: t.value }) }).then((r) => r.json()).then((j) => {
    if (!j.ok) return dead();
    intro.textContent = 'Choose a password for ' + j.email + '.';
  }).catch(() => {});
})();

// page editor: one shared "choose a photo" window
(() => {
  const dlg = document.getElementById('photo-dialog'); if (!dlg) return;
  let field = null;
  document.addEventListener('click', (e) => {
    const open = e.target.closest('[data-pick-photo]');
    if (open) { field = open.closest('[data-photo-field]'); dlg.showModal(); return; }
    if (e.target.closest('[data-close-dialog]')) return dlg.close();
    const ph = e.target.closest('#photo-dialog [data-photo-id]');
    if (ph && field) {
      field.querySelector('input[type=hidden]').value = ph.dataset.photoId;
      const img = field.querySelector('img'); const src = ph.querySelector('img');
      img.hidden = !src; if (src) img.src = src.src;
      dlg.close();
    }
  });
})();
// read-only boxes with a link to copy: one tap selects it all
document.querySelectorAll('[data-select-all]').forEach(function(el){el.addEventListener('focus',function(){el.select()});el.addEventListener('click',function(){el.select()})});

// printed gift cards: the print sheet's button
document.querySelectorAll('[data-print]').forEach((b) => b.addEventListener('click', () => window.print()));

// days off form: show only the fields that apply (who is off, dates, "stop repeating", hours)
(() => {
  const f = document.querySelector('form[data-dayoff]'); if (!f) return;
  const sync = () => {
    const scope = (f.querySelector('input[name=scope]:checked') || f.querySelector('input[name=scope]') || {}).value;
    f.querySelectorAll('[data-for]').forEach((r) => { r.hidden = r.dataset.for !== scope; });
    const auto = f.querySelector('input[name=auto]:checked');
    f.querySelectorAll('[data-dates]').forEach((r) => { r.hidden = !!(auto && auto.value === 'on'); });
    const rep = f.querySelector('select[name=repeats]');
    f.querySelectorAll('[data-until]').forEach((r) => { r.hidden = !rep || rep.value === 'none'; });
    const hours = f.querySelector('input[name=hours]');
    f.querySelectorAll('input[name=start_time], input[name=end_time]').forEach((i) => { i.disabled = !hours.checked; });
  };
  f.addEventListener('change', sync); sync();
})();

// ---------------------------------------------------------------- layout: colours, pop-up menus, search key, phone menu
(() => {
  const root = document.documentElement;
  const mark = () => document.querySelectorAll('[data-theme-set]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.themeSet === (root.dataset.theme || 'light'))));
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-theme-set]');
    if (t) { root.dataset.theme = t.dataset.themeSet; try { localStorage.setItem('pbt-admin-theme', t.dataset.themeSet); } catch (err) { /* storage blocked: this page only */ } mark(); return; }
    // a click outside an open menu (+ New, account) closes it
    document.querySelectorAll('details.wpa-pop[open]').forEach((d) => { if (!d.contains(e.target)) d.removeAttribute('open'); });
  });
  mark();
  const toggle = document.getElementById('wpa-nav-toggle');
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.querySelectorAll('details.wpa-pop[open]').forEach((d) => { d.removeAttribute('open'); d.querySelector('summary').focus(); });
      if (toggle && toggle.checked) toggle.checked = false;
    }
    // "/" jumps to the search box (not while typing)
    if (e.key === '/' && !e.metaKey && !e.ctrlKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) && !document.activeElement.isContentEditable) {
      const s = document.querySelector('.wpa-find input'); if (s && s.offsetParent) { e.preventDefault(); s.focus(); }
    }
  });
  // the phone's Menu tab is a label: Enter / Space open it too
  document.querySelectorAll('.wpa-tab-menu').forEach((l) => l.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle.checked = !toggle.checked; } }));
  // the drawer shows the open section (long menus scroll)
  const cur = document.querySelector('.wpa-side li.is-open'); if (cur && cur.scrollIntoView) { const box = document.querySelector('.wpa-side-scroll'); if (box && cur.offsetTop > box.clientHeight - 80) box.scrollTop = cur.offsetTop - 120; }
})();

// dashboard numbers count up once (skipped when the device asks for less motion)
(() => {
  const els = document.querySelectorAll('[data-count]');
  if (!els.length || !window.requestAnimationFrame || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const fmt = (n, money) => (money ? 'CA$' + Math.round(n / 100).toLocaleString('en-CA') : String(Math.round(n)));
  els.forEach((el) => {
    const end = Number(el.dataset.count); if (!Number.isFinite(end) || end <= 0) return;
    const finalText = el.textContent, money = !!el.dataset.money, t0 = performance.now(), dur = 600;
    const step = (t) => {
      const p = Math.min(1, (t - t0) / dur), v = end * (1 - Math.pow(1 - p, 3));
      el.textContent = p < 1 ? fmt(v, money) : finalText;
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
})();

// PC menu: close it to a slim icon bar and open it again (remembered on this computer).
// While closed, pointing at an icon shows its name (and its sub-pages) next to the bar.
(() => {
  const root = document.documentElement;
  const btn = document.querySelector('[data-nav-fold]'); if (!btn) return;
  const sync = () => {
    const folded = root.dataset.nav === 'folded';
    btn.setAttribute('aria-expanded', String(!folded));
    btn.setAttribute('aria-label', folded ? 'Open the menu' : 'Close the menu');
    btn.querySelector('span').textContent = folded ? 'Open menu' : 'Close menu';
  };
  btn.addEventListener('click', () => {
    if (root.dataset.nav === 'folded') delete root.dataset.nav; else root.dataset.nav = 'folded';
    try { localStorage.setItem('pbt-admin-nav', root.dataset.nav === 'folded' ? 'folded' : 'open'); } catch (err) { /* storage blocked: this page only */ }
    sync();
  });
  sync();
  const place = (e) => { const li = e.target.closest && e.target.closest('.wpa-side li'); if (li && root.dataset.nav === 'folded') li.style.setProperty('--fy', li.getBoundingClientRect().top + 'px'); };
  const side = document.querySelector('.wpa-side');
  if (side) { side.addEventListener('mouseover', place); side.addEventListener('focusin', place); }
})();
