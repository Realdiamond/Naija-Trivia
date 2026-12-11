// Pottery by Tolu — site scripts (no inline scripts, so the Content-Security-Policy can forbid them).

// Problems a customer would never tell us about go to the site log (Admin → Site log), so a phone call can be traced.
// At most 5 reports per page, each kind once. Other scripts call window.pbtLog(kind, message, { order, email, detail }).
window.pbtLog = (() => {
  let sent = 0; const seen = new Set();
  return (event, message, extra) => {
    try {
      const key = event + '|' + (message || '');
      if (sent >= 5 || seen.has(key)) return;
      seen.add(key); sent++;
      const body = Object.assign({ event, message: String(message || '').slice(0, 300), page: location.pathname }, extra || {});
      fetch('/api/log', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', keepalive: true, body: JSON.stringify(body) }).catch(() => {});
    } catch (e) { /* reporting must never break the page */ }
  };
})();
window.addEventListener('error', (e) => {
  const file = (e.filename || '').replace(location.origin, '');
  if (!e.message || e.message === 'Script error.' || (e.filename && !e.filename.startsWith(location.origin))) return; // other sites' scripts and browser add-ons
  window.pbtLog('js_error', e.message + (file ? ' (' + file + ':' + e.lineno + ')' : ''));
});
window.addEventListener('unhandledrejection', (e) => {
  const r = e.reason; const m = r && r.message ? r.message : String(r || '');
  if (m) window.pbtLog('js_error', 'Unfinished task: ' + m.slice(0, 200));
});

// menu
// the menu opens right under the header (measured before it opens, so it never jumps), and fades out when closed
document.querySelectorAll('.mobile-nav').forEach((d) => {
  const sum = d.querySelector('summary'), head = d.closest('.site-header') || d.closest('.header-inner');
  const place = () => document.documentElement.style.setProperty('--menu-top', Math.max(56, Math.round(head.getBoundingClientRect().bottom)) + 'px');
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const close = () => {
    if (!d.open || d.classList.contains('is-closing')) return;
    if (calm()) { d.open = false; return; }
    d.classList.add('is-closing');
    setTimeout(() => { d.open = false; d.classList.remove('is-closing'); }, 170);
  };
  sum.addEventListener('click', (e) => { if (d.open) { e.preventDefault(); close(); } else place(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && d.open) { close(); sum.focus(); } });
  addEventListener('resize', () => { if (d.open) place(); });
  // keep the page behind still while the menu is open (only the menu's own list scrolls)
  const still = (e) => { if (d.open && !e.target.closest?.('.mobile-nav nav ul')) e.preventDefault(); };
  addEventListener('wheel', still, { passive: false });
  addEventListener('touchmove', still, { passive: false });
});

// class/event booking card
(()=>{const card=document.querySelector('[data-booking]');if(!card)return;
const bar=document.querySelector('[data-bar]');
const set=(root,f,v)=>root&&root.querySelectorAll('[data-f="'+f+'"]').forEach(el=>{if(f==='lines'){el.innerHTML='';v.forEach(t=>{const li=document.createElement('li');li.textContent=t;el.appendChild(li)})}else if(f==='weeks'){el.hidden=!v.length;const h=el.querySelector('.bk-weeks-h'),ol=el.querySelector('ol');if(h)h.textContent=v.length+'-Week Program';ol.innerHTML='';v.forEach(t=>{const[a,b]=t.split('|');const li=document.createElement('li'),d=document.createElement('b');d.textContent=b;li.append(a+': ',d);ol.appendChild(li)})}else if(f==='status'){el.hidden=!v;if(v){el.textContent=v.text;el.className='bk-status is-'+v.tone}}else if(f==='cta'){el.href=v}else el.textContent=v});
card.querySelectorAll('.bk-pill').forEach((p, idx) => p.addEventListener('click', e => { e.preventDefault(); card.querySelectorAll('.bk-pill').forEach(x => { x.classList.remove('is-on'); x.setAttribute('aria-checked', 'false') }); p.classList.add('is-on'); p.setAttribute('aria-checked', 'true');
const o = JSON.parse(p.dataset.opt); set(card, 'title', o.title); set(card, 'lines', o.lines); set(card, 'weeks', o.weeks || []); set(card, 'status', o.status); set(card, 'price', o.price); set(card, 'unit', o.unit); set(card, 'cta', o.href); set(card, 'ctatext', o.cta);
card.querySelectorAll('[data-cohort-cal]').forEach((el, i) => { el.hidden = i !== idx; });
if (bar) { set(bar, 'price', o.price); set(bar, 'unit', o.unit); bar.querySelector('[data-f="cta"]').href = o.href } }));
// class-page calendar: one month at a time (the arrows switch months); tapping a class day shows that session.
card.querySelectorAll('[data-cohort-cal]').forEach(cal => {
  const months = [...cal.querySelectorAll('.mc[data-month]')];
  let mi = 0;
  const show = (n) => { mi = Math.max(0, Math.min(months.length - 1, n)); months.forEach((m, i) => { m.hidden = i !== mi; }); };
  if (months.length > 1) show(0); // without JavaScript every month shows at once
  cal.addEventListener('click', e => {
    const prev = e.target.closest('[data-cal-prev]'), next = e.target.closest('[data-cal-next]');
    if (prev) { show(mi - 1); return; }
    if (next) { show(mi + 1); return; }
    const day = e.target.closest('button.mc-d.is-yes');
    if (!day) return;
    cal.querySelectorAll('button.mc-d.is-yes').forEach(x => x.classList.remove('is-picked'));
    day.classList.add('is-picked');
    const sel = cal.querySelector('[data-sel]');
    if (sel) sel.textContent = `Week ${day.dataset.week} · ${day.dataset.day} · ${day.dataset.time}${day.dataset.staff ? ' · ' + day.dataset.staff : ''}${day.dataset.moved ? ' · ' + day.dataset.moved : ''}`;
    cal.querySelectorAll('.bk-cal-sessions li').forEach(li => li.classList.toggle('is-sel', li.dataset.week === day.dataset.week));
  });
});
if (bar && 'IntersectionObserver' in window) { bar.hidden = false; new IntersectionObserver(([en]) => bar.classList.toggle('is-shown', !en.isIntersecting && en.boundingClientRect.top < 0), { threshold: 0 }).observe(card) }
const on=card.querySelector('.bk-pill.is-on');if(on){const o=JSON.parse(on.dataset.opt);if(bar){bar.querySelector('[data-f="cta"]').href=o.href;set(bar,'price',o.price);set(bar,'unit',o.unit)}}})();

// open studio picker
(()=>{const card=document.querySelector('[data-os]');if(!card)return;const picks=JSON.parse(card.dataset.picks);
const st={line:card.querySelector('.os2-line.is-on')?.dataset.v};const g=n=>card.querySelector('[data-group="'+n+'"]');
const pill=(v,label,on)=>{const a=document.createElement('a');a.href='#book';a.className='bk-pill'+(on?' is-on':'');a.dataset.v=v;a.innerHTML='<span class="bk-pill-big"></span>';a.firstChild.textContent=label;return a};
function render(){const ofLine=picks.filter(p=>p.line===st.line);const sizes=[...new Set(ofLine.map(p=>p.size))];if(!sizes.includes(st.size))st.size=sizes[0];
const ofSize=ofLine.filter(p=>p.size===st.size);const tods=[...new Set(ofSize.map(p=>p.tod))];if(!tods.includes(st.tod))st.tod=tods.includes('evening')?'evening':tods[0];
g('size').replaceChildren(...sizes.map(s=>pill(s,s,s===st.size)));g('tod').replaceChildren(...['morning','evening'].filter(t=>tods.includes(t)).map(t=>pill(t,t[0].toUpperCase()+t.slice(1),t===st.tod)));
card.querySelectorAll('.os2-line').forEach(a=>a.classList.toggle('is-on',a.dataset.v===st.line));
const p=ofSize.find(x=>x.tod===st.tod);card.querySelector('[data-f=title]').textContent=p.title;const ul=card.querySelector('[data-f=lines]');ul.replaceChildren(...p.rules.map(r=>{const li=document.createElement('li');li.textContent=r;return li}));
card.querySelector('[data-f=price]').textContent=p.price;card.querySelector('[data-f=cta]').href='/book/package/'+p.slug}
card.addEventListener('click',e=>{const a=e.target.closest('.bk-pill');if(!a)return;e.preventDefault();const grp=a.parentElement.dataset.group;st[grp]=a.dataset.v;render()});render()})();

// gift card picker
(()=>{const f=document.querySelector('[data-gc]');if(!f)return;const cu=f.querySelector('.gc2-custom'),inp=cu.querySelector('input');
const upd=()=>{const v=f.querySelector('input[name=amount]:checked').value;f.querySelectorAll('.bk-pill').forEach(l=>l.classList.toggle('is-on',l.querySelector('input').checked));
cu.hidden=v!=='custom';const amt=v==='custom'?(inp.value||'—'):v;document.querySelectorAll('[data-preview]').forEach(e=>e.textContent='$'+amt);f.querySelector('[data-total]').textContent='$'+amt;if(v==='custom')inp.focus()};
f.addEventListener('change',upd);inp.addEventListener('input',upd);
f.addEventListener('submit',e=>{const v=f.querySelector('input[name=amount]:checked').value;if(v==='custom'){const n=Number(inp.value);if(!(n>=25&&n<=1000)){e.preventDefault();inp.setCustomValidity('Choose an amount from $25 to $1000');inp.reportValidity();return}inp.setCustomValidity('')}});})();
// Google Analytics (only when a measurement ID is set in Settings → Google)
(function(){var id=document.documentElement.getAttribute('data-ga');if(!id)return;window.dataLayer=window.dataLayer||[];function gtag(){window.dataLayer.push(arguments)}window.gtag=gtag;gtag('js',new Date());gtag('config',id,{anonymize_ip:true})})();
