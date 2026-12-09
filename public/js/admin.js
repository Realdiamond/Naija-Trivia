// Studio admin scripts.

          document.addEventListener('click',e=>{const b=e.target.closest('[data-copy]');if(b){navigator.clipboard.writeText(b.dataset.copy).then(()=>{b.textContent='Copied';setTimeout(()=>b.textContent='Copy',1500)})}});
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
