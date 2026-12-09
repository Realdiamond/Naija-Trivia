// Checkout (step 2): live price, Apple Pay / Google Pay / card, and paying.
// Card numbers are typed inside Square's own frame and turned into a one-time token; only that token reaches our server.
// Order of things when Pay is pressed: check the form → get the token (the wallet sheet opens straight away, as Apple
// requires) → make the order, which holds the places → charge. Nothing is held while the customer is typing.
// Also used on /order/<id> (an order the studio made): there the order exists already, so it only pays.
(() => {
  const form = document.getElementById('ck');
  if (!form) return;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const cfg = form.dataset.checkout ? JSON.parse(form.dataset.checkout) : null; // null on /order/<id>
  const payBtn = $('[data-pay]', form), payLabel = $('[data-pay-label]', form), errBox = $('[data-pay-error]', form);
  const appleBtn = $('[data-apple]', form), gpayBox = $('[data-gpay]', form);
  const st = {
    seats: Number(($('[data-seats]') || {}).textContent || 1), code: '', charge: Number(form.dataset.charge || 0), total: Number(form.dataset.total || 0),
    order: cfg ? null : form.dataset.order, orderKey: '', orderUntil: 0, orderCharge: 0, busy: false, quoting: 0,
  };
  let card = null, apple = null, gpay = null, walletReq = null;
  // a problem the customer may never mention goes to Admin → Site log, with the booking and email it belongs to
  const log = (event, message, detail) => {
    try { if (window.pbtLog) window.pbtLog(event, message, { order: st.order || undefined, email: val('email') || form.dataset.email || undefined, detail }); } catch (e) { /* never break paying */ }
  };

  const money = (c) => { const d = c / 100; return 'CA$' + (Number.isInteger(d) ? d.toLocaleString('en-CA') : d.toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })); };
  const dollars = (c) => (c / 100).toFixed(2);
  const val = (name) => { const el = form.querySelector('[name="' + name + '"]:checked') || form.querySelector('[name="' + name + '"]:not([type=radio])'); return el ? (el.type === 'checkbox' ? el.checked : el.value.trim()) : ''; };
  // the phone box: a flag and +1 (Canada) to start, any country from the list, the number spaced out as it is typed
  const phoneEl = cfg && $('#ck-phone', form);
  let iti = null;
  if (phoneEl) {
    if (!window.intlTelInput) log('phone_box_failed', 'The phone box script did not load.');
    else {
      try {
        iti = window.intlTelInput(phoneEl, {
          initialCountry: 'ca', countryOrder: ['ca', 'us'], separateDialCode: true, strictMode: true, formatAsYouType: true,
          countrySearch: true, loadUtils: () => import('/js/phone-utils.js'),
        });
        if (iti.promise) iti.promise.catch((e) => log('phone_box_failed', 'The phone number checker did not load: ' + ((e && e.message) || e)));
      } catch (e) { iti = null; log('phone_box_failed', (e && e.message) || String(e)); }
    }
  }
  const phoneReady = () => !!(iti && window.intlTelInput && window.intlTelInput.utils);
  /** The phone as sent: "+12045550101" when the checker has loaded, otherwise what was typed (the server tidies it). */
  const phone = () => { const raw = val('phone'); if (!raw || !iti) return raw; try { return iti.getNumber() || raw; } catch (e) { return raw; } };
  const PHONE_BAD = 'Please check the phone number. For a number outside Canada and the US, start with + and the country code.';
  const OFFLINE = 'We couldn’t reach the studio’s website. Please check your connection and try again — you won’t be charged twice.';
  async function post(url, body) {
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify(body || {}) });
      const j = await r.json().catch(() => ({}));
      return Object.assign({ status: r.status }, j);
    } catch (e) { return { ok: false, offline: true, error: OFFLINE, errors: { _: OFFLINE } }; }
  }

  // ---------------------------------------------------------------- messages
  function showError(msg, link) {
    errBox.textContent = msg;
    if (link) { const a = document.createElement('a'); a.href = link.href; a.textContent = link.text; a.className = 'ck-err-link'; errBox.append(' ', a); }
    errBox.hidden = false;
    errBox.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  function clearErrors() {
    errBox.hidden = true; errBox.textContent = '';
    $$('[data-err]', form).forEach((s) => { s.hidden = true; s.textContent = ''; });
    $$('[aria-invalid="true"]', form).forEach((i) => i.removeAttribute('aria-invalid'));
  }
  function fieldErrors(errors) {
    let first = null;
    for (const [k, msg] of Object.entries(errors || {})) {
      if (k === '_') { showError(msg); continue; }
      if (k === 'code') { codeMsg(msg, true); first = first || $('#ck-code'); continue; }
      const span = form.querySelector('[data-err="' + k + '"]');
      const input = form.querySelector('[name="' + k + '"]');
      if (span) { span.textContent = msg; span.hidden = false; }
      if (input) { input.setAttribute('aria-invalid', 'true'); first = first || input; }
      if (!span && !input) showError(msg);
    }
    if (first) { first.focus({ preventScroll: true }); first.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
  }

  // ---------------------------------------------------------------- busy state (one payment at a time)
  function setBusy(on, text) {
    st.busy = on;
    payBtn.disabled = on || (st.charge > 0 && !card);
    payLabel.textContent = on ? (text || 'Processing…') : st.charge > 0 ? 'Pay ' + money(st.charge) : 'Confirm booking';
    if (appleBtn) appleBtn.disabled = on;
    if (gpayBox) gpayBox.classList.toggle('is-busy', on);
    form.setAttribute('aria-busy', on ? 'true' : 'false');
  }
  function setCharge(c) {
    st.charge = c;
    $$('[data-mode="pay"]', form).forEach((el) => { el.hidden = c <= 0; });
    $$('[data-mode="free"]', form).forEach((el) => { el.hidden = c > 0; });
    if (!st.busy) setBusy(false);
    if (walletReq && c > 0) { try { walletReq.update({ total: { amount: dollars(c), label: 'Pottery by Tolu' } }); } catch (e) { /* the sheet keeps the old amount; the order check below catches a change */ } }
  }

  // ---------------------------------------------------------------- the summary (checkout only)
  const linesBox = $('[data-lines]');
  function renderLines(lines) {
    if (!linesBox) return;
    linesBox.textContent = '';
    for (const l of lines) {
      const row = document.createElement('div'); row.className = 'is-' + l.kind;
      const dt = document.createElement('dt'); dt.textContent = l.label;
      const dd = document.createElement('dd'); dd.textContent = l.cents < 0 ? '−' + money(-l.cents) : money(l.cents);
      row.append(dt, dd); linesBox.appendChild(row);
    }
  }
  const codeInput = $('#ck-code'), applyBtn = $('[data-apply]'), codeMsgEl = $('[data-code-msg]');
  function codeMsg(msg, bad) { if (!codeMsgEl) return; codeMsgEl.textContent = msg || ''; codeMsgEl.classList.toggle('is-bad', !!bad); codeMsgEl.classList.toggle('is-good', !!msg && !bad); }
  function setApplied(on) {
    if (!codeInput) return;
    codeInput.readOnly = on; applyBtn.textContent = on ? 'Remove' : 'Apply'; applyBtn.dataset.applied = on ? '1' : '';
    $('[data-code-box]').classList.toggle('is-applied', on);
  }

  let seq = 0;
  async function quote() {
    if (!cfg) return true;
    const mine = ++seq; st.quoting++;
    if (linesBox) linesBox.setAttribute('aria-busy', 'true');
    const r = await post('/api/checkout/quote', Object.assign({ kind: cfg.kind, ref: cfg.ref, seats: st.seats, code: st.code, delivery: val('delivery') }, cfg.picks));
    st.quoting--;
    if (mine !== seq) return false;
    if (linesBox) linesBox.removeAttribute('aria-busy');
    if (!r.ok) {
      if (r.field === 'code') { const tried = st.code; st.code = ''; setApplied(false); codeMsg(r.error, true); if (tried) await quote(); return false; }
      showError(r.error || OFFLINE, r.code === 'full' || r.code === 'date' ? { href: cfg.booking, text: 'Pick another time' } : null);
      return false;
    }
    renderLines(r.lines); st.total = r.total; setCharge(r.charge);
    if (st.code) { setApplied(true); codeMsg(r.codeMsg, false); }
    return true;
  }

  if (cfg) {
    // people
    const out = $('[data-seats]');
    $$('[data-step]').forEach((b) => b.addEventListener('click', () => {
      const n = Math.max(1, Math.min(cfg.max, st.seats + Number(b.dataset.step)));
      if (n === st.seats || st.busy) return;
      st.seats = n; out.textContent = String(n);
      $$('[data-step]').forEach((x) => { x.disabled = (x.dataset.step === '-1' && n <= 1) || (x.dataset.step === '1' && n >= cfg.max); });
      const u = new URL(location.href); u.searchParams.set('seats', String(n)); history.replaceState(null, '', u);
      clearTimeout(st.qt); st.qt = setTimeout(quote, 250);
    }));
    // code
    if (applyBtn) {
      const apply = async () => {
        if (st.busy) return;
        if (applyBtn.dataset.applied) { st.code = ''; codeInput.value = ''; setApplied(false); codeMsg(''); await quote(); codeInput.focus(); return; }
        const v = codeInput.value.trim().toUpperCase().replace(/\s+/g, '');
        if (!v) { codeMsg('Type your code first.', true); codeInput.focus(); return; }
        codeInput.value = v; st.code = v; applyBtn.disabled = true; codeMsg('Checking…');
        await quote(); applyBtn.disabled = false;
      };
      applyBtn.addEventListener('click', apply);
      codeInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); apply(); } });
    }
    // gift card choices
    const syncGift = () => {
      const del = val('delivery') || 'email', who = val('giftFor') || 'someone';
      $$('[data-show]', form).forEach((el) => {
        const k = el.dataset.show;
        el.hidden = (k === 'pickup' && del !== 'pickup') || (k === 'email' && del === 'pickup') || (k === 'someone' && who === 'me') || (k === 'me' && who !== 'me');
      });
    };
    $$('input[name="delivery"], input[name="giftFor"]', form).forEach((i) => i.addEventListener('change', syncGift));
    syncGift();
    // a mistake is cleared as soon as it is fixed
    form.addEventListener('input', (e) => { const n = e.target.name; const s = n && form.querySelector('[data-err="' + n + '"]'); if (s && !s.hidden) { s.hidden = true; e.target.removeAttribute('aria-invalid'); } });
  }

  // ---------------------------------------------------------------- checks before paying (no waiting: wallets must open at once)
  const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/, PHONE = /^[+\d][\d\s().-]{6,}$/;
  function validate() {
    clearErrors();
    if (!cfg) return true;
    const e = {}, gift = cfg.kind === 'gift-card';
    if (!val('firstName')) e.firstName = 'Please enter your first name.';
    if (!val('lastName')) e.lastName = 'Please enter your last name.';
    if (!EMAIL.test(val('email'))) e.email = 'Please enter a valid email.';
    const ph = val('phone');
    if (!ph) { if (!gift) e.phone = 'Please enter a phone number.'; }
    else if (phoneReady()) { if (!iti.isValidNumber()) e.phone = PHONE_BAD; }
    else if (!PHONE.test(ph)) e.phone = PHONE_BAD;
    if (gift && val('delivery') !== 'pickup' && val('giftFor') !== 'me') {
      if (!val('recipientName')) e.recipientName = 'Who is it for?';
      if (!EMAIL.test(val('recipientEmail'))) e.recipientEmail = 'Please enter their email.';
    }
    if (!val('agree')) e.agree = 'Please agree to the refund policy.';
    const human = form.querySelector('.cf-turnstile');
    if (!Object.keys(e).length && human && !val('cf-turnstile-response')) { if (!window.turnstile) log('human_check_failed', 'The “I’m human” check never loaded.'); showError('One moment — the “I’m human” check is still running. Please try again in a second.'); return false; }
    if (Object.keys(e).length) { fieldErrors(e); return false; }
    if (st.quoting) { showError('One moment — updating your total.'); return false; }
    return true;
  }
  const fingerprint = () => JSON.stringify([val('firstName'), val('lastName'), val('email'), phone(), val('delivery'), val('giftFor'), val('recipientName'), val('recipientEmail'), val('message'), val('deliverOn'), st.seats, st.code]);

  /** The order for this checkout: made (places held) on the first Pay, reused for another try with a new card. */
  async function ensureOrder() {
    if (!cfg) return { ok: true, order: st.order, charge: st.charge, confirm: '/order/' + st.order + '/confirm' };
    const key = fingerprint();
    if (st.order && st.orderKey === key && Date.now() < st.orderUntil) return { ok: true, order: st.order, charge: st.orderCharge };
    if (st.order) { post('/api/orders/' + encodeURIComponent(st.order) + '/abandon'); st.order = null; } // changed details: free the old hold
    const r = await post('/api/checkout', Object.assign({
      kind: cfg.kind, ref: cfg.ref, seats: st.seats, code: st.code, agree: !!val('agree'), website: val('website'), turnstile: val('cf-turnstile-response'),
      firstName: val('firstName'), lastName: val('lastName'), email: val('email'), phone: phone(), delivery: val('delivery'), giftFor: val('giftFor'),
      recipientName: val('recipientName'), recipientEmail: val('recipientEmail'), message: val('message'), deliverOn: val('deliverOn'),
    }, cfg.picks));
    if (window.turnstile && form.querySelector('.cf-turnstile')) { try { window.turnstile.reset(); } catch (e) { /* ignore */ } }
    if (r.ok) { st.order = r.order; st.orderKey = key; st.orderUntil = Date.now() + 14 * 60 * 1000; st.orderCharge = r.charge; }
    return r;
  }
  function orderFailed(r) {
    if (r.offline) log('offline', 'Lost the connection while booking.');
    else if (!r.errors || r.status >= 500 || r.gone) log('order_failed', (r.errors && r.errors._) || r.error || ('HTTP ' + r.status), { status: r.status });
    if (r.gone) { showError(r.errors && r.errors._ ? r.errors._ : 'Sorry — that time was just taken. Nothing was charged.', { href: r.back || cfg.booking, text: 'Pick another time' }); return; }
    fieldErrors(r.errors || { _: r.error || OFFLINE });
  }
  async function charge(order, token, verificationToken) {
    setBusy(true, 'Paying…');
    const r = await post('/api/orders/' + encodeURIComponent(order) + '/pay', { sourceId: token, verificationToken });
    if (r.ok && r.redirect) { setBusy(true, 'Paid ✓'); location.href = r.redirect; return true; }
    if (r.offline) log('offline', 'Lost the connection while paying.');
    showError(r.error || OFFLINE);
    return false;
  }
  function confirmFree(r) {
    const f = document.createElement('form'); f.method = 'post'; f.action = r.confirm || ('/order/' + r.order + '/confirm');
    document.body.appendChild(f); f.submit();
  }
  /** After the token: make (or reuse) the order and charge it. The amount must still be what the customer agreed to. */
  async function finish(tokenPromise, method) {
    try {
      const t = await tokenPromise;
      if (!t || t.status !== 'OK') {
        const m = t && t.errors && t.errors[0] && t.errors[0].message;
        if (method === 'card') { showError(m || 'Please check your card details.'); log('card_check_failed', m || (t && t.status) || 'no answer from Square'); }
        else if (t && t.status && t.status !== 'Cancel') log('wallet_failed', m || t.status);
        setBusy(false); return; // a closed wallet sheet: nothing to say
      }
      setBusy(true, 'Reserving your spot…');
      const o = await ensureOrder();
      if (!o.ok) { orderFailed(o); setBusy(false); return; }
      if (o.charge !== st.charge) { log('total_changed', 'Total went from ' + money(st.charge) + ' to ' + money(o.charge) + '.'); setCharge(o.charge); await quote(); showError('Your total changed to ' + money(o.charge) + '. Please check it and press Pay again.'); setBusy(false); return; }
      if (!(await charge(o.order, t.token, t.details && t.details.verificationToken))) setBusy(false);
    } catch (e) { log(method === 'card' ? 'pay_failed' : 'wallet_failed', (e && e.message) || String(e)); showError((e && e.message) || OFFLINE); setBusy(false); }
  }

  // ---------------------------------------------------------------- Pay / Confirm
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (st.busy || !validate()) return;
    if (st.charge <= 0) {
      setBusy(true, 'Confirming…');
      const o = await ensureOrder();
      if (!o.ok) { orderFailed(o); setBusy(false); return; }
      if (o.charge > 0) { setCharge(o.charge); await quote(); showError('Your total changed to ' + money(o.charge) + '. Please choose how to pay.'); setBusy(false); return; }
      confirmFree(o); return;
    }
    if (!card) return;
    setBusy(true);
    const name = (form.dataset.name || '').split(' ');
    const given = val('firstName') || name[0], family = val('lastName') || name.slice(1).join(' ');
    finish(card.tokenize({
      amount: dollars(st.charge), currencyCode: 'CAD', intent: 'CHARGE', customerInitiated: true, sellerKeyedIn: false,
      billingContact: { givenName: given || undefined, familyName: family || undefined, email: val('email') || form.dataset.email || undefined },
    }), 'card');
  });
  // wallets: the sheet must open straight from the tap, so everything before tokenize() is instant
  const walletTap = (w) => (e) => {
    e.preventDefault();
    if (st.busy || !w || st.charge <= 0 || !validate()) return;
    setBusy(true);
    finish(w.tokenize(), 'wallet');
  };
  if (appleBtn) appleBtn.addEventListener('click', (e) => walletTap(apple)(e));
  if (gpayBox) gpayBox.addEventListener('click', (e) => walletTap(gpay)(e));

  // ---------------------------------------------------------------- Square: card field + wallets
  async function startSquare() {
    if (!form.dataset.app) return;
    for (let i = 0; i < 50 && !window.Square; i++) await new Promise((r) => setTimeout(r, 100));
    const box = $('[data-card]', form);
    if (!window.Square) { log('square_missing', 'Square’s script was not there after 5 seconds.'); if (box) box.innerHTML = ''; showError('The card form could not load. Please refresh the page.'); return; }
    let payments;
    try {
      payments = window.Square.payments(form.dataset.app, form.dataset.location);
      card = await payments.card({ style: { input: { fontSize: '16px', color: '#2A221E' }, '.input-container': { borderColor: '#D9C9BC', borderRadius: '12px' }, '.input-container.is-focus': { borderColor: '#A3532F' }, '.message-text': { color: '#7A6A60' } } });
      if (box) box.innerHTML = '';
      await card.attach('#ck-card');
    } catch (e) { log('card_form_failed', (e && e.message) || String(e)); if (box) box.innerHTML = ''; card = null; showError('The card form could not load. Please refresh the page.'); return; }
    setBusy(false);
    try { walletReq = payments.paymentRequest({ countryCode: 'CA', currencyCode: 'CAD', total: { amount: dollars(Math.max(st.charge, 1)), label: 'Pottery by Tolu' } }); } catch (e) { walletReq = null; }
    if (!walletReq) return;
    let any = false;
    try { apple = await payments.applePay(walletReq); appleBtn.hidden = false; any = true; } catch (e) { apple = null; } // only Safari with Apple Pay set up
    try { gpay = await payments.googlePay(walletReq); await gpay.attach('[data-gpay]', { buttonColor: 'black', buttonSizeMode: 'fill', buttonType: 'long' }); gpayBox.hidden = false; any = true; } catch (e) { gpay = null; }
    if (any) { $('[data-wallets]', form).hidden = false; $('[data-or]', form).hidden = false; }
  }
  setBusy(false);
  startSquare();

  // the hold countdown (only on /order/<id>, where the order already holds the places)
  const t = $('[data-expires]');
  if (t) {
    const end = new Date(t.dataset.expires).getTime();
    const tick = () => { const s = Math.max(0, Math.round((end - Date.now()) / 1000)); t.textContent = s ? 'Your spot is held for ' + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') : 'Your hold has expired — please start again.'; if (s) setTimeout(tick, 1000); };
    tick();
  }
  // coming Back to this page from the browser history: never leave it stuck on "Processing…"
  window.addEventListener('pageshow', (e) => { if (e.persisted) setBusy(false); });
})();
