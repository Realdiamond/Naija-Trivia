// Settings → Notifications → one email: a simple text editor (or the HTML), shortcuts to click in, and a live preview.
// The preview is a sandboxed frame (no scripts). The server cleans the HTML again when it is saved.
(() => {
  const form = document.getElementById('nt-form');
  const bootEl = document.getElementById('nt-boot');
  if (!form || !bootEl) return;
  const boot = JSON.parse(bootEl.textContent || '{}');
  const vars = boot.vars || {};
  const known = new Set(boot.known || []);
  const $ = (s, el = document) => el.querySelector(s);
  const subject = $('#nt-subject'), code = $('#nt-html'), rich = $('.nt-rich'), toolbar = $('.nt-toolbar'), linkbar = $('.nt-linkbar');
  const frame = $('.nt-frame'), subjOut = $('[data-nt-subject]'), warn = $('.nt-warn'), dirtyTag = $('.nt-dirty');
  let mode = 'html';
  let lastTarget = null; // where the next shortcut goes: the subject, the text editor or the HTML box
  let savedRange = null;

  // ---------------------------------------------------------------- cleaning (same rules as the server)
  const TAGS = new Set(['P', 'BR', 'STRONG', 'B', 'EM', 'I', 'U', 'S', 'A', 'UL', 'OL', 'LI', 'H1', 'H2', 'H3', 'H4', 'BLOCKQUOTE', 'HR', 'DIV', 'SPAN', 'IMG',
    'TABLE', 'THEAD', 'TBODY', 'TR', 'TD', 'TH', 'SMALL', 'SUP', 'SUB', 'CENTER']);
  const DROP = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'NOSCRIPT', 'TEMPLATE', 'TEXTAREA', 'SELECT', 'SVG', 'MATH', 'HEAD', 'TITLE', 'FORM', 'INPUT', 'BUTTON', 'LINK', 'META', 'BASE']);
  const ATTRS = { A: ['href', 'target', 'rel', 'title'], IMG: ['src', 'alt', 'width', 'height'], TD: ['colspan', 'rowspan', 'align', 'valign', 'width'], TH: ['colspan', 'rowspan', 'align', 'valign', 'width'], TABLE: ['width', 'cellpadding', 'cellspacing', 'border', 'align'] };
  const okUrl = (v, img) => {
    const s = String(v || '').replace(/[\u0000- \u007f-\u009f]/g, '');
    return /^%[a-z_]+%$/.test(s) || /^https:\/\//i.test(s) || (!img && /^(http:\/\/|mailto:|tel:|#)/i.test(s)) || /^\/(?!\/)/.test(s);
  };
  function clean(html) {
    const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html'); // inert: nothing runs or loads
    const walk = (node) => {
      for (const el of [...node.children]) {
        if (DROP.has(el.tagName)) { el.remove(); continue; }
        walk(el);
        if (!TAGS.has(el.tagName)) { el.replaceWith(...el.childNodes); continue; }
        const allowed = ATTRS[el.tagName] || [];
        for (const a of [...el.attributes]) {
          const n = a.name.toLowerCase();
          if (n === 'style') { if (/url\s*\(|expression|javascript:|@import|behavior/i.test(a.value)) el.removeAttribute(a.name); continue; }
          if (!allowed.includes(n) || ((n === 'href' || n === 'src') && !okUrl(a.value, n === 'src'))) el.removeAttribute(a.name);
        }
        if (el.tagName === 'IMG' && !el.getAttribute('src')) el.remove();
      }
    };
    walk(doc.body);
    return doc.body.innerHTML;
  }
  const fill = (tpl) => tpl.replace(/%([a-z_]+)%/g, (m, k) => (k in vars ? vars[k] : ''));
  const plain = (s) => { const d = new DOMParser().parseFromString(`<body>${s}</body>`, 'text/html'); return d.body.textContent || ''; };

  // ---------------------------------------------------------------- preview
  let timer = 0;
  function preview() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const body = fill(clean(currentHtml()));
      frame.srcdoc = `<!doctype html><meta charset="utf-8"><body style="margin:0;padding:20px;background:#fff">${boot.top}${body}${boot.extraLink || ''}${boot.bottom}</body>`;
      subjOut.textContent = plain(fill(subject.value)).trim() || '(no subject)';
      const unknown = [...new Set([...(subject.value + currentHtml()).matchAll(/%([a-z_]+)%/g)].map((m) => m[1]).filter((k) => !known.has(k)))];
      warn.hidden = !unknown.length;
      warn.textContent = unknown.length ? `This email can’t fill ${unknown.map((k) => `%${k}%`).join(', ')}: ${unknown.length > 1 ? 'they' : 'it'} will be left empty. Pick from the shortcuts instead.` : '';
    }, 120);
  }
  const currentHtml = () => (mode === 'visual' ? rich.innerHTML : code.value);
  const sync = () => { if (mode === 'visual') code.value = rich.innerHTML; };

  // ---------------------------------------------------------------- unsaved changes
  let dirty = false, submitting = false;
  const markDirty = () => { if (!dirty) { dirty = true; dirtyTag.hidden = false; } };
  window.addEventListener('beforeunload', (e) => { if (dirty && !submitting) { e.preventDefault(); e.returnValue = ''; } });
  form.addEventListener('submit', () => { sync(); submitting = true; });
  form.addEventListener('change', markDirty);

  // ---------------------------------------------------------------- Text / HTML
  const modeBtns = form.querySelectorAll('[data-nt-mode]');
  function setMode(m) {
    if (m === mode) return;
    if (m === 'visual') { rich.innerHTML = clean(code.value); } else { code.value = rich.innerHTML; }
    mode = m;
    rich.hidden = toolbar.hidden = m !== 'visual';
    code.hidden = m === 'visual';
    if (m !== 'visual') linkbar.hidden = true;
    modeBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.ntMode === m)));
    lastTarget = m === 'visual' ? rich : code;
  }
  modeBtns.forEach((b) => b.addEventListener('click', () => setMode(b.dataset.ntMode)));
  try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch { /* older browsers */ }
  setMode('visual');

  // ---------------------------------------------------------------- remember where the cursor is
  [subject, code, rich].forEach((el) => el.addEventListener('focus', () => { lastTarget = el; }));
  document.addEventListener('selectionchange', () => {
    const sel = document.getSelection();
    if (sel && sel.rangeCount && rich.contains(sel.anchorNode)) savedRange = sel.getRangeAt(0).cloneRange();
  });
  function restoreRange() {
    rich.focus();
    const sel = document.getSelection();
    sel.removeAllRanges();
    if (savedRange && rich.contains(savedRange.startContainer)) sel.addRange(savedRange);
    else { const r = document.createRange(); r.selectNodeContents(rich); r.collapse(false); sel.addRange(r); }
  }

  rich.addEventListener('input', () => { sync(); markDirty(); preview(); });
  code.addEventListener('input', () => { markDirty(); preview(); });
  subject.addEventListener('input', () => { markDirty(); preview(); });
  // pasted text comes in as plain text (no hidden formatting from Word or other websites)
  rich.addEventListener('paste', (e) => {
    const text = e.clipboardData && e.clipboardData.getData('text/plain');
    if (text == null) return;
    e.preventDefault();
    document.execCommand('insertText', false, text);
  });

  // ---------------------------------------------------------------- toolbar
  toolbar.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); }); // keep the selection in the text
  toolbar.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.hasAttribute('data-nt-link')) { openLink(); return; }
    restoreRange();
    document.execCommand(b.dataset.cmd, false, b.dataset.val ? `<${b.dataset.val}>` : null);
    sync(); markDirty(); preview();
  });

  // links: a small bar under the toolbar instead of a pop-up
  const linkInput = $('input', linkbar);
  function openLink() {
    linkbar.hidden = false;
    const a = savedRange && (savedRange.startContainer.parentElement || {}).closest ? savedRange.startContainer.parentElement.closest('a') : null;
    linkInput.value = a ? a.getAttribute('href') || '' : '';
    linkInput.setCustomValidity('');
    linkInput.focus();
  }
  function addLink() {
    const url = linkInput.value.trim();
    if (!okUrl(url, false) || !url) { linkInput.setCustomValidity('Use an address starting with https://, mailto: or a shortcut like %booking_link%'); linkInput.reportValidity(); return; }
    restoreRange();
    const sel = document.getSelection();
    if (sel.isCollapsed) {
      const a = document.createElement('a'); a.href = url; a.textContent = url.startsWith('%') ? 'View your booking' : url.replace(/^mailto:/, '');
      document.execCommand('insertHTML', false, a.outerHTML);
    } else document.execCommand('createLink', false, url);
    linkbar.hidden = true;
    sync(); markDirty(); preview();
  }
  $('[data-nt-link-ok]', linkbar).addEventListener('click', addLink);
  $('[data-nt-link-cancel]', linkbar).addEventListener('click', () => { linkbar.hidden = true; restoreRange(); });
  linkInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addLink(); } if (e.key === 'Escape') { linkbar.hidden = true; restoreRange(); } });
  linkInput.addEventListener('input', () => linkInput.setCustomValidity(''));

  // ---------------------------------------------------------------- shortcuts
  const picker = $('.nt-picker');
  picker.addEventListener('mousedown', (e) => { if (e.target.closest('.nt-chip')) e.preventDefault(); });
  picker.addEventListener('click', (e) => {
    const chip = e.target.closest('.nt-chip');
    if (!chip) return;
    const text = `%${chip.dataset.ph}%`;
    const target = lastTarget || (mode === 'visual' ? rich : code);
    if (target === rich) {
      restoreRange();
      document.execCommand('insertText', false, text);
      sync();
    } else {
      target.focus();
      const s = target.selectionStart ?? target.value.length, en = target.selectionEnd ?? s;
      target.setRangeText(text, s, en, 'end');
    }
    chip.classList.add('is-added');
    setTimeout(() => chip.classList.remove('is-added'), 700);
    markDirty(); preview();
  });
  const find = $('.nt-find'), none = $('.nt-none');
  find.addEventListener('input', () => {
    const q = find.value.trim().toLowerCase();
    let any = false;
    picker.querySelectorAll('.nt-pick-group').forEach((g) => {
      let shown = 0;
      g.querySelectorAll('li').forEach((li) => { const hit = !q || li.textContent.toLowerCase().includes(q); li.hidden = !hit; if (hit) shown++; });
      g.hidden = !shown; if (shown) any = true;
    });
    none.hidden = any;
  });
  if (matchMedia('(max-width: 1100px)').matches) picker.removeAttribute('open'); // on small screens it starts folded under the editor

  // ---------------------------------------------------------------- preview size
  const wrapEl = $('.nt-frame-wrap');
  form.querySelectorAll('[data-nt-size]').forEach((b) => b.addEventListener('click', () => {
    wrapEl.classList.toggle('is-phone', b.dataset.ntSize === 'phone');
    form.querySelectorAll('[data-nt-size]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  }));

  preview();
})();
