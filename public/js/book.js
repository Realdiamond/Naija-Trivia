// Pottery by Tolu: the month calendar on booking pages.
// Taps are instant (no page reload). One month of times is fetched at a time; the next month is fetched in the
// background. Times refresh quietly after 5 minutes. The final check happens when the customer presses Continue.
(() => {
  const cal = document.querySelector('[data-cal]');
  const wrap = cal && cal.closest('.mc-wrap');
  const form = document.querySelector('form.co-form');
  if (!cal || !wrap || !form) return;

  const cfg = { src: cal.dataset.cal, kind: cal.dataset.kind, need: Number(cal.dataset.need) || 1, word: cal.dataset.word || 'time',
    within: cal.dataset.within === '' ? null : Number(cal.dataset.within), by: cal.dataset.by || null, distinct: cal.dataset.distinct === '1' };
  const multi = cfg.kind === 'package' && cfg.need > 1;
  const STALE = 5 * 60 * 1000;
  const months = new Map(); // "YYYY-MM" → { data, at }
  const first = JSON.parse(wrap.querySelector('script[data-month]').textContent);
  months.set(first.m, { data: first, at: Date.now() });
  const st = { m: first.m, date: null, picked: [] };

  // what the page arrived with (from the address, or from a form sent back)
  const h = (k) => form.querySelector('input[data-h="' + k + '"]');
  if (cfg.kind === 'package') form.querySelectorAll('[data-slots] input[name="s"]').forEach((i) => { const [d, t] = i.value.split('_'); st.picked.push({ date: d, time: t }); });
  else if (h('date') && h('date').value && h('time') && h('time').value) st.picked.push({ date: h('date').value, time: h('time').value });
  const sel = wrap.querySelector('.mc-d.is-sel');
  st.date = sel ? sel.dataset.d : (st.picked.length ? st.picked[st.picked.length - 1].date : null);

  // ---------------------------------------------------------------- helpers
  const pad = (n) => String(n).padStart(2, '0');
  const addDays = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  const fmtDate = (d, o) => new Intl.DateTimeFormat('en-CA', Object.assign({ timeZone: 'UTC' }, o)).format(new Date(d + 'T12:00:00Z'));
  const fmtTime = (t) => { const [hh, mm] = t.split(':').map(Number); const s = hh >= 12 ? 'pm' : 'am'; const h12 = hh % 12 || 12; return mm ? h12 + ':' + pad(mm) + ' ' + s : h12 + ' ' + s; };
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const same = (a, b) => a.date === b.date && a.time === b.time;
  const timesOn = (d) => { const m = months.get(d.slice(0, 7)); return (m && m.data.days[d]) || []; };
  const isPicked = (d, t) => st.picked.some((p) => p.date === d && p.time === t);
  const range = () => {
    const ds = st.picked.map((p) => p.date).sort();
    let lo = null, hi = cfg.by;
    if (multi && ds.length && cfg.within != null) { lo = addDays(ds[ds.length - 1], -cfg.within); const x = addDays(ds[0], cfg.within); hi = hi && hi < x ? hi : x; }
    return { lo, hi };
  };

  // ---------------------------------------------------------------- loading months
  async function load(m, quiet) {
    const have = months.get(m);
    if (have && Date.now() - have.at < STALE) return have.data;
    try {
      const r = await fetch(cfg.src + '?m=' + m, { headers: { Accept: 'application/json' }, credentials: 'same-origin' });
      if (!r.ok) return have ? have.data : null;
      const data = await r.json();
      months.set(m, { data, at: Date.now() });
      return data;
    } catch { if (!quiet) note('Couldn’t load the times. Please check your connection and try again.', true); return have ? have.data : null; }
  }
  const preload = (data) => { if (data && data.next && !months.has(data.next)) load(data.next, true); };

  // ---------------------------------------------------------------- drawing
  const note = (text, bad) => { const n = wrap.querySelector('[data-cal-note]'); n.textContent = text; n.classList.toggle('is-bad', !!bad); };
  function drawMonth() {
    const data = months.get(st.m).data;
    wrap.querySelector('.mc-month').textContent = data.label;
    const arrows = wrap.querySelector('.mc-arrows'); arrows.textContent = '';
    for (const [m, label, txt] of [[data.prev, 'Previous month', '‹'], [data.next, 'Next month', '›']]) {
      const a = el(m ? 'a' : 'span', 'mc-arrow' + (m ? '' : ' is-off'), txt);
      if (m) { a.href = '#when'; a.dataset.m = m; a.setAttribute('aria-label', label); } else a.setAttribute('aria-hidden', 'true');
      arrows.appendChild(a);
    }
    const grid = wrap.querySelector('.mc-grid');
    grid.querySelectorAll('.mc-d').forEach((x) => x.remove());
    const [y, mo] = data.m.split('-').map(Number);
    const firstWd = (new Date(Date.UTC(y, mo - 1, 1)).getUTCDay() + 6) % 7;
    const n = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    const { lo, hi } = range();
    const done = st.picked.length >= cfg.need && multi;
    for (let i = 0; i < firstWd; i++) { const s = el('span', 'mc-d is-out'); s.setAttribute('aria-hidden', 'true'); grid.appendChild(s); }
    for (let i = 1; i <= n; i++) {
      const d = data.m + '-' + pad(i);
      const free = (data.days[d] || []).filter((t) => t[2] > 0 && !isPicked(d, t[0]));
      const mine = st.picked.filter((p) => p.date === d).length;
      const blocked = (lo && d < lo) || (hi && d > hi) || (cfg.distinct && mine > 0);
      const ok = free.length > 0 && !blocked && !done;
      const cls = ['mc-d', mine ? 'is-picked' : ok ? 'is-yes' : 'is-no'];
      if (d === st.date) cls.push('is-sel');
      if (ok && free.reduce((a, t) => a + t[2], 0) <= 2) cls.push('is-low');
      if (multi && st.picked.length && ok) cls.push('is-win');
      const c = el(ok || mine ? 'a' : 'span', cls.join(' '), String(i));
      c.dataset.d = d;
      if (ok || mine) c.href = '#when';
      c.setAttribute('aria-label', fmtDate(d, { weekday: 'long', month: 'long', day: 'numeric' }) + (ok ? '' : mine ? ', picked' : ', not available'));
      if (mine && multi) c.appendChild(el('span', 'mc-tag', st.picked.map((p, k) => (p.date === d ? k + 1 : 0)).filter(Boolean).join(',')));
      grid.appendChild(c);
    }
  }
  function drawTimes() {
    const box = wrap.querySelector('[data-times]');
    box.textContent = '';
    box.hidden = !st.date;
    if (!st.date) return;
    const list = timesOn(st.date);
    const head = el('div', 'mc-times-h');
    head.append(el('h3', null, fmtDate(st.date, { weekday: 'short', month: 'short', day: 'numeric' })), el('span', null, list.length + ' time' + (list.length === 1 ? '' : 's') + (multi && !cfg.distinct ? ' · same day is fine' : '')));
    const grid = el('div', 'mc-tgrid');
    const done = multi && st.picked.length >= cfg.need;
    // one line for the time ("1 pm – 4 pm"), one for what matters next (spots left, full, …)
    const span = (t, e) => (e && e !== t ? fmtTime(t) + ' – ' + fmtTime(e) : fmtTime(t));
    for (const [t, e, left] of list) {
      const mineAt = st.picked.findIndex((p) => p.date === st.date && p.time === t);
      let b;
      if (multi && mineAt >= 0) { b = el('span', 'mc-t is-mine'); b.append(el('b', null, span(t, e)), el('small', null, 'Your ' + cfg.word + ' ' + (mineAt + 1))); }
      else if (left <= 0) { b = el('span', 'mc-t is-full'); b.append(el('b', null, span(t, e)), el('small', null, 'Full')); }
      else if (done) { b = el('span', 'mc-t is-full'); b.append(el('b', null, span(t, e)), el('small', null, left + ' left')); }
      else if (cfg.distinct && st.picked.some((p) => p.date === st.date)) { b = el('span', 'mc-t is-full'); b.append(el('b', null, span(t, e)), el('small', null, 'One ' + cfg.word + ' per day')); }
      else {
        b = el('a', 'mc-t' + (!multi && mineAt >= 0 ? ' is-sel' : '')); b.href = '#when'; b.dataset.t = t;
        b.append(el('b', null, span(t, e)), el('small', null, (left <= 3 ? 'Only ' : '') + left + ' spot' + (left === 1 ? '' : 's') + ' left'));
      }
      grid.appendChild(b);
    }
    box.append(head, grid);
  }
  function drawSessions() {
    const ol = wrap.querySelector('[data-sessions]');
    if (!ol) return;
    ol.textContent = '';
    const { hi } = range();
    for (let i = 0; i < cfg.need; i++) {
      const p = st.picked[i];
      const li = el('li', 'mc-sess' + (p ? ' is-done' : i === st.picked.length ? ' is-now' : ''));
      const txt = el('span', 'mc-sess-txt');
      if (p) txt.append(el('b', null, fmtDate(p.date, { weekday: 'short', month: 'short', day: 'numeric' }) + ' · ' + fmtTime(p.time)), el('small', null, cap(cfg.word) + ' ' + (i + 1)));
      else txt.append(el('b', null, cap(cfg.word) + ' ' + (i + 1)), el('small', null, i === st.picked.length ? (st.picked.length ? (hi ? 'Pick a day up to ' + fmtDate(hi, { weekday: 'short', month: 'short', day: 'numeric' }) : 'Pick a day') : cfg.within != null ? 'Then the rest within ' + cfg.within + ' days' : cfg.by ? 'Use all ' + cfg.need + ' by ' + fmtDate(cfg.by, { month: 'short', day: 'numeric' }) : 'Pick a day') : 'Next'));
      li.append(el('span', 'mc-n', p ? '✓' : String(i + 1)), txt);
      if (p) { const a = el('a', 'mc-chg', 'Change'); a.href = '#when'; a.dataset.remove = p.date + '_' + p.time; li.appendChild(a); }
      ol.appendChild(li);
    }
  }
  function syncForm() {
    const p0 = st.picked[0];
    if (h('date')) h('date').value = p0 ? p0.date : '';
    if (h('time')) h('time').value = p0 ? p0.time : '';
    const slots = form.querySelector('[data-slots]');
    if (slots && cfg.kind === 'package') { slots.textContent = ''; for (const p of st.picked) { const i = el('input'); i.type = 'hidden'; i.name = 's'; i.value = p.date + '_' + p.time; slots.appendChild(i); } }
    const ready = st.picked.length >= cfg.need;
    const text = st.picked.map((p) => fmtDate(p.date, { weekday: 'short', month: 'short', day: 'numeric' }) + ' · ' + fmtTime(p.time)).join(' & ');
    const line = form.querySelector('[data-picked]');
    if (line) { line.textContent = ''; if (ready) { line.append('You picked: ', el('b', null, text)); } else line.textContent = multi ? 'Pick all ' + cfg.need + ' ' + cfg.word + 's above to continue (' + st.picked.length + ' of ' + cfg.need + ' picked).' : 'Pick a date and time above to continue.'; line.classList.remove('is-bad'); }
    const sub = document.querySelector('.co-sum-sub'); if (sub && st.picked.length) sub.textContent = text;
    // no more people than places left at that time
    const seats = form.querySelector('select[name="seats"]');
    if (seats && p0) { const t = timesOn(p0.date).find((x) => x[0] === p0.time); const left = t ? t[2] : 99; [...seats.options].forEach((o) => { o.disabled = Number(o.value) > left; }); if (Number(seats.value) > left) seats.value = String(Math.max(1, left)); }
    // the address keeps the choices, so a reload shows the same thing
    const q = new URLSearchParams(); q.set('m', st.m); if (st.date) q.set('date', st.date);
    if (cfg.kind === 'package') st.picked.forEach((p) => q.append('s', p.date + '_' + p.time)); else if (p0) q.set('time', p0.time);
    history.replaceState(null, '', location.pathname + '?' + q.toString() + '#when');
  }
  const draw = () => { drawMonth(); drawTimes(); drawSessions(); syncForm(); };

  // ---------------------------------------------------------------- taps
  wrap.addEventListener('click', async (e) => {
    const a = e.target.closest('a'); if (!a || !wrap.contains(a)) return;
    if (a.dataset.m) { e.preventDefault(); a.setAttribute('aria-busy', 'true'); const data = await load(a.dataset.m); if (data) { st.m = data.m; st.date = null; draw(); preload(data); } return; }
    if (a.dataset.remove) { e.preventDefault(); const [d, t] = a.dataset.remove.split('_'); st.picked = st.picked.filter((p) => !(p.date === d && p.time === t)); st.date = d; draw(); return; }
    if (a.dataset.d) {
      e.preventDefault(); st.date = a.dataset.d;
      const free = timesOn(st.date).filter((t) => t[2] > 0 && !isPicked(st.date, t[0]));
      if (!multi && free.length === 1) st.picked = [{ date: st.date, time: free[0][0] }];
      draw(); wrap.querySelector('[data-times]').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); return;
    }
    if (a.dataset.t) {
      e.preventDefault(); const p = { date: st.date, time: a.dataset.t };
      if (multi) { if (!st.picked.some((x) => same(x, p)) && st.picked.length < cfg.need) st.picked.push(p); st.picked.sort((x, y) => (x.date + x.time).localeCompare(y.date + y.time)); }
      else st.picked = [p];
      note('Times update by themselves. Your spot is held as soon as you pay.');
      draw();
      if (st.picked.length >= cfg.need) form.querySelector('button[type="submit"]').scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  });

  // nothing is sent until every time is picked
  form.addEventListener('submit', (e) => {
    if (st.picked.length >= cfg.need) return;
    e.preventDefault();
    const line = form.querySelector('[data-picked]');
    if (line) { line.textContent = multi ? 'Please pick all ' + cfg.need + ' ' + cfg.word + 's first (' + st.picked.length + ' of ' + cfg.need + ' picked).' : 'Please pick a date and time first.'; line.classList.add('is-bad'); }
    wrap.scrollIntoView({ block: 'start', behavior: 'smooth' });
  });

  // ---------------------------------------------------------------- quiet refresh
  async function refresh() {
    const have = months.get(st.m);
    if (!have || Date.now() - have.at < STALE) return;
    const data = await load(st.m, true);
    if (!data) return;
    const gone = st.picked.filter((p) => p.date.slice(0, 7) === data.m && !(data.days[p.date] || []).some((t) => t[0] === p.time && t[2] > 0));
    if (gone.length) { st.picked = st.picked.filter((p) => !gone.includes(p)); note('Sorry — ' + (gone.length > 1 ? 'some times you picked' : 'a time you picked') + ' just filled up. Please pick another.', true); }
    draw();
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  window.addEventListener('focus', refresh);
  setInterval(refresh, 60 * 1000);

  draw();
  preload(first);
})();
