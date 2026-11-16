// Frontend JS → replaces Amelia’s single checkbox with 2 radio options
(function () {
  'use strict';

  const COOKIE_NAME = 'amelia_pay_choice';
  const RADIO_WRAP_CLASS = 'deb-pay-choice-wrap';

  function setCookie(name, value, minutes = 120) {
    const d = new Date();
    d.setTime(d.getTime() + (minutes * 60 * 1000));
    document.cookie = name + '=' + encodeURIComponent(value) + '; expires=' + d.toUTCString() + '; path=/; SameSite=Lax';
  }

  function getCookie(name) {
    const match = document.cookie.match(new RegExp('(?:^|; )' + name.replace(/[-[\]/{}()*+?.\\^$|]/g, '\\$&') + '=([^;]*)'));
    return match ? decodeURIComponent(match[1]) : null;
  }

  function parseMoney(text) {
    if (!text) return 0;
    const cleaned = text.replace(/[^0-9.,-]/g, '').replace(/,/g, '');
    const val = parseFloat(cleaned);
    return isNaN(val) ? 0 : val;
  }

  function formatMoney(value, sampleText) {
    const prefix = sampleText && sampleText.includes('CA$') ? 'CA$' : '$';
    return prefix + Number(value).toFixed(2);
  }

  function injectStyles() {
    if (document.getElementById('deb-pay-choice-style')) return;

    const style = document.createElement('style');
    style.id = 'deb-pay-choice-style';
    style.textContent = `
      .${RADIO_WRAP_CLASS} {
        margin-top: 18px;
      }
      .deb-pay-choice-box {
        border: 1px solid #d9d9d9;
        border-radius: 16px;
        padding: 18px 20px;
        background: #fff;
      }
      .deb-pay-choice-title {
        font-size: 15px;
        font-weight: 600;
        margin-bottom: 12px;
      }
      .deb-pay-choice-item {
        display: flex;
        align-items: center;
        gap: 12px;
        cursor: pointer;
        font-size: 16px;
        line-height: 1.4;
      }
      .deb-pay-choice-item + .deb-pay-choice-item {
        margin-top: 14px;
      }
      .deb-pay-choice-item input[type="radio"] {
        width: 18px;
        height: 18px;
        margin: 0;
        cursor: pointer;
      }
    `;
    document.head.appendChild(style);
  }

  function findPaymentRoot() {
    const headings = Array.from(document.querySelectorAll('h1, h2, h3, div, p, span'));
    return headings.find(el => (el.textContent || '').trim().toLowerCase() === 'payments')?.closest('.amelia-v2-booking, .am-fs__main-content, .am-body, .am-popup, .el-dialog, .am-modal, body') || document.body;
  }

  function findSummaryBox(root) {
    const candidates = Array.from(root.querySelectorAll('div'));
    for (const el of candidates) {
      const text = (el.textContent || '').toLowerCase();
      if (
        text.includes('total amount:') &&
        text.includes('paying now:') &&
        text.includes('paying later:')
      ) {
        return el;
      }
    }
    return null;
  }

  function findNativeFullAmountRow(root) {
    const nodes = Array.from(root.querySelectorAll('label, div, span, p'));
    for (const el of nodes) {
      const txt = (el.textContent || '').trim().toLowerCase();
      if (txt === 'i want to pay full amount' || txt.includes('i want to pay full amount')) {
        return el.closest('label, .el-checkbox, .am-checkbox, .am-fs__checkbox, .am-payments__checkbox, div') || el;
      }
    }
    return null;
  }

  function getMoneyRows(summaryBox) {
    const nodes = Array.from(summaryBox.querySelectorAll('div, p, span'));

    let totalLabel = null;
    let payNowLabel = null;
    let payLaterLabel = null;

    for (const el of nodes) {
      const txt = (el.textContent || '').trim().toLowerCase();
      if (!totalLabel && txt === 'total amount:') totalLabel = el;
      if (!payNowLabel && txt === 'paying now:') payNowLabel = el;
      if (!payLaterLabel && txt === 'paying later:') payLaterLabel = el;
    }

    function nextValue(labelEl) {
      if (!labelEl) return null;
      let sib = labelEl.nextElementSibling;
      while (sib) {
        const txt = (sib.textContent || '').trim();
        if (txt) return sib;
        sib = sib.nextElementSibling;
      }
      return null;
    }

    return {
      totalValue: nextValue(totalLabel),
      payNowValue: nextValue(payNowLabel),
      payLaterValue: nextValue(payLaterLabel)
    };
  }

  function updateSummary(summaryBox, choice) {
    const rows = getMoneyRows(summaryBox);
    if (!rows.totalValue || !rows.payNowValue || !rows.payLaterValue) return;

    const totalText = rows.totalValue.textContent.trim();
    const total = parseMoney(totalText);
    if (!total) return;

    const deposit = Math.round(total * 0.4 * 100) / 100;
    const later = Math.round((total - deposit) * 100) / 100;

    if (choice === 'full') {
      rows.payNowValue.textContent = formatMoney(total, totalText);
      rows.payLaterValue.textContent = formatMoney(0, totalText);
    } else {
      rows.payNowValue.textContent = formatMoney(deposit, totalText);
      rows.payLaterValue.textContent = formatMoney(later, totalText);
    }
  }

  function buildRadioBlock(summaryBox, root) {
    if (!summaryBox || root.querySelector('.' + RADIO_WRAP_CLASS)) return;

    const wrap = document.createElement('div');
    wrap.className = RADIO_WRAP_CLASS;
    wrap.innerHTML = `
      <div class="deb-pay-choice-box">
        <div class="deb-pay-choice-title">Choose payment option</div>
        <label class="deb-pay-choice-item">
          <input type="radio" name="deb_pay_choice" value="deposit">
          <span>Pay 40% deposit now</span>
        </label>
        <label class="deb-pay-choice-item">
          <input type="radio" name="deb_pay_choice" value="full">
          <span>Pay full amount now</span>
        </label>
      </div>
    `;

    const saved = getCookie(COOKIE_NAME) || 'deposit';
    const selected = wrap.querySelector('input[value="' + saved + '"]');
    if (selected) selected.checked = true;

    wrap.addEventListener('change', function (e) {
      const input = e.target;
      if (!input || input.name !== 'deb_pay_choice') return;

      setCookie(COOKIE_NAME, input.value, 120);
      updateSummary(summaryBox, input.value);

      const nativeRow = findNativeFullAmountRow(root);
      if (nativeRow) {
        const checkbox = nativeRow.querySelector('input[type="checkbox"]');
        if (checkbox) {
          const wantFull = input.value === 'full';
          if (checkbox.checked !== wantFull) {
            checkbox.checked = wantFull;
            checkbox.dispatchEvent(new Event('input', { bubbles: true }));
            checkbox.dispatchEvent(new Event('change', { bubbles: true }));
          }
        }
      }
    });

    summaryBox.insertAdjacentElement('afterend', wrap);

    const nativeRow = findNativeFullAmountRow(root);
    if (nativeRow) {
      nativeRow.style.display = 'none';
    }

    updateSummary(summaryBox, saved);
  }

  function init() {
    injectStyles();

    const root = findPaymentRoot();
    if (!root) return;

    const summaryBox = findSummaryBox(root);
    if (!summaryBox) return;

    buildRadioBlock(summaryBox, root);
  }

  document.addEventListener('DOMContentLoaded', function () {
    init();

    const observer = new MutationObserver(function () {
      init();
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true
    });
  });
})();