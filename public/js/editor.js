// Visual page editor (admin). The real page loads in a frame on the left; clicking its words or photos opens them
// in the panel on the right. Each change updates the page at once, is saved as a private draft a moment later,
// and goes live only on Publish. The server merges every draft into the live page (src/lib/pagedraft.ts),
// so this script can only change words, lists, photos, links and which sections show.
(() => {
  'use strict';
  const B = JSON.parse(document.getElementById('ve-boot').textContent);
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const strip = (x) => Array.isArray(x) ? x.map(strip) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).filter(([k]) => k !== '_src').map(([k, v]) => [k, strip(v)])) : x;
  const same = (a, b) => JSON.stringify(strip(a)) === JSON.stringify(strip(b));
  const plain = (s) => String(s ?? '').replace(/\*/g, '');
  const norm = (s) => plain(s).replace(/[\s ]+/g, ' ').trim();
  const getAt = (o, p) => p.reduce((t, k) => (t == null ? t : t[k]), o);
  const setAt = (o, p, v) => { const t = getAt(o, p.slice(0, -1)); if (t != null) t[p[p.length - 1]] = v; };
  const samePath = (a, b) => a.length === b.length && a.every((x, i) => String(x) === String(b[i]));
  const startsWith = (p, pre) => pre.length <= p.length && pre.every((x, i) => String(x) === String(p[i]));

  // ---- the same rules the server uses (src/lib/pagedraft.ts)
  const LINK = /^(\/(?!\/)[A-Za-z0-9/_#?=&.%-]*|https:\/\/[^\s"<>]+|mailto:[^\s"<>]+|tel:[+\d][\d\s()-]*)$/;
  const PHOTO_KEYS = new Set(['image_id', 'inset_image_id']);
  const PHOTO_LISTS = new Set(['image_ids', 'media_ids']);
  const LIST_KEYS = new Set(['overview', 'included', 'paragraphs', 'policy', 'how', 'focus', 'story', 'chips', 'points', 'facts_text', 'more', 'lines', 'images', 'instructorBio']);
  const FIXED = /^(book|parent|type|kind|kinds|family|levelLike|limit|fromPrice|accent|price_from)$|(_id|_ids|slug|slugs)$/;
  const isLineList = (a, k) => a.every((x) => typeof x === 'string') && (LIST_KEYS.has(k) || a.length > 2);
  const isObjList = (a) => a.length > 0 && a.every((x) => x && typeof x === 'object' && !Array.isArray(x));
  const isPairs = (a) => a.length > 0 && a.every((x) => Array.isArray(x) && x.length === 2 && x.every((y) => typeof y === 'string'));
  const isTuples = (a) => a.length > 0 && a.every((x) => Array.isArray(x) && x.length === 2 && typeof x[0] === 'string' && Array.isArray(x[1]));
  const LONG = /^(intro|lead|body|text|quote|note|bio|foot|formNote|priceNote|story|closing|answer|a|description|meta)$/;
  const PARA = new Set(['overview', 'paragraphs', 'policy', 'story', 'instructorBio', 'more', 'how', 'focus', 'points']);
  const HEADINGS = /^(heading|title)$|Title$/;

  // ---- plain names for what the client sees
  const NAMES = {
    heading: 'Title', title: 'Title', subheading: 'Subtitle', eyebrow: 'Small line above the title', intro: 'Intro', lead: 'Intro', body: 'Text', text: 'Text',
    quote: 'Quote', note: 'Note under the boxes', overview: 'About text', facts: 'Fact boxes', included: 'What’s included', includedTitle: '“What’s included” heading',
    details: 'Course Info', 'details.title': 'Course Info heading', 'details.summary': 'Course Info length', 'details.paragraphs': 'Course Info text',
    'details.policyTitle': 'Policy heading', 'details.policy': 'Policy text', priceNote: 'Price note', instructorBio: 'Instructor bio', chips: 'Tags', label: 'Small label',
    cards: 'Cards', href: 'Link', primary: 'Main button', secondary: 'Second button', 'primary.label': 'Button words', 'secondary.label': 'Button words',
    'primary.href': 'Button goes to', 'secondary.href': 'Button goes to', cta: 'Button', 'cta.label': 'Button words', 'cta.href': 'Button goes to', image_id: 'Photo',
    inset_image_id: 'Small photo', image_ids: 'Photos', media_ids: 'Photos', groups: 'Groups', items: 'Items', faq: 'Questions & answers', sections: 'Sections',
    steps: 'Steps', hide: 'Show or hide boxes', foot: 'Small print', formNote: 'Note under the form', q: 'Question', a: 'Answer', question: 'Question', answer: 'Answer', more: 'More text', points: 'Points',
    brand: 'Name on the card', place: 'Small line, top right', kicker: 'Small line above the title', never: 'Words next to the amount', desc: 'Description', code_label: 'Label above the code',
    use_text: 'How to use it', contact_title: 'Contact heading', lines: 'Contact lines', email_title: 'E-gift card: title', email_text: 'E-gift card: text',
    printed_title: 'Printed card: title', printed_text: 'Printed card: text', printed_note: 'Note under the choice', ready_title: 'After paying: title', ready_text: 'After paying: text',
  };
  const SECTION_NAMES = { hero: 'Top of the page', content: 'Page content', header: 'Page heading', cards: 'Cards', upcoming: 'Next start dates', ways: 'Our services',
    about: 'About Tolu', gallery: 'Recent work', gift: 'Gift cards', visit: 'Visit the studio', marquee: 'Scrolling words', card: 'The printed card', checkout: 'Gift card checkout' };
  const human = (k) => {
    const s = String(k).replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
    if (/ title$/.test(s) && s !== 'title') return `“${s.slice(0, -6).replace(/^./, (c) => c.toUpperCase())}” heading`;
    return s.replace(/^./, (c) => c.toUpperCase());
  };
  const keysOf = (p) => p.filter((k) => typeof k === 'string' && !/^\d+$/.test(k));
  const nameOf = (p) => { const k = keysOf(p); const a = k[k.length - 1], b = k[k.length - 2]; return NAMES[`${b}.${a}`] || NAMES[a] || human(a ?? ''); };
  const itemName = (it, i) => { const t = it && typeof it === 'object' && !Array.isArray(it) ? (it.title || it.label || it.heading || it.q || it.question || it.name) : Array.isArray(it) ? it[0] : ''; return norm(t) || `Item ${i + 1}`; };
  const secName = (s) => SECTION_NAMES[s.key] || human(s.key);

  const ICON = {
    title: '<svg viewBox="0 0 20 20"><path d="M5 4v12M15 4v12M5 10h10"/></svg>',
    text: '<svg viewBox="0 0 20 20"><path d="M4 5.5h12M4 10h12M4 14.5h7"/></svg>',
    list: '<svg viewBox="0 0 20 20"><path d="M8 5.5h8M8 10h8M8 14.5h8"/><circle cx="4.5" cy="5.5" r=".8"/><circle cx="4.5" cy="10" r=".8"/><circle cx="4.5" cy="14.5" r=".8"/></svg>',
    photo: '<svg viewBox="0 0 20 20"><rect x="3" y="4" width="14" height="12" rx="2"/><circle cx="7.5" cy="8.5" r="1.4"/><path d="m3.5 14.5 4.5-4 3.5 3 2-1.6 3 2.6"/></svg>',
    link: '<svg viewBox="0 0 20 20"><path d="M8.5 11.5a3.5 3.5 0 0 0 5 0l2.2-2.2a3.5 3.5 0 0 0-5-5L9.6 5.4"/><path d="M11.5 8.5a3.5 3.5 0 0 0-5 0l-2.2 2.2a3.5 3.5 0 0 0 5 5l1.1-1.1"/></svg>',
    cards: '<svg viewBox="0 0 20 20"><rect x="3" y="4" width="6" height="12" rx="1.5"/><rect x="11" y="4" width="6" height="12" rx="1.5"/></svg>',
    box: '<svg viewBox="0 0 20 20"><rect x="3" y="5" width="6" height="10" rx="1.5"/><rect x="11" y="5" width="6" height="10" rx="1.5"/></svg>',
    lock: '<svg viewBox="0 0 20 20"><rect x="4.5" y="8.5" width="11" height="8" rx="2"/><path d="M7 8.5V6.5a3 3 0 0 1 6 0v2"/></svg>',
    up: '<svg viewBox="0 0 20 20"><path d="m6 12 4-4 4 4"/></svg>',
    down: '<svg viewBox="0 0 20 20"><path d="m6 8 4 4 4-4"/></svg>',
    left: '<svg viewBox="0 0 20 20"><path d="M12 5 7 10l5 5"/></svg>',
    right: '<svg viewBox="0 0 20 20"><path d="m8 5 5 5-5 5"/></svg>',
    bin: '<svg viewBox="0 0 20 20"><path d="M4.5 6h11M8 6V4.5h4V6M6 6l.7 10h6.6L14 6"/></svg>',
    plus: '<svg viewBox="0 0 20 20"><path d="M10 4.5v11M4.5 10h11"/></svg>',
    x: '<svg viewBox="0 0 20 20"><path d="m5.5 5.5 9 9M14.5 5.5l-9 9"/></svg>',
    swap: '<svg viewBox="0 0 20 20"><path d="M4 7h10l-3-3M16 13H6l3 3"/></svg>',
    info: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="7.2"/><path d="M10 9v4.5M10 6.5v.2"/></svg>',
    hand: '<svg viewBox="0 0 24 24"><path d="M9 11V5.5a1.5 1.5 0 0 1 3 0V11m0-1.5V4a1.5 1.5 0 0 1 3 0v6m0-1.5V6a1.5 1.5 0 0 1 3 0v7.5A6.5 6.5 0 0 1 11.5 20h-.4a6 6 0 0 1-4.7-2.3L3.6 14a1.6 1.6 0 0 1 2.4-2.1L9 14.5"/></svg>',
    gear: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="2.6"/><path d="M10 2.8v2M10 15.2v2M17.2 10h-2M4.8 10h-2M15.1 4.9l-1.4 1.4M6.3 13.7l-1.4 1.4M15.1 15.1l-1.4-1.4M6.3 6.3 4.9 4.9"/></svg>',
    globe: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="7.2"/><path d="M2.8 10h14.4M10 2.8c2.2 2.3 2.2 12.1 0 14.4M10 2.8c-2.2 2.3-2.2 12.1 0 14.4"/></svg>',
  };
  const chev = '<svg class="ve-chev" viewBox="0 0 20 20"><path d="m8 5 5 5-5 5"/></svg>';

  // ---- what cannot be changed here (and where it is changed instead)
  const LOCKS = [
    ['.gc-fixed', 'Amount & code', 'The amount, the code and the QR code are filled in for each card when you print. Amounts are set in Settings → Gift cards.', '/admin/settings?tab=gift_cards', 'Open gift card settings'],
    ['[data-booking], .bk, .dp-side, .dp-bar, .cohort-list, .lp-next, .pack-when', 'Booking & dates', 'Prices, dates, times and group sizes come from the booking system, so they always match what customers can book.', '/admin/services', 'Open Classes & services'],
    ['.price, .is-price, .bk-cta-price, .pack-price, .bk-from, .svc-foot, .pcard-foot, .dp-bar-price', 'Price', 'Prices come from the booking system. Change a price under Classes and every page and the checkout update together.', '/admin/services', 'Open Classes & services'],
    ['.footer-links, .footer-h', 'Footer links', 'The footer links are part of the site design. Menu names at the top of the page can be changed under “On every page”.'],
    ['.dp-crumbs, .ph-crumb, .crumb', 'Breadcrumb', 'Made automatically from the page name.'],
    ['.footer-contact, .footer-name', 'Studio details', 'Your address, email and phone are kept in one place and used everywhere on the site and in emails.', '/admin/settings', 'Open Settings'],
    ['.dp-staff', 'Instructor', 'Instructor names and bios are edited once under Staff and shown on every class page they teach.', '/admin/staff', 'Open Staff'],
    ['.sc', 'Booking shortcut', 'Shortcuts at the top of the homepage are managed under Booking shortcuts.', '/admin/shortcuts', 'Open Booking shortcuts'],
    ['.marquee', 'Scrolling words', 'These are edited under Website → Marquee items.', '/admin/marquee', 'Open Marquee items'],
    ['.footer-base', 'Copyright line', 'Made automatically.'],
  ];
  const LOCK_ALL = LOCKS.map((l) => l[0]).join(', ');
  const lockOf = (el) => LOCKS.find((l) => el.closest(l[0]));

  // ---- site-wide words (owner only)
  const SITE = [
    { gk: 'banner', label: 'Announcement bar', fields: [['banner_text', 'Words', 'text'], ['banner_link_label', 'Link words', 'text']] },
    { gk: 'brand_sub', label: 'Line under the logo', fields: [['brand_sub', 'Words', 'text']] },
    { gk: 'footer_text', label: 'Footer description', fields: [['footer_text', 'Words', 'long']] },
    { gk: 'menu', label: 'Menu names', scope: '.site-header', help: 'Only the names change. Where each one goes stays the same.', fields: [['nav_classes', 'Classes', 'text'], ['nav_events', 'Events', 'text'], ['nav_open_studio', 'Open studio', 'text'],
      ['nav_glaze_lab', 'Glaze lab', 'text'], ['nav_gift_cards', 'Gift cards', 'text'], ['nav_about', 'About (opens a small list)', 'text'], ['nav_about_tolu', 'About → first item', 'text'],
      ['nav_portfolio', 'About → portfolio', 'text'], ['nav_feedback', 'About → feedback', 'text'], ['nav_contact', 'Contact', 'text']] },
    { gk: 'cta', label: 'Button at the top', scope: '.site-header', fields: [['cta', 'Words', 'text']] },
    { gk: 'badge', label: 'Round badge on the homepage', help: 'Keep it short (about 35 letters) so it fits around the circle.', fields: [['badge', 'Words', 'text']] },
  ];
  const siteGroupOf = (field) => SITE.find((g) => g.fields.some((f) => f[0] === field));

  // ---- state
  const annotate = (x) => {
    if (Array.isArray(x)) { if (isObjList(x)) x.forEach((it, i) => { if (it._src === undefined) it._src = i; }); x.forEach(annotate); }
    else if (x && typeof x === 'object') Object.values(x).forEach(annotate);
    return x;
  };
  const S = {
    title: B.title, meta: B.meta,
    sections: B.sections.map((s) => ({ ...s, data: B.fromDraft ? clone(s.data) : annotate(clone(s.data)) })),
    site: B.site ? clone(B.site) : null,
  };
  let P = clone(B.published); // what visitors see now
  const secById = (id) => S.sections.find((s) => String(s.id) === String(id));
  const pubSec = (id) => P.sections.find((s) => String(s.id) === String(id));
  const mediaById = new Map(B.media.map((m) => [m.id, m]));
  const mediaSrc = (id, thumb) => { const m = mediaById.get(Number(id)); return m ? `/media/${encodeURI(thumb ? m.thumb : m.key)}` : ''; };

  // fields of a value, using the rules above
  function walk(v, path, key, out = []) {
    if (PHOTO_KEYS.has(key)) { out.push({ t: 'photo', path, key }); return out; }
    if (PHOTO_LISTS.has(key)) { if (Array.isArray(v)) out.push({ t: 'photos', path, key }); return out; }
    if (key === 'hide') { if (Array.isArray(v)) out.push({ t: 'boxes', path, key }); return out; }
    if (FIXED.test(key) || key === '_src') return out;
    if (typeof v === 'string') { out.push({ t: key === 'href' ? 'link' : LONG.test(key) || v.length > 90 ? 'long' : 'text', path, key }); return out; }
    if (Array.isArray(v)) {
      if (isLineList(v, key)) out.push({ t: 'lines', path, key, para: PARA.has(key) || v.some((x) => x.length > 70) });
      else if (isObjList(v)) out.push({ t: 'cards', path, key });
      else if (isPairs(v)) out.push({ t: 'pairs', path, key });
      else if (isTuples(v)) out.push({ t: 'tuples', path, key });
      else v.forEach((x, i) => walk(x, [...path, i], String(i), out));
      return out;
    }
    if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, [...path, k], k, out);
    return out;
  }
  const groupsOf = (s) => Object.keys(s.data || {}).map((gk) => ({ gk, nodes: walk(s.data[gk], [gk], gk) })).filter((g) => g.nodes.length);
  /** Where a field lives in the panel: the innermost card/item it belongs to, or its top-level group. */
  function containerOf(data, path) {
    let best = [path[0]];
    for (let i = 1; i < path.length; i++) {
      if (typeof path[i] === 'number' || /^\d+$/.test(String(path[i]))) {
        const parent = getAt(data, path.slice(0, i));
        if (Array.isArray(parent) && (isObjList(parent) || isTuples(parent))) best = path.slice(0, i + 1).map((x, j) => (j === i ? Number(x) : x));
      }
    }
    return best;
  }

  // ---- undo / redo, change count, saving
  const undoStack = [], redoStack = [];
  let burst = null;
  const snap = () => JSON.stringify(S);
  function before(discrete) { if (discrete || !burst) { undoStack.push(snap()); if (undoStack.length > 120) undoStack.shift(); redoStack.length = 0; } clearTimeout(burst); burst = discrete ? null : setTimeout(() => (burst = null), 900); }
  function restore(json) {
    const o = JSON.parse(json);
    S.title = o.title; S.meta = o.meta; S.site = o.site;
    o.sections.forEach((s) => { const t = secById(s.id); if (t) { t.data = s.data; t.visible = s.visible; } });
  }
  function changes() {
    const list = [];
    if (S.title !== P.title || S.meta !== P.meta) list.push({ sid: 'page', label: 'Search & sharing' });
    for (const s of S.sections) {
      const p = pubSec(s.id);
      if (s.visible !== p.visible) list.push({ sid: s.id, label: `${secName(s)} ${s.visible ? 'shown' : 'hidden'}` });
      for (const gk of Object.keys(s.data || {})) if (!same(s.data[gk], p.data[gk])) list.push({ sid: s.id, path: [gk], label: nameOf([gk]) });
    }
    if (S.site && P.site) for (const g of SITE) if (g.fields.some((f) => S.site[f[0]] !== P.site[f[0]])) list.push({ sid: 'site', path: [g.gk], label: g.label });
    return list;
  }
  let saveTimer = null, saving = null, again = false, failed = false, reloadAfterSave = false;
  const status = $('#ve-status');
  function showStatus(kind) {
    const n = changes().length;
    status.className = 've-status' + (kind === 'saving' ? ' is-saving' : kind === 'error' ? ' is-error' : n ? ' is-dirty' : '');
    status.textContent = kind === 'saving' ? 'Saving draft…' : kind === 'error' ? 'Not saved yet — retrying' : n ? `Draft saved · ${n} change${n > 1 ? 's' : ''} not live` : kind === 'published' ? 'Published · the website is up to date' : 'The website is up to date';
    $('#ve-publish').disabled = !n;
    $('#ve-discard').hidden = !n;
    $('#ve-undo').disabled = !undoStack.length; $('#ve-redo').disabled = !redoStack.length;
  }
  function changed(opts = {}) {
    if (opts.reload) reloadAfterSave = true;
    clearTimeout(saveTimer); saveTimer = setTimeout(save, 650);
    $('#ve-publish').disabled = false;
    $('#ve-undo').disabled = !undoStack.length;
    if (opts.panel !== false) refreshPanelBits();
  }
  async function save() {
    clearTimeout(saveTimer); saveTimer = null;
    if (saving) { again = true; return saving; }
    showStatus('saving');
    const body = { base: B.base, rev: B.rev || 0, title: S.title, meta: S.meta, sections: Object.fromEntries(S.sections.map((s) => [s.id, { visible: s.visible, data: s.data }])), ...(S.site ? { site: S.site } : {}) };
    saving = (async () => {
      try {
        const r = await fetch(`/admin/pages/${B.slug}/draft`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' });
        if (r.status === 401 || r.status === 403 || r.redirected) { toast('You were signed out. Sign in again in another tab — your changes stay here.'); throw new Error('auth'); }
        if (r.status === 409) { const j = await r.json().catch(() => ({})); stale(j.conflict ? j.by || 'Someone else' : null); return; }
        if (!r.ok) throw new Error('http ' + r.status);
        { const j = await r.json().catch(() => ({})); if (typeof j.rev === 'number') B.rev = j.rev; }
        failed = false; showStatus('saved');
        if (reloadAfterSave) { reloadAfterSave = false; reloadPreview(); }
      } catch { failed = true; showStatus('error'); setTimeout(() => { if (failed) save(); }, 4000); }
    })();
    await saving; saving = null;
    if (again) { again = false; await save(); }
  }
  const flush = async () => { if (saveTimer || again) await save(); else if (saving) await saving; };
  addEventListener('beforeunload', (e) => { if (saveTimer || saving || failed) { e.preventDefault(); e.returnValue = ''; } });

  // ---- the preview frames (two, swapped after loading, so refreshing never flashes)
  let front = $('#ve-frame-a'), back = $('#ve-frame-b');
  let doc = null, entries = [], byEl = new WeakMap(), hoverEl = null, mapped = false;
  const frameUrl = () => `${B.url}${B.url.includes('?') ? '&' : '?'}ve=1&t=${Date.now()}`;
  function reloadPreview() {
    let y = 0; try { y = front.contentWindow.scrollY; } catch { /* not loaded yet */ }
    document.body.dataset.busy = 'preview'; // tests wait for this to clear
    back.onload = () => {
      delete document.body.dataset.busy;
      try { back.contentWindow.scrollTo(0, y); } catch { /* ignore */ }
      setup(back);
      back.classList.add('is-on'); front.classList.remove('is-on');
      back.removeAttribute('aria-hidden'); back.tabIndex = 0; front.setAttribute('aria-hidden', 'true'); front.tabIndex = -1;
      [front, back] = [back, front];
    };
    back.src = frameUrl();
  }
  const firstLoad = () => { setup(front); $('#ve-loading').hidden = true; };
  if (front.contentDocument && front.contentDocument.readyState === 'complete' && /ve=1/.test(front.contentWindow.location.search)) firstLoad();
  else front.addEventListener('load', firstLoad, { once: true });

  const FRAME_CSS = `
    .ve-h { outline: 2px dashed rgba(163,83,47,.85) !important; outline-offset: 4px !important; cursor: pointer !important; }
    .ve-s { outline: 2px solid #A3532F !important; outline-offset: 4px !important; box-shadow: 0 0 0 9px rgba(163,83,47,.10) !important; }
    .ve-lk { outline: 2px dashed rgba(74,64,57,.45) !important; outline-offset: 4px !important; cursor: help !important; }
    #ve-tag { position: absolute; z-index: 2147483647; pointer-events: none; font: 600 11.5px/1 'DM Sans', system-ui, sans-serif; color: #fff; background: #A3532F;
      padding: 6px 10px; border-radius: 999px; white-space: nowrap; box-shadow: 0 4px 14px rgba(44,37,32,.22); letter-spacing: .01em; transform: translateY(calc(-100% - 9px)); }
    #ve-tag.lk { background: #4a4039; }
    #ve-tag[hidden] { display: none; }`;

  function setup(frame) {
    let d;
    try { d = frame.contentDocument; } catch { return; }
    if (!d || !d.body) return;
    doc = d;
    const st = d.createElement('style'); st.textContent = FRAME_CSS; d.head.appendChild(st);
    const tag = d.createElement('div'); tag.id = 've-tag'; tag.hidden = true; d.body.appendChild(tag);
    map(d);
    d.addEventListener('mouseover', onHover);
    d.addEventListener('mouseleave', () => { unhover(); tag.hidden = true; });
    d.addEventListener('click', onClick, true);
    d.addEventListener('submit', (e) => e.preventDefault(), true);
    d.addEventListener('keydown', onKeys);
    paintSelection(false);
    if (!sel) render();
  }

  /** Find each piece of text and each photo on the page, so a click knows what was clicked. */
  function map(d) {
    entries = []; byEl = new WeakMap();
    const idx = new Map(), texts = [];
    for (const el of d.body.getElementsByTagName('*')) {
      if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|SVG|PATH)$/i.test(el.tagName) || el.id === 've-tag' || el.closest(LOCK_ALL)) continue;
      const t = norm(el.textContent);
      if (t && t.length < 4000) { let a = idx.get(t); if (!a) idx.set(t, (a = [])); a.push(el); }
    }
    const tw = d.createTreeWalker(d.body, NodeFilter.SHOW_TEXT);
    for (let n; (n = tw.nextNode());) if (n.data.trim() && n.parentElement && !n.parentElement.closest(LOCK_ALL) && !/^(SCRIPT|STYLE)$/.test(n.parentElement.tagName)) texts.push(n);
    const add = (e) => { entries.push(e); if (!byEl.has(e.el)) byEl.set(e.el, e); };
    const OK_CHILD = /^(EM|STRONG|B|I|BR)$/;
    const findText = (sid, path, value, scope) => {
      const nv = norm(value); if (nv.length < 2) return;
      let els = idx.get(nv);
      if (els && scope) els = els.filter((e) => e.closest(scope));
      if (scope && (!els || !els.length)) return;
      if (els) {
        for (const el of els.filter((e) => !els.some((o) => o !== e && e.contains(o)))) {
          const simple = [...el.children].every((c) => OK_CHILD.test(c.tagName));
          if (simple) { add({ sid, path, el, mode: 'el', last: plain(value) }); continue; }
          const node = [...el.childNodes].find((c) => c.nodeType === 3 && c.data.includes(plain(value)));
          add(node ? { sid, path, el, node, mode: 'node', last: plain(value) } : { sid, path, el, mode: 'reload' });
        }
        return;
      }
      for (const n of texts) if (norm(n.data).includes(nv) && n.data.includes(plain(value))) add({ sid, path, el: n.parentElement, node: n, mode: 'node', last: plain(value) });
    };
    const findPhoto = (sid, path, id) => {
      const m = mediaById.get(Number(id)); if (!m) return;
      for (const img of d.images) {
        const src = (img.getAttribute('src') || '') + ' ' + (img.getAttribute('srcset') || '');
        if (src.includes(m.key) || (m.thumb && src.includes(m.thumb))) if (!img.closest(LOCK_ALL)) add({ sid, path, el: img, mode: 'img' });
      }
    };
    const visit = (sid, data, node) => {
      const v = getAt(data, node.path);
      if (node.t === 'text' || node.t === 'long') findText(sid, node.path, v);
      else if (node.t === 'lines') (v || []).forEach((x, i) => findText(sid, [...node.path, i], x));
      else if (node.t === 'pairs') (v || []).forEach((pr, i) => pr.forEach((x, j) => findText(sid, [...node.path, i, j], x)));
      else if (node.t === 'tuples') (v || []).forEach((tp, i) => { findText(sid, [...node.path, i, 0], tp[0]); (tp[1] || []).forEach((x, j) => findText(sid, [...node.path, i, 1, j], x)); });
      else if (node.t === 'cards') (v || []).forEach((it, i) => walk(it, [...node.path, i], '').forEach((n) => visit(sid, data, n)));
      else if (node.t === 'photo') findPhoto(sid, node.path, v);
      else if (node.t === 'photos') (v || []).forEach((id, i) => findPhoto(sid, [...node.path, i], id));
    };
    for (const s of S.sections) if (s.visible) for (const g of groupsOf(s)) for (const n of g.nodes) visit(s.id, s.data, n);
    if (S.site) for (const g of SITE) for (const [f] of g.fields) findText('site', [f], S.site[f], g.scope);
    mapped = true;
  }
  const onPage = (sid, gk) => entries.some((e) => String(e.sid) === String(sid) && e.path[0] === gk);
  const entryAt = (el) => { for (let n = el; n && n !== doc.body; n = n.parentElement) { const e = byEl.get(n); if (e) return e; } return null; };
  function tagOver(el, text, locked) {
    const tag = doc.getElementById('ve-tag'); if (!tag || !el) return;
    const r = el.getBoundingClientRect(), w = doc.defaultView;
    tag.textContent = text; tag.className = locked ? 'lk' : '';
    tag.style.left = Math.max(6, r.left + w.scrollX) + 'px'; tag.style.top = Math.max(34, r.top + w.scrollY) + 'px'; tag.hidden = false;
  }
  function unhover() { if (hoverEl) hoverEl.classList.remove('ve-h', 've-lk'); hoverEl = null; }
  function onHover(e) {
    const t = e.target; const ent = entryAt(t); const lock = !ent && t.closest && t.closest(LOCK_ALL) ? lockOf(t) : null;
    const el = ent ? ent.el : lock ? t.closest(lock[0]) : null;
    if (el === hoverEl) return;
    unhover();
    const tag = doc.getElementById('ve-tag');
    if (!el) { if (tag) tag.hidden = true; return; }
    hoverEl = el;
    if (el.classList.contains('ve-s')) { if (tag) tag.hidden = true; return; }
    el.classList.add(ent ? 've-h' : 've-lk');
    tagOver(el, ent ? `${labelFor(ent)} · click to edit` : `${lock[1]} · not edited here`, !ent);
  }
  function labelFor(ent) {
    if (ent.sid === 'site') return siteGroupOf(ent.path[0]).label;
    const s = secById(ent.sid); const c = containerOf(s.data, ent.path);
    const v = getAt(s.data, c);
    return typeof c[c.length - 1] === 'number' ? `${nameOf(c)} · ${itemName(v, c[c.length - 1])}` : nameOf(ent.path.filter((x) => typeof x === 'string'));
  }
  function onClick(e) {
    const t = e.target;
    const ent = entryAt(t);
    if (ent) {
      e.preventDefault(); e.stopPropagation();
      if (ent.sid === 'site') select({ sid: 'site', path: [siteGroupOf(ent.path[0]).gk] }, ent.path);
      else { const s = secById(ent.sid); select({ sid: ent.sid, path: containerOf(s.data, ent.path) }, ent.path); }
      return;
    }
    const lock = t.closest(LOCK_ALL) ? lockOf(t) : null;
    if (lock) { e.preventDefault(); e.stopPropagation(); select({ lock }); return; }
    if (t.closest('a, button, input, select, textarea, label')) { e.preventDefault(); if (t.closest('a')) toast('Links don’t open while editing. Use the ↗ button to see the page as visitors do.'); }
  }
  function onKeys(e) { if (e.key === 'Escape') select(null); else keys(e); }

  // ---- live updates on the page while typing
  function accentHtml(v, el) { const cls = el.querySelector('em')?.className || 'accent'; return esc(v).replace(/\*([^*]+)\*/g, `<em class="${esc(cls)}">$1</em>`); }
  function patch(sid, path, value) {
    const list = entries.filter((e) => String(e.sid) === String(sid) && samePath(e.path, path));
    if (!list.length) { reloadAfterSave = true; return; }
    for (const e of list) {
      if (e.mode === 'el') { if (/\*/.test(value) || e.el.querySelector('em')) e.el.innerHTML = accentHtml(value, e.el); else e.el.textContent = value; }
      else if (e.mode === 'node') {
        const i = e.node.data.indexOf(e.last);
        if (i < 0 || !e.last) { reloadAfterSave = true; continue; }
        e.node.data = e.node.data.slice(0, i) + plain(value) + e.node.data.slice(i + e.last.length);
      } else reloadAfterSave = true;
      e.last = plain(value);
    }
  }
  function patchPhoto(sid, path, id) {
    const list = entries.filter((e) => String(e.sid) === String(sid) && samePath(e.path, path) && e.mode === 'img');
    for (const e of list) { e.el.removeAttribute('srcset'); e.el.src = mediaSrc(id); }
    reloadAfterSave = true;
  }
  function paintSelection(scroll) {
    if (!doc) return;
    doc.querySelectorAll('.ve-s').forEach((x) => x.classList.remove('ve-s'));
    const tag = doc.getElementById('ve-tag'); if (tag) tag.hidden = true;
    if (!sel || sel.lock || sel.sid === 'page') return;
    const mine = entries.filter((e) => String(e.sid) === String(sel.sid) && startsWith(e.path, sel.path));
    mine.forEach((e) => e.el.classList.add('ve-s'));
    const first = mine.find((e) => e.el.getClientRects().length);
    if (first && scroll) {
      const r = first.el.getBoundingClientRect(), h = doc.defaultView.innerHeight;
      // scroll only the preview itself: scrollIntoView would also scroll the editor page (on a phone, off the box being typed in)
      if (r.top < 70 || r.bottom > h - 40) doc.defaultView.scrollTo({ top: doc.defaultView.scrollY + r.top - (h - r.height) / 2, behavior: 'smooth' });
    }
  }

  // ---- the panel
  const panel = $('#ve-panel');
  let sel = null, focusPath = null;
  function select(s, fp, opts = {}) {
    sel = s; focusPath = fp || null;
    render();
    paintSelection(opts.scroll !== false && !fp);
    if (fp) {
      const f = panel.querySelector(`[data-fp="${CSS.escape(JSON.stringify(fp.map(String)))}"]`) || panel.querySelector('.ve-input, .ve-text');
      if (f) {
        const box = f.closest('.ve-field') || f; box.scrollIntoView({ block: 'nearest' });
        box.classList.add('is-flash'); setTimeout(() => box.classList.remove('is-flash'), 650);
        f.focus({ preventScroll: true }); if (f.setSelectionRange && f.value) f.setSelectionRange(f.value.length, f.value.length);
      }
    } else panel.scrollTop = 0;
  }
  // ---- phones: while typing, the edit box sits just above the on-screen keyboard, with the page preview still showing above it
  const narrow = matchMedia('(max-width: 820px)'), vv = window.visualViewport;
  const typing = (el) => !!el && panel.contains(el) && (el.matches('textarea, select') || (el.matches('input') && !/^(checkbox|radio|file|button|submit|range|color)$/.test(el.type)));
  function aboveKeyboard() {
    const el = document.activeElement, rs = document.documentElement.style;
    const kb = vv ? Math.max(0, Math.round(innerHeight - vv.offsetTop - vv.height)) : 0;
    const on = narrow.matches && typing(el) && kb > 120;
    if (on && !document.body.classList.contains('ve-kb')) rs.setProperty('--ve-panel-h', panel.offsetHeight + 'px'); // keeps the page from jumping
    document.body.classList.toggle('ve-kb', on);
    if (!on) return;
    rs.setProperty('--ve-kb', kb + 'px'); rs.setProperty('--ve-vh', Math.round(vv.height) + 'px');
    const box = el.closest('.ve-field') || el;
    const off = box.getBoundingClientRect().top - panel.getBoundingClientRect().top;
    if (off < 8 || off + Math.min(box.offsetHeight, panel.clientHeight - 16) > panel.clientHeight - 8) panel.scrollTop += off - 12;
  }
  if (vv) { vv.addEventListener('resize', aboveKeyboard); vv.addEventListener('scroll', aboveKeyboard); }
  panel.addEventListener('focusin', () => requestAnimationFrame(aboveKeyboard));
  panel.addEventListener('focusout', () => setTimeout(aboveKeyboard, 60)); // focus may just be moving to the next box
  const fpAttr = (p) => `data-fp="${esc(JSON.stringify(p.map(String)))}"`;
  const pathAttr = (sid, p) => `data-sid="${esc(String(sid))}" data-path="${esc(JSON.stringify(p))}"`;
  function head(eyebrow, title, extra = '') {
    return `<div class="ve-ph"><div class="ve-ph-row"><div><div class="ve-eyebrow">${eyebrow}</div><h2 class="ve-title">${title}</h2>${extra}</div>
      <button type="button" class="ve-close" data-act="close" title="Back to the page outline (Esc)" aria-label="Back to the page outline">${ICON.x}</button></div></div>`;
  }
  const titleHtml = (s) => esc(s).replace(/\*([^*]+)\*/g, '<em>$1</em>');

  function control(sid, node, data) {
    const v = getAt(data, node.path), p = node.path, label = nameOf(p);
    const id = 'f' + Math.random().toString(36).slice(2, 9);
    if (node.t === 'text' || node.t === 'long') {
      const accent = HEADINGS.test(node.key) || /\*/.test(v);
      const input = node.t === 'long'
        ? `<textarea class="ve-text" id="${id}" ${pathAttr(sid, p)} ${fpAttr(p)} rows="3">${esc(v)}</textarea>`
        : `<input class="ve-input" id="${id}" ${pathAttr(sid, p)} ${fpAttr(p)} value="${esc(v)}" autocomplete="off">`;
      return `<div class="ve-field"><label class="ve-label" for="${id}">${esc(label)}${accent ? `<button type="button" class="ve-accent" data-act="accent" data-for="${id}" title="Select a word, then press this to show it in terracotta italic"><em>Aa</em> Italic accent</button>` : ''}</label>${input}
        ${accent ? '<p class="ve-help">Words between *stars* show in terracotta italic.</p>' : ''}</div>`;
    }
    if (node.t === 'link') {
      return `<div class="ve-field"><label class="ve-label" for="${id}">${esc(label)}</label><input class="ve-input" id="${id}" ${pathAttr(sid, p)} ${fpAttr(p)} data-link value="${esc(v)}" list="ve-pages" autocomplete="off" spellcheck="false">
        <p class="ve-help" data-help-for="${id}">A page on this site starts with /, for example /classes/hand-building.</p></div>`;
    }
    if (node.t === 'lines') {
      const word = node.para ? 'Paragraph' : 'Item';
      return `<div class="ve-field"><span class="ve-label">${esc(label)}<small>${v.length} ${word.toLowerCase()}${v.length === 1 ? '' : 's'}</small></span><div class="ve-rows">${v.map((x, i) => `
        <div class="ve-row"><div class="ve-row-h"><b>${word} ${i + 1}</b>
          <button type="button" data-act="row-up" ${pathAttr(sid, p)} data-i="${i}" title="Move up" aria-label="Move up" ${i ? '' : 'disabled'}>${ICON.up}</button>
          <button type="button" data-act="row-down" ${pathAttr(sid, p)} data-i="${i}" title="Move down" aria-label="Move down" ${i < v.length - 1 ? '' : 'disabled'}>${ICON.down}</button>
          <button type="button" class="is-danger" data-act="row-del" ${pathAttr(sid, p)} data-i="${i}" title="Remove" aria-label="Remove">${ICON.bin}</button></div>
          ${node.para ? `<textarea class="ve-text" aria-label="${word} ${i + 1}" ${pathAttr(sid, [...p, i])} ${fpAttr([...p, i])} rows="2">${esc(x)}</textarea>`
            : `<input class="ve-input" aria-label="${word} ${i + 1}" ${pathAttr(sid, [...p, i])} ${fpAttr([...p, i])} value="${esc(x)}" autocomplete="off">`}</div>`).join('')}
        <button type="button" class="ve-add" data-act="row-add" ${pathAttr(sid, p)}>${ICON.plus} Add ${word.toLowerCase()}</button></div></div>`;
    }
    if (node.t === 'pairs') {
      return `<div class="ve-field"><span class="ve-label">${esc(label)}</span><div class="ve-rows">${v.map((pr, i) => `
        <div class="ve-row"><div class="ve-row-h"><b>Box ${i + 1}</b></div><div class="ve-pair">
          <input class="ve-input" aria-label="Box ${i + 1} label" placeholder="Label" ${pathAttr(sid, [...p, i, 0])} ${fpAttr([...p, i, 0])} value="${esc(pr[0])}" autocomplete="off">
          <input class="ve-input" aria-label="Box ${i + 1} value" placeholder="Value" ${pathAttr(sid, [...p, i, 1])} ${fpAttr([...p, i, 1])} value="${esc(pr[1])}" autocomplete="off"></div></div>`).join('')}
        ${node.key === 'facts' ? `<div class="ve-locked"><span>${ICON.lock.replace('<svg', '<svg width="14" height="14"')} Price box</span><span>from the booking system</span></div>` : ''}</div></div>`;
    }
    if (node.t === 'boxes') {
      const BOX = [['facts', 'Fact boxes under the title'], ['details', 'Course details & policy'], ['included', 'What’s included'], ['staff', 'Your instructor'], ['note', 'Note under the boxes']];
      return `<div class="ve-field"><span class="ve-label">Boxes on this page</span>${BOX.map(([k, l]) => `<label class="ve-switch">${esc(l)}<input type="checkbox" data-act="box" ${pathAttr(sid, p)} data-box="${k}" ${v.includes(k) ? '' : 'checked'}></label>`).join('')}
        <p class="ve-help">Switching a box off hides it from visitors. Its words stay saved, so you can switch it back on.</p></div>`;
    }
    if (node.t === 'photo') {
      return `<div class="ve-field"><span class="ve-label">${esc(label)}</span><button type="button" class="ve-photo" data-act="pick" ${pathAttr(sid, p)} ${fpAttr(p)}>
        ${v != null && mediaById.has(Number(v)) ? `<img src="${mediaSrc(v, true)}" alt="">` : `<span class="ve-photo-empty">No photo</span>`}<span>${ICON.swap} Change photo</span></button></div>`;
    }
    if (node.t === 'photos') {
      return `<div class="ve-field"><span class="ve-label">${esc(label)}<small>${v.length} photo${v.length === 1 ? '' : 's'}</small></span><div class="ve-thumbs">${v.map((x, i) => `
        <div style="position:relative"><button type="button" class="ve-photo" data-act="pick" ${pathAttr(sid, [...p, i])} ${fpAttr([...p, i])} title="Change this photo"><img src="${mediaSrc(x, true)}" alt=""></button>
        <button type="button" class="ve-thumb-x" data-act="row-del" ${pathAttr(sid, p)} data-i="${i}" title="Remove" aria-label="Remove photo ${i + 1}">${ICON.x}</button></div>`).join('')}
        <button type="button" class="ve-add" style="aspect-ratio:1" data-act="photo-add" ${pathAttr(sid, p)}>${ICON.plus} Add</button></div></div>`;
    }
    if (node.t === 'cards' || node.t === 'tuples') {
      return `<div class="ve-field"><span class="ve-label">${esc(label)}<small>${v.length}</small></span><div class="ve-card">${v.map((it, i) => `
        <button type="button" class="ve-item" data-act="open" ${pathAttr(sid, [...p, i])}>
          <span class="ve-tile">${it && it.image_id && mediaById.has(it.image_id) ? `<img src="${mediaSrc(it.image_id, true)}" alt="">` : ICON.cards}</span>
          <span class="ve-item-t"><b>${esc(itemName(it, i))}</b><small>${esc(snippet(it))}</small></span>${chev}</button>`).join('')}</div>
        ${node.t === 'cards' ? `<button type="button" class="ve-add" data-act="card-add" ${pathAttr(sid, p)}>${ICON.plus} Add ${esc(nameOf(p).replace(/s$/, '').toLowerCase())}</button>` : ''}</div>`;
    }
    return '';
  }
  function snippet(v) {
    if (typeof v === 'string') return norm(v);
    if (Array.isArray(v)) return v.map(snippet).filter(Boolean).join(' · ');
    if (v && typeof v === 'object') { for (const k of ['text', 'body', 'intro', 'lead', 'chips', 'label', 'title']) if (v[k] && snippet(v[k])) return snippet(v[k]); }
    return '';
  }
  const changedRow = (dirty, act) => dirty ? `<div class="ve-changed"><span>Changed — not live yet</span><button type="button" class="ve-link" data-act="${act}">Put back what’s live</button></div>` : '';

  function render() {
    if (!sel) return renderOutline();
    if (sel.lock) {
      const [, t, d, href, btn] = sel.lock;
      panel.innerHTML = head('Not edited here', esc(t)) + `<div class="ve-pb"><div class="ve-note">${ICON.lock}<span>${esc(d)}</span></div>${href ? `<p><a class="ve-chip-btn" href="${esc(href)}" target="_blank" rel="noopener">${esc(btn)} ↗</a></p>` : ''}</div>`;
      return;
    }
    if (sel.sid === 'page') {
      const dirty = S.title !== P.title || S.meta !== P.meta;
      panel.innerHTML = head('This page', 'Search &amp; sharing', '<p class="ve-lead">How the page appears in Google and in the browser tab.</p>') + `<div class="ve-pb">
        <div class="ve-field"><label class="ve-label" for="pg-title">Page name in Google and the browser tab</label><input class="ve-input" id="pg-title" data-page="title" ${fpAttr(['title'])} value="${esc(S.title)}" maxlength="120"></div>
        <div class="ve-field"><label class="ve-label" for="pg-meta">Google description <small id="pg-count">${S.meta.length} / 160</small></label><textarea class="ve-text" id="pg-meta" data-page="meta" ${fpAttr(['meta'])} maxlength="300">${esc(S.meta)}</textarea><p class="ve-help">About 150 characters, shown under the link in Google.</p></div>
        ${changedRow(dirty, 'revert-page')}</div>`;
      return;
    }
    if (sel.sid === 'site') {
      const g = SITE.find((x) => x.gk === sel.path[0]);
      const dirty = g.fields.some((f) => S.site[f[0]] !== P.site[f[0]]);
      panel.innerHTML = head('On every page', esc(g.label), `<p class="ve-lead">${esc(g.help || 'Changing this changes it on every page of the website.')}</p>`) + `<div class="ve-pb">${g.fields.map(([k, l, t]) =>
        `<div class="ve-field"><label class="ve-label" for="site-${k}">${esc(l)}</label>${t === 'long' ? `<textarea class="ve-text" id="site-${k}" data-site="${k}" ${fpAttr([k])}>${esc(S.site[k])}</textarea>` : `<input class="ve-input" id="site-${k}" data-site="${k}" ${fpAttr([k])} value="${esc(S.site[k])}">`}</div>`).join('')}
        ${changedRow(dirty, 'revert-site')}</div>`;
      return;
    }
    const s = secById(sel.sid), path = sel.path, v = getAt(s.data, path);
    if (v === undefined) { sel = null; return renderOutline(); }
    const top = path[0], isItem = typeof path[path.length - 1] === 'number';
    const crumbs = [`<button type="button" data-act="close">${esc(secName(s))}</button>`];
    for (let i = 1; i < path.length; i++) if (typeof path[i] === 'number') crumbs.push(`<button type="button" data-act="goto" ${pathAttr(s.id, path.slice(0, i))}>${esc(nameOf(path.slice(0, i)))}</button>`);
    let title = esc(nameOf(path.filter((x) => typeof x === 'string'))), extra = '', body = '';
    if (isItem) {
      const list = getAt(s.data, path.slice(0, -1)), i = path[path.length - 1];
      title = titleHtml(itemName(v, i));
      const isCards = isObjList(list);
      extra = `<div class="ve-pager"><span>${i + 1} of ${list.length}</span>
        <button type="button" class="ve-chip-btn" data-act="item-prev" title="Previous" aria-label="Previous" ${i ? '' : 'disabled'}>${ICON.left}</button>
        <button type="button" class="ve-chip-btn" data-act="item-next" title="Next" aria-label="Next" ${i < list.length - 1 ? '' : 'disabled'}>${ICON.right}</button>
        ${isCards ? `<button type="button" class="ve-chip-btn" data-act="item-up" title="Move earlier on the page" ${i ? '' : 'disabled'}>${ICON.up} Move</button>
        <button type="button" class="ve-chip-btn is-danger" data-act="item-del" title="Remove from the page">${ICON.bin}</button>` : ''}</div>`;
      body = Array.isArray(v) // a [heading, paragraphs] part
        ? control(s.id, { t: 'text', path: [...path, 0], key: 'title' }, s.data) + control(s.id, { t: 'lines', path: [...path, 1], key: 'paragraphs', para: true }, s.data)
        : walk(v, path, '').map((n) => control(s.id, n, s.data)).join('');
    } else {
      const nodes = walk(v, path, String(top));
      body = nodes.map((n) => control(s.id, n, s.data)).join('');
      if (nodes.length === 1) body = body.replace(/<(label|span) class="ve-label"( for="[^"]*")?>[^<]*/, (m, tag, f) => `<${tag} class="ve-label ve-label-solo"${f || ''}>`);
    }
    const p = pubSec(s.id);
    const dirty = !same(getAt(s.data, [top]), getAt(p.data, [top]));
    const vis = B.canHide ? `<label class="ve-switch">Show “${esc(secName(s))}” on the website<input type="checkbox" data-act="visible" data-sid="${s.id}" ${s.visible ? 'checked' : ''}></label>` : '';
    panel.innerHTML = head(crumbs.join('<span aria-hidden="true">›</span>'), title, extra) + `<div class="ve-pb">${s.visible ? '' : `<div class="ve-note">${ICON.info}<span>This section is hidden, so visitors don’t see it. Switch it on below to show it.</span></div>`}
      ${body}${changedRow(dirty, 'revert-group')}${!isItem && vis ? vis : ''}</div>`;
  }
  function renderOutline() {
    const ch = changes(); const dirtyGroup = (sid, gk) => ch.some((c) => String(c.sid) === String(sid) && c.path && c.path[0] === gk);
    const groupRow = (s, g) => {
      const v = s.data[g.gk];
      const photo = g.nodes.length === 1 && g.nodes[0].t === 'photo' ? v : null;
      const icon = photo && mediaById.has(photo) ? `<img src="${mediaSrc(photo, true)}" alt="">` : ICON[{ photo: 'photo', photos: 'photo', lines: 'list', cards: 'cards', tuples: 'cards', pairs: 'box', boxes: 'box', link: 'link' }[g.nodes[0].t] || (HEADINGS.test(g.gk) ? 'title' : 'text')];
      return `<button type="button" class="ve-item" data-act="goto" ${pathAttr(s.id, [g.gk])}><span class="ve-tile">${icon}</span>
        <span class="ve-item-t"><b>${esc(nameOf([g.gk]))}</b><small>${esc(g.nodes[0].t === 'boxes' ? (v.length ? `${v.length} hidden` : 'All showing') : snippet(v) || (g.nodes[0].t === 'photo' ? 'Photo' : 'Empty'))}</small></span>${dirtyGroup(s.id, g.gk) ? '<span class="ve-dot" title="Changed"></span>' : ''}${chev}</button>`;
    };
    // text that has words but can't be found on the page is listed separately (e.g. shown elsewhere, like instructor bios)
    const hiddenRows = [];
    const unseen = (s, g) => mapped && s.visible && g.nodes[0].t !== 'boxes' && snippet(s.data[g.gk]) && !onPage(s.id, g.gk) && g.nodes.some((n) => n.t !== 'photo' && n.t !== 'photos' && n.t !== 'link');
    const secs = S.sections.map((s) => {
      const all = groupsOf(s); if (!all.length) return '';
      const gs = all.filter((g) => { if (unseen(s, g)) { hiddenRows.push(groupRow(s, g)); return false; } return true; });
      if (!gs.length) return '';
      return `<div class="ve-card ${s.visible ? '' : 'is-off'}"><div class="ve-card-h"><span>${esc(secName(s))}</span>
        ${B.canHide ? `<label class="ve-mini-switch">${s.visible ? 'Showing' : 'Hidden'}<span class="ve-switch" style="padding:0;border:0;background:none"><input type="checkbox" data-act="visible" data-sid="${s.id}" ${s.visible ? 'checked' : ''} aria-label="Show ${esc(secName(s))}"></span></label>` : ''}</div>
        ${gs.map((g) => groupRow(s, g)).join('')}</div>`;
    }).join('');
    const site = S.site ? `<div class="ve-card"><div class="ve-card-h"><span>On every page</span></div>${SITE.map((g) => `<button type="button" class="ve-item" data-act="goto-site" data-gk="${g.gk}">
      <span class="ve-tile">${ICON.globe}</span><span class="ve-item-t"><b>${esc(g.label)}</b><small>${esc(S.site[g.fields[0][0]])}</small></span>${ch.some((c) => c.sid === 'site' && c.path[0] === g.gk) ? '<span class="ve-dot"></span>' : ''}${chev}</button>`).join('')}</div>` : '';
    const pageTitle = (B.pages.find((x) => x.slug === B.slug) || {}).title || B.slug;
    panel.innerHTML = head('Editing', titleHtml(pageTitle), '<p class="ve-lead">Click any words or photo on the page to change them, or pick from the list.</p>') + `<div class="ve-pb">
      ${!B.seenTip ? `<div class="ve-tip">${ICON.hand}<span><b>Changes are private until you publish.</b> They are saved as a draft as you type. Press Publish when you’re happy.</span></div>` : ''}
      ${secs}
      <div class="ve-card"><button type="button" class="ve-item" data-act="goto-page"><span class="ve-tile">${ICON.gear}</span><span class="ve-item-t"><b>Search &amp; sharing</b><small>${esc(S.title)}</small></span>${ch.some((c) => c.sid === 'page') ? '<span class="ve-dot"></span>' : ''}${chev}</button></div>
      ${site}
      ${hiddenRows.length ? `<details class="ve-card ve-more"><summary class="ve-card-h"><span>Not shown on this page (${hiddenRows.length})</span></summary><p class="ve-help" style="padding:10px 14px 0">These words are saved with the page but the page doesn’t show them — usually because the same thing is shown from somewhere else (for example the instructor bio, from Staff).</p>${hiddenRows.join('')}</details>` : ''}
      ${B.sells && B.owner ? `<div class="ve-note">${ICON.info}<span>Choosing what can be booked on this page is in the <a href="/admin/pages/${esc(B.slug)}">booking options</a>.</span></div>` : ''}
      <datalist id="ve-pages">${B.pages.map((x) => `<option value="${x.slug === 'home' ? '/' : '/' + esc(x.slug)}">${esc(x.title)}</option>`).join('')}</datalist></div>`;
  }
  // after a change: update only the small things (changed notes, outline dots) without rebuilding the inputs
  function refreshPanelBits() {
    // "Draft saved" only once the server has it; until then the change is on its way
    showStatus(failed ? 'error' : saveTimer || saving ? 'saving' : 'saved');
  }

  // ---- panel events
  panel.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.page) { before(); S[t.dataset.page] = t.value; if (t.id === 'pg-meta') $('#pg-count').textContent = `${t.value.length} / 160`; changed(); return; }
    if (t.dataset.site) { before(); S.site[t.dataset.site] = t.value; patch('site', [t.dataset.site], t.value); changed(); return; }
    if (!t.dataset.path || t.type === 'checkbox') return;
    const s = secById(t.dataset.sid), p = JSON.parse(t.dataset.path);
    if ('link' in t.dataset) {
      const ok = !t.value.trim() || LINK.test(t.value.trim());
      t.classList.toggle('is-bad', !ok);
      const help = panel.querySelector(`[data-help-for="${t.id}"]`);
      if (help) { help.classList.toggle('is-bad', !ok); help.textContent = ok ? 'A page on this site starts with /, for example /classes/hand-building.' : 'Start with / for a page on this site, or https:// for another website.'; }
      if (!ok || !t.value.trim()) return;
      before(); setAt(s.data, p, t.value.trim()); changed(); return;
    }
    before(); setAt(s.data, p, t.value); patch(s.id, p, t.value); changed();
  });
  panel.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.act === 'box') {
      before(true); const s = secById(t.dataset.sid), p = JSON.parse(t.dataset.path); const cur = new Set(getAt(s.data, p));
      t.checked ? cur.delete(t.dataset.box) : cur.add(t.dataset.box); setAt(s.data, p, [...cur]); changed({ reload: true });
      toast(t.checked ? 'Shown again (after you publish).' : 'Hidden. Its words stay saved — switch it back on any time.'); return;
    }
    if (t.dataset.act === 'visible') {
      before(true); const s = secById(t.dataset.sid); s.visible = t.checked; changed({ reload: true }); render();
      toast(t.checked ? 'Shown on the website (after you publish).' : 'Hidden. Nothing is deleted — switch it back on any time.');
    }
  });
  panel.addEventListener('mousedown', (e) => { if (e.target.closest('[data-act="accent"]')) e.preventDefault(); });
  panel.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]'); if (!b || b.tagName === 'INPUT') return;
    const act = b.dataset.act;
    const s = b.dataset.sid ? secById(b.dataset.sid) : sel && sel.sid && sel.sid !== 'site' && sel.sid !== 'page' ? secById(sel.sid) : null;
    const p = b.dataset.path ? JSON.parse(b.dataset.path) : null;
    if (act === 'close') return select(null);
    if (act === 'goto') { select({ sid: s.id, path: p }); return; }
    if (act === 'goto-page') return select({ sid: 'page' });
    if (act === 'goto-site') return select({ sid: 'site', path: [b.dataset.gk] });
    if (act === 'open') return select({ sid: s.id, path: p });
    if (act === 'accent') return accent(document.getElementById(b.dataset.for));
    if (act === 'pick') return pickPhoto(s, p);
    if (act === 'photo-add') return pickPhoto(s, p, true);
    if (act === 'revert-page') { before(true); S.title = P.title; S.meta = P.meta; changed(); render(); return toast('Put back to what’s live.'); }
    if (act === 'revert-site') { before(true); const g = SITE.find((x) => x.gk === sel.path[0]); g.fields.forEach(([k]) => { S.site[k] = P.site[k]; patch('site', [k], S.site[k]); }); changed(); render(); return toast('Put back to what’s live.'); }
    if (act === 'revert-group') { before(true); const top = sel.path[0]; s.data[top] = annotate(clone(pubSec(s.id).data[top])); if (getAt(s.data, sel.path) === undefined) sel.path = [top]; changed({ reload: true }); render(); return toast('Put back to what’s live.'); }
    const listPath = p, list = p && getAt(s.data, listPath), i = Number(b.dataset.i);
    if (act === 'row-add') { before(true); list.push(''); changed({ reload: true }); render(); const ins = panel.querySelectorAll(`[data-path^="${CSS.escape(JSON.stringify(listPath).slice(0, -1))}"]`); const last = [...panel.querySelectorAll('.ve-row .ve-input, .ve-row .ve-text')].filter((x) => x.dataset.path === JSON.stringify([...listPath, list.length - 1])); (last[0] || ins[ins.length - 1])?.focus(); return; }
    if (act === 'row-del') { before(true); list.splice(i, 1); changed({ reload: true }); render(); return toast('Removed. Undo brings it back.'); }
    if (act === 'row-up' || act === 'row-down') { const j = act === 'row-up' ? i - 1 : i + 1; before(true); [list[i], list[j]] = [list[j], list[i]]; changed({ reload: true }); render(); return; }
    if (act === 'card-add') { before(true); const tpl = blank(list[list.length - 1]); list.push(tpl); changed({ reload: true }); select({ sid: s.id, path: [...listPath, list.length - 1] }); return toast('Added an empty one at the end — fill it in.'); }
    if (act === 'item-prev' || act === 'item-next') { const k = sel.path[sel.path.length - 1] + (act === 'item-prev' ? -1 : 1); select({ sid: sel.sid, path: [...sel.path.slice(0, -1), k] }); return; }
    if (act === 'item-up') { const lp = sel.path.slice(0, -1), k = sel.path[sel.path.length - 1], arr = getAt(secById(sel.sid).data, lp); before(true); [arr[k - 1], arr[k]] = [arr[k], arr[k - 1]]; changed({ reload: true }); select({ sid: sel.sid, path: [...lp, k - 1] }); return; }
    if (act === 'item-del') {
      const lp = sel.path.slice(0, -1), k = sel.path[sel.path.length - 1], arr = getAt(secById(sel.sid).data, lp);
      if (arr.length <= 1) return toast('The last one can’t be removed. Change its words instead.');
      before(true); arr.splice(k, 1); changed({ reload: true }); select({ sid: sel.sid, path: lp }); return toast('Removed. Undo brings it back.');
    }
  });
  const blank = (x) => typeof x === 'string' ? '' : Array.isArray(x) ? x.map(blank) : x && typeof x === 'object'
    ? Object.fromEntries(Object.entries(x).filter(([k]) => k !== '_src').map(([k, v]) => [k, k === 'href' || FIXED.test(k) || PHOTO_KEYS.has(k) ? v : blank(v)])) : x;
  function accent(inp) {
    if (!inp) return;
    const a0 = inp.selectionStart, b0 = inp.selectionEnd, v = inp.value.replace(/\*/g, '');
    let a = a0 - (inp.value.slice(0, a0).match(/\*/g) || []).length, z = b0 - (inp.value.slice(0, b0).match(/\*/g) || []).length;
    while (a < z && v[a] === ' ') a++; while (z > a && v[z - 1] === ' ') z--;
    while (a > 0 && /\S/.test(v[a - 1])) a--; while (z < v.length && /\S/.test(v[z])) z++;
    if (a === z) return toast('Select a word in the box first, then press Italic accent.');
    inp.value = v.slice(0, a) + '*' + v.slice(a, z) + '*' + v.slice(z);
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    inp.focus();
  }

  // ---- photo library
  function pickPhoto(s, p, adding) {
    const current = adding ? null : getAt(s.data, p);
    const box = document.createElement('div');
    box.className = 've-lib';
    box.innerHTML = `<div class="ve-lib-box" role="dialog" aria-modal="true" aria-labelledby="ve-lib-t"><div class="ve-lib-h"><h2 id="ve-lib-t">Choose a photo</h2>
      <input class="ve-input" type="search" placeholder="Search by name" aria-label="Search photos"><button type="button" class="ve-close" data-x aria-label="Close">${ICON.x}</button></div>
      <div class="ve-lib-scroll"><div class="ve-lib-grid">${B.media.map((m) => `<button type="button" data-id="${m.id}" aria-pressed="${String(m.id) === String(current)}" title="${esc(m.alt || m.key)}" data-name="${esc((m.alt + ' ' + m.key).toLowerCase())}"><img src="/media/${esc(encodeURI(m.thumb))}" alt="${esc(m.alt)}" loading="lazy"></button>`).join('')}</div></div>
      <div class="ve-lib-foot"><button type="button" class="ve-chip-btn" data-up>${ICON.plus} Upload a new photo</button><input type="file" accept="image/jpeg,image/png,image/webp" hidden data-file> <span data-upmsg>JPG, PNG or WebP. It is also added to your Media library.</span></div></div>`;
    document.body.appendChild(box);
    const close = () => { box.remove(); document.removeEventListener('keydown', onEsc); };
    const onEsc = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onEsc);
    box.querySelector('input').focus();
    box.querySelector('input').addEventListener('input', (e) => { const q = e.target.value.trim().toLowerCase(); box.querySelectorAll('[data-id]').forEach((b) => { b.hidden = q && !b.dataset.name.includes(q); }); });
    const choose = (id) => {
      before(true);
      if (adding) { getAt(s.data, p).push(id); changed({ reload: true }); }
      else { setAt(s.data, p, id); patchPhoto(s.id, p, id); changed({ reload: true }); }
      close(); render(); toast('Photo changed.');
    };
    const file = box.querySelector('[data-file]'), upmsg = box.querySelector('[data-upmsg]');
    box.querySelector('[data-up]').addEventListener('click', () => file.click());
    file.addEventListener('change', async () => {
      const f = file.files[0]; if (!f) return;
      if (f.size > 8 * 1024 * 1024) { upmsg.textContent = 'That photo is too large. Use one under 8 MB.'; return; }
      upmsg.textContent = 'Uploading…';
      try {
        const fd = new FormData(); fd.append('file', f); fd.append('alt', f.name.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').slice(0, 120));
        const r = await fetch('/admin/media/upload?json=1', { method: 'POST', body: fd, credentials: 'same-origin' });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.id) { upmsg.textContent = j.error || 'The upload didn’t work. Try again.'; return; }
        const m = { id: j.id, key: j.key, thumb: j.thumb || j.key, alt: j.alt || '' };
        B.media.unshift(m); mediaById.set(m.id, m); choose(m.id);
      } catch { upmsg.textContent = 'The upload didn’t work. Check your connection and try again.'; }
    });
    box.addEventListener('click', (e) => {
      if (e.target === box || e.target.closest('[data-x]')) return close();
      if (e.target.closest('[data-up]')) return;
      const b = e.target.closest('[data-id]'); if (!b) return;
      const id = Number(b.dataset.id);
      choose(id);
    });
  }

  // ---- top bar
  function undoRedo(from, to) {
    if (!from.length) return;
    clearTimeout(burst); burst = null;
    to.push(snap()); restore(from.pop());
    if (sel && sel.sid && sel.sid !== 'page' && sel.sid !== 'site' && getAt(secById(sel.sid).data, sel.path) === undefined) sel = null;
    changed({ reload: true }); render(); paintSelection(false);
  }
  $('#ve-undo').addEventListener('click', () => undoRedo(undoStack, redoStack));
  $('#ve-redo').addEventListener('click', () => undoRedo(redoStack, undoStack));
  function keys(e) {
    const mod = e.metaKey || e.ctrlKey; if (!mod || e.key.toLowerCase() !== 'z') return;
    if (e.target && /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return; // let fields undo their own typing
    e.preventDefault(); e.shiftKey ? undoRedo(redoStack, undoStack) : undoRedo(undoStack, redoStack);
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !document.querySelector('.ve-lib, .ve-confirm') && !/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) select(null); keys(e); });
  document.querySelectorAll('[data-device]').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('[data-device]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    $('#ve-sheet').classList.toggle('is-phone', b.dataset.device === 'phone');
  }));
  $('#ve-page').addEventListener('change', async (e) => { await flush(); location.href = `/admin/pages/${e.target.value}/visual`; });
  $('#ve-publish').addEventListener('click', async () => {
    const btn = $('#ve-publish'); btn.disabled = true; btn.textContent = 'Publishing…';
    try {
      await flush();
      const r = await fetch(`/admin/pages/${B.slug}/publish`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', credentials: 'same-origin' });
      if (r.status === 409) { stale(); return; }
      if (!r.ok) throw new Error();
      const res = await r.json(); if (res.base) B.base = res.base; B.rev = 0;
      P = { title: S.title, meta: S.meta, sections: S.sections.map((s) => ({ id: s.id, visible: s.visible, data: strip(clone(s.data)) })), site: S.site ? clone(S.site) : P.site };
      showStatus('published'); render(); reloadPreview();
      toast('Published. Visitors now see your changes.');
    } catch { toast('Publishing didn’t work. Check your connection and try again.'); showStatus('saved'); }
    btn.textContent = 'Publish';
  });
  $('#ve-discard').addEventListener('click', () => {
    if (document.querySelector('.ve-confirm')) return;
    const n = changes().length;
    const box = document.createElement('div'); box.className = 've-confirm'; box.setAttribute('role', 'alertdialog');
    box.innerHTML = `<h3>Discard ${n} change${n > 1 ? 's' : ''}?</h3><p>The page goes back to what visitors see now. This can’t be undone.</p><div><button type="button" class="ve-btn" data-no>Keep editing</button><button type="button" class="ve-btn is-danger" data-yes>Discard</button></div>`;
    document.body.appendChild(box); box.querySelector('[data-no]').focus();
    box.addEventListener('click', async (e) => {
      if (e.target.closest('[data-no]')) return box.remove();
      if (!e.target.closest('[data-yes]')) return;
      clearTimeout(saveTimer); saveTimer = null; again = false; if (saving) await saving;
      const r = await fetch(`/admin/pages/${B.slug}/discard`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', credentials: 'same-origin' });
      if (r.ok) { failed = false; location.reload(); } else toast('That didn’t work. Try again.');
    });
  });

  // the page was changed somewhere else (the form editor) after this editor opened
  // who = another admin (or another tab) saved this page's draft; null = the live page changed in the form editor
  function stale(who) {
    clearTimeout(saveTimer); saveTimer = null; failed = false;
    status.className = 've-status is-error'; status.textContent = who ? 'Someone else is editing this page' : 'This page was changed elsewhere';
    if (document.querySelector('.ve-confirm')) return;
    const box = document.createElement('div'); box.className = 've-confirm'; box.setAttribute('role', 'alertdialog');
    box.innerHTML = who
      ? `<h3>${esc(who)} is editing this page too</h3><p>Their changes were saved a moment ago, so yours from the last few seconds were not. Reload to continue from their version — two people can’t edit the same page at once.</p><div><button type="button" class="ve-btn is-danger" data-reload>Reload</button></div>`
      : '<h3>This page was just changed elsewhere</h3><p>Someone saved it in the form editor after you opened it. Reload to continue from the newest version.</p><div><button type="button" class="ve-btn is-danger" data-reload>Reload</button></div>';
    document.body.appendChild(box); box.querySelector('[data-reload]').addEventListener('click', () => location.reload());
  }
  let toastTimer;
  function toast(m) { const t = $('#ve-toast'); t.textContent = m; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 3600); }

  render(); showStatus(B.draftAt ? 'saved' : 'idle');
  if (B.setAside) toast('Unpublished changes from earlier were cleared, because this page was saved in the form editor since.');
})();
