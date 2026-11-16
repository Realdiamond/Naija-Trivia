// Square Web Payments card form. The card number is entered inside Square's iframe and turned into a one-time token;
// only that token is sent to our server.
(async () => {
  const form = document.getElementById('pay');
  if (!form || !window.Square) return;
  const btn = document.getElementById('pay-btn');
  const errBox = document.getElementById('pay-error');
  const showError = (m) => { errBox.textContent = m; errBox.hidden = false; };
  let card;
  try {
    const payments = window.Square.payments(form.dataset.app, form.dataset.location);
    card = await payments.card({ style: { input: { fontSize: '16px' }, '.input-container.is-focus': { borderColor: '#A3532F' } } });
    await card.attach('#card');
    btn.disabled = false;
  } catch (e) {
    showError('The card form could not load. Please refresh the page.');
    return;
  }
  let busy = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    busy = true; btn.disabled = true; errBox.hidden = true;
    const label = btn.querySelector('span'); const original = label.textContent; label.textContent = 'Processing…';
    try {
      const [given, ...rest] = (form.dataset.name || '').split(' ');
      const result = await card.tokenize({
        amount: form.dataset.amount, currencyCode: 'CAD', intent: 'CHARGE', customerInitiated: true, sellerKeyedIn: false,
        billingContact: { givenName: given || undefined, familyName: rest.join(' ') || undefined, email: form.dataset.email || undefined },
      });
      if (result.status !== 'OK') throw new Error((result.errors && result.errors[0] && result.errors[0].message) || 'Please check your card details.');
      const res = await fetch('/api/orders/' + encodeURIComponent(form.dataset.order) + '/pay', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin',
        body: JSON.stringify({ sourceId: result.token, verificationToken: result.details && result.details.verificationToken }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.ok && data.redirect) { location.href = data.redirect; return; }
      throw new Error(data.error || 'The payment could not be completed.');
    } catch (err) {
      showError(err.message);
      busy = false; btn.disabled = false; label.textContent = original;
    }
  });
  // countdown for the seat hold
  const t = document.querySelector('[data-expires]');
  if (t) {
    const end = new Date(t.dataset.expires).getTime();
    const tick = () => { const s = Math.max(0, Math.round((end - Date.now()) / 1000)); t.textContent = s ? `Your spot is held for ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : 'Your hold has expired — please start again.'; if (s) setTimeout(tick, 1000); };
    tick();
  }
})();
