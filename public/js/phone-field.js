// Pottery by Tolu — the smart phone box for the site's forms (the checkout has its own copy in checkout.js).
// Any <input data-phone-box> gets a flag and +1 (Canada) to start, any country from the list, and the number spaced
// out as it is typed. On sending, the number goes to the server in one standard form ("+12045550101") in a hidden
// box; the server checks it again, so the form still works if this script or the number checker does not load.
(() => {
  const boxes = Array.from(document.querySelectorAll('input[data-phone-box]'));
  if (!boxes.length) return;
  const log = (event, message) => { try { if (window.pbtLog) window.pbtLog(event, message); } catch (e) { /* never break the form */ } };
  const BAD = 'Please check the phone number. For a number outside Canada and the US, start with + and the country code.';

  // the stylesheet first, then the script: built without its styles, the country list would show for a moment
  function load(done) {
    const css = new Promise((ok) => {
      const have = document.querySelector('link[href="/phone.css"]');
      if (have) { if (have.sheet) ok(); else { have.addEventListener('load', ok); have.addEventListener('error', ok); } return; }
      const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/phone.css';
      l.onload = ok; l.onerror = () => { log('phone_box_failed', 'The phone box styles did not load.'); ok(); };
      document.head.appendChild(l);
    });
    const js = new Promise((ok, no) => {
      if (window.intlTelInput) return ok();
      const s = document.createElement('script'); s.src = '/js/phone.js';
      s.onload = ok; s.onerror = () => { log('phone_box_failed', 'The phone box script did not load.'); no(); };
      document.head.appendChild(s);
    });
    Promise.all([css, js]).then(done, () => { /* the plain box still works; the server tidies the number */ });
  }

  function showError(input, msg) {
    const holder = input.closest('[data-phone-holder]') || input.parentElement;
    let span = holder.querySelector('[data-phone-err]');
    if (!span) {
      span = holder.querySelector('.field-error, .wpa-field-error');
      if (!span) { span = document.createElement('span'); span.className = 'field-error'; holder.appendChild(span); }
      span.setAttribute('data-phone-err', '');
    }
    span.textContent = msg; span.hidden = !msg;
    if (msg) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
  }

  function setup(input) {
    let iti;
    try {
      iti = window.intlTelInput(input, {
        initialCountry: 'ca', countryOrder: ['ca', 'us'], separateDialCode: true, strictMode: true, formatAsYouType: true,
        countrySearch: true, loadUtils: () => import('/js/phone-utils.js'),
      });
      if (iti.promise) iti.promise.catch((e) => log('phone_box_failed', 'The phone number checker did not load: ' + ((e && e.message) || e)));
    } catch (e) { log('phone_box_failed', (e && e.message) || String(e)); return; }
    const name = input.getAttribute('name') || 'phone';
    const form = input.form;
    if (!form) return;
    let hidden = null;
    input.addEventListener('input', () => showError(input, ''));
    form.addEventListener('submit', (ev) => {
      const raw = input.value.trim();
      const ready = !!(window.intlTelInput && window.intlTelInput.utils);
      if (raw && ready && !iti.isValidNumber()) {
        ev.preventDefault();
        showError(input, BAD);
        input.focus();
        return;
      }
      let num = '';
      if (raw) {
        try { num = iti.getNumber() || ''; } catch (e) { num = ''; }
        if (!num) {
          // the checker has not loaded yet: put the country code in front so the server can read it
          const dial = (iti.getSelectedCountryData() || {}).dialCode;
          num = raw.startsWith('+') || !dial ? raw : '+' + dial + ' ' + (dial === '39' ? raw : raw.replace(/^0+/, ''));
        }
      }
      if (!hidden) {
        hidden = document.createElement('input'); hidden.type = 'hidden'; hidden.name = name;
        input.after(hidden);
        input.removeAttribute('name');
      }
      hidden.value = num;
    });
  }

  load(() => boxes.forEach(setup));
})();
