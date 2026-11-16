// CSS + JS + WooCommerce add-to-cart handler
add_action('wp_footer', function () {
    if (!is_page()) {
        return;
    }
    ?>
    <style>
        .pbt-gc-wrap {
            background: #FAF7F3;
            padding: 90px 40px;
            color: #2C2520;
            font-family: "Playfair Display", serif;
        }

        .pbt-gc-grid {
            max-width: 1280px;
            margin: 0 auto;
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 80px;
            align-items: start;
        }

        .pbt-gc-card {
            width: 100%;
            max-width: 420px;
            aspect-ratio: 1.586;
            border-radius: 16px;
            background: linear-gradient(135deg, #2C2520 0%, #4a3028 50%, #C1714F 100%);
            padding: 32px 36px;
            display: flex;
            flex-direction: column;
            justify-content: space-between;
            box-shadow: 0 40px 80px rgba(193,113,79,0.28), 0 8px 24px rgba(0,0,0,0.22);
            transform: rotate(-1.5deg);
            overflow: hidden;
        }

        .pbt-gc-card-top {
            display: flex;
            align-items: center;
            justify-content: space-between;
            color: rgba(255,255,255,.88);
        }

        .pbt-gc-chip {
            width: 36px;
            height: 28px;
            border-radius: 4px;
            background: linear-gradient(135deg, #d4a843 0%, #e8c86a 40%, #b8882e 100%);
        }

        .pbt-gc-brand {
            font-family: "Italiana", serif;
        }

        .pbt-gc-card-value {
            font-family: "Cormorant Garamond", serif;
            font-size: 3rem;
            color: #fff;
        }

        .pbt-gc-card-sub {
            font-size: .68rem;
            letter-spacing: .16em;
            text-transform: uppercase;
            color: rgba(255,255,255,.45);
        }

        .pbt-gc-trust {
            max-width: 520px;
            display: grid;
            grid-template-columns: repeat(3, 1fr);
            margin-top: 28px;
            border: 1px solid rgba(44,37,32,.12);
            background: #F5EFE6;
        }

        .pbt-gc-trust div {
            text-align: center;
            padding: 18px 10px;
            border-right: 1px solid rgba(44,37,32,.12);
            color: #C1714F;
        }

        .pbt-gc-trust div:last-child {
            border-right: 0;
        }

        .pbt-gc-trust span {
            color: #6B5B52;
            font-size: .78rem;
        }

        .pbt-gc-label,
        .pbt-gc-small-title {
            color: #C1714F;
            font-size: .72rem;
            letter-spacing: .18em;
            text-transform: uppercase;
            font-weight: 600;
            margin-bottom: 14px;
        }

        .pbt-gc-title {
            font-family: "Italiana", serif;
            font-size: clamp(2.4rem, 4vw, 4rem);
            line-height: 1.05;
            margin-bottom: 15px;
        }

        .pbt-gc-title em {
            color: #C1714F;
        }

        .pbt-gc-sub {
            color: #6B5B52;
            line-height: 1.75;
            margin-bottom: 28px;
        }

        .pbt-gc-step-panel {
            display: none;
            animation: pbtGcFade .28s ease;
        }

        .pbt-gc-step-panel.visible {
            display: block;
        }

        @keyframes pbtGcFade {
            from { opacity: 0; transform: translateY(10px); }
            to { opacity: 1; transform: translateY(0); }
        }

        .pbt-gc-simple-heading {
            text-align: center;
            margin-bottom: 34px;
        }

        .pbt-gc-simple-heading h2 {
            margin: 0 0 12px;
            font-family: "Italiana", serif;
            font-size: clamp(2rem, 3vw, 2.8rem);
            color: #2C2520;
            line-height: 1.1;
        }

        .pbt-gc-simple-heading p {
            margin: 0;
            color: #6B5B52;
            font-size: 1rem;
        }

        .pbt-gc-amounts {
            display: flex;
            flex-wrap: wrap;
            gap: 10px;
        }

        .pbt-gc-amt {
            font-family: inherit;
            font-weight: 600;
            padding: 10px 22px;
            border-radius: 30px;
            border: 1px solid rgba(44,37,32,.12);
            background: transparent;
            color: #6B5B52;
            cursor: pointer;
            transition: .25s ease;
        }

        .pbt-gc-amt:hover,
        .pbt-gc-amt.active {
            background: #C1714F;
            color: #fff;
            border-color: #C1714F;
            box-shadow: 0 8px 20px rgba(193,113,79,.3);
        }

        .pbt-gc-custom-wrap {
            display: none;
            gap: 10px;
            margin-top: 14px;
        }

        .pbt-gc-custom-wrap input,
        .pbt-gc-custom-wrap button,
        .pbt-gc-form input,
        .pbt-gc-form textarea {
            width: 100%;
            padding: 13px 16px;
            border-radius: 3px;
            border: 1px solid rgba(44,37,32,.12);
            background: #F5EFE6;
            font-family: inherit;
            font-size: .95rem;
        }

        .pbt-gc-custom-wrap button {
            width: auto;
            background: #C1714F;
            color: #fff;
            cursor: pointer;
            border-color: #C1714F;
            font-weight: 700;
            letter-spacing: .08em;
            text-transform: uppercase;
        }

        .pbt-gc-who-wrap {
            display: block;
        }

        .pbt-gc-tabs {
            display: grid;
            grid-template-columns: 1fr 1fr;
            border: 1px solid rgba(44,37,32,.12);
            border-radius: 6px;
            overflow: hidden;
            margin-bottom: 26px;
        }

        .pbt-gc-tab {
            display: flex;
            gap: 12px;
            align-items: center;
            background: #F5EFE6;
            border: 0;
            border-right: 1px solid rgba(44,37,32,.12);
            text-align: left;
            padding: 16px 20px;
            cursor: pointer;
            font-family: inherit;
            transition: .25s ease;
        }

        .pbt-gc-tab:last-child {
            border-right: 0;
        }

        .pbt-gc-tab:hover,
        .pbt-gc-tab.active {
            background: #C1714F;
            color: #fff;
        }

        .pbt-gc-tab small {
            display: block;
            opacity: .7;
        }

        .pbt-gc-form {
            display: none;
            animation: pbtGcFade .28s ease;
        }

        .pbt-gc-form.visible {
            display: block;
        }

        .pbt-gc-fields {
            display: none;
            flex-direction: column;
            gap: 14px;
        }

        .pbt-gc-fields.visible {
            display: flex;
        }

        .pbt-gc-row {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 16px;
            margin-bottom: 16px;
        }

        .pbt-gc-form label {
            display: block;
            color: #6B5B52;
            font-size: .72rem;
            letter-spacing: .1em;
            text-transform: uppercase;
            font-weight: 600;
            margin: 10px 0 6px;
        }

        .pbt-gc-form textarea {
            min-height: 95px;
        }

        .pbt-gc-summary {
            margin: 24px 0 20px;
            border: 1px solid rgba(44,37,32,.12);
            background: #F5EFE6;
            padding: 20px 24px;
            border-radius: 4px;
        }

        .pbt-gc-summary div {
            display: flex;
            justify-content: space-between;
            padding: 8px 0;
        }

        .pbt-gc-summary div:last-child {
            border-top: 1px solid rgba(44,37,32,.12);
            font-size: 1.15rem;
            font-weight: 700;
        }

        .pbt-gc-summary strong {
            color: #C1714F;
        }

        .pbt-gc-pay-btn {
            width: 100%;
            padding: 18px 30px;
            background: #C1714F;
            color: #fff;
            border: 0;
            border-radius: 3px;
            cursor: pointer;
            font-family: inherit;
            font-weight: 700;
            letter-spacing: .1em;
            text-transform: uppercase;
        }

        .pbt-gc-pay-btn:disabled {
            opacity: .7;
            cursor: not-allowed;
        }

        .pbt-gc-notice {
            margin-top: 12px;
            color: #A85A3A;
            text-align: center;
        }

        .pbt-gc-inline-checkout {
            display: none;
            margin-top: 28px;
            padding: 28px;
            border: 1px solid rgba(44,37,32,.12);
            border-radius: 8px;
            background: #F5EFE6;
            animation: pbtGcFade .28s ease;
        }

        .pbt-gc-inline-checkout.visible {
            display: block;
        }

        .pbt-gc-inline-checkout .woocommerce {
            margin: 0;
        }

        #pbtGcInlineCheckout .woocommerce-checkout-review-order-table {
            display: none !important;
        }

        .pbt-gc-clean-summary {
            margin-bottom: 26px;
            padding: 26px 28px;
            border-radius: 8px;
            background: #FAF7F3;
            border: 1px solid rgba(44,37,32,.12);
        }

        .pbt-gc-clean-summary h3 {
            margin: 0 0 24px;
            font-family: "Italiana", serif;
            font-size: 2rem;
            color: #2C2520;
            text-align: center;
        }

        .pbt-gc-clean-row {
            display: flex;
            justify-content: space-between;
            gap: 20px;
            padding: 15px 0;
            border-bottom: 1px dashed rgba(44,37,32,.14);
            color: #2C2520;
        }

        .pbt-gc-clean-main {
            font-weight: 700;
            font-size: 1rem;
        }

        .pbt-gc-clean-meta {
            display: block;
            margin-top: 6px;
            color: #6B5B52;
            font-size: .88rem;
            line-height: 1.5;
        }

        .pbt-gc-clean-price {
            font-weight: 700;
            color: #2C2520;
            white-space: nowrap;
        }

        .pbt-gc-clean-total {
            padding-top: 18px;
            margin-top: 6px;
            border-top: 1px solid rgba(44,37,32,.16);
            font-size: 1.05rem;
            font-weight: 700;
        }

        .pbt-gc-clean-total .pbt-gc-clean-price {
            color: #C1714F;
            font-size: 1.25rem;
        }

        .pbt-gc-step-dots {
            display: none !important;
        }

        .pbt-gc-edit-btn {
            display: none;
            width: 100%;
            margin-bottom: 18px;
            padding: 14px 22px;
            border: 1px solid rgba(44,37,32,.12);
            border-radius: 3px;
            background: transparent;
            color: #C1714F;
            font-family: "Playfair Display", serif;
            font-weight: 700;
            letter-spacing: .08em;
            text-transform: uppercase;
            cursor: pointer;
        }

        .pbt-gc-right.pbt-gc-checkout-mode .pbt-gc-edit-btn {
            display: block;
        }

        .pbt-gc-right.pbt-gc-checkout-mode #pbtGcAmountStep,
        .pbt-gc-right.pbt-gc-checkout-mode #pbtGcWhoStep,
        .pbt-gc-right.pbt-gc-checkout-mode #pbtGiftCardForm {
            display: none !important;
        }

        @media (max-width: 900px) {
            .pbt-gc-wrap {
                padding: 70px 24px;
            }

            .pbt-gc-grid {
                grid-template-columns: 1fr;
                gap: 45px;
            }

            .pbt-gc-card {
                margin: 0 auto;
            }

            .pbt-gc-row,
            .pbt-gc-tabs {
                grid-template-columns: 1fr;
            }

            .pbt-gc-tab {
                border-right: 0;
                border-bottom: 1px solid rgba(44,37,32,.12);
            }

            .pbt-gc-clean-row {
                gap: 14px;
            }
        }

        @media (max-width: 600px) {
            .pbt-gc-wrap {
                padding: 50px 16px;
            }

            .pbt-gc-card {
                padding: 26px 28px;
            }

            .pbt-gc-trust {
                grid-template-columns: 1fr;
            }

            .pbt-gc-trust div {
                border-right: 0;
                border-bottom: 1px solid rgba(44,37,32,.12);
            }

            .pbt-gc-trust div:last-child {
                border-bottom: 0;
            }

            .pbt-gc-clean-row {
                flex-direction: column;
            }

            .pbt-gc-inline-checkout {
                padding: 18px;
            }
        }
    </style>

    <script>
    document.addEventListener('DOMContentLoaded', function () {
        const ajaxUrl = <?php echo json_encode(admin_url('admin-ajax.php')); ?>;
        const brandName = 'Potterybytolu Studios';

        const section = document.getElementById('pbt-gift-card-section');
        const amountStep = document.getElementById('pbtGcAmountStep');
        const whoStep = document.getElementById('pbtGcWhoStep');
        const amountInput = document.getElementById('pbtGcAmount');
        const sendTypeInput = document.getElementById('pbtGcSendType');
        const cardValue = document.getElementById('pbtGcCardValue');
        const summaryValue = document.getElementById('pbtGcSummaryValue');
        const summaryTotal = document.getElementById('pbtGcSummaryTotal');
        const form = document.getElementById('pbtGiftCardForm');
        const notice = document.getElementById('pbtGcNotice');

        if (!form || !section || !amountInput) return;

        let currentAmount = parseFloat(section.dataset.initialAmount || amountInput.value || 50);
        let currentTab = '';
        const shouldSkipAmountStep = section.dataset.skipAmountStep === 'yes';

        function money(amount) {
            const num = Number(amount || 0);
            return '$' + num.toFixed(2);
        }

        function moneyShort(amount) {
            const num = Number(amount || 0);

            if (Number.isInteger(num)) {
                return '$' + num.toFixed(0);
            }

            return '$' + num.toFixed(2);
        }

        function escapeHtml(value) {
            return String(value || '')
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;')
                .replace(/'/g, '&#039;');
        }

        function updateAmountDisplays(amount) {
            currentAmount = parseFloat(amount || 0);

            if (!currentAmount || currentAmount < 25) {
                currentAmount = 50;
            }

            amountInput.value = currentAmount;

            if (cardValue) {
                cardValue.textContent = moneyShort(currentAmount);
            }

            const selectedTitle = document.getElementById('pbtGcSelectedTitle');
            if (selectedTitle) {
                selectedTitle.textContent = moneyShort(currentAmount);
            }

            if (summaryValue) {
                summaryValue.textContent = money(currentAmount);
            }

            if (summaryTotal) {
                summaryTotal.textContent = money(currentAmount);
            }

            document.querySelectorAll('.pbt-gc-amt[data-amount]').forEach(function (btn) {
                const btnAmount = parseFloat(btn.dataset.amount);
                btn.classList.toggle('active', btnAmount === currentAmount);
            });

            const presetAmounts = [50, 75, 100, 150, 200];
            const customBtn = document.querySelector('.pbt-gc-custom-btn');
            const customInput = document.getElementById('pbtGcCustomInput');

            if (!presetAmounts.includes(currentAmount)) {
                document.querySelectorAll('.pbt-gc-amt[data-amount]').forEach(function (btn) {
                    btn.classList.remove('active');
                });

                if (customBtn) {
                    customBtn.classList.add('active');
                }

                if (customInput) {
                    customInput.value = currentAmount;
                }
            }
        }

        function showAmountStep() {
            if (amountStep) amountStep.classList.add('visible');
            if (whoStep) whoStep.classList.remove('visible');
            if (form) form.classList.remove('visible');

            const inlineCheckout = document.getElementById('pbtGcInlineCheckout');
            if (inlineCheckout) inlineCheckout.classList.remove('visible');

            const rightCol = document.querySelector('.pbt-gc-right');
            if (rightCol) rightCol.classList.remove('pbt-gc-checkout-mode');
        }

        function showWhoStep(scroll = true) {
            if (amountStep) amountStep.classList.remove('visible');
            if (whoStep) whoStep.classList.add('visible');

            const inlineCheckout = document.getElementById('pbtGcInlineCheckout');
            if (inlineCheckout) inlineCheckout.classList.remove('visible');

            const rightCol = document.querySelector('.pbt-gc-right');
            if (rightCol) rightCol.classList.remove('pbt-gc-checkout-mode');

            if (scroll && whoStep) {
                whoStep.scrollIntoView({
                    behavior: 'smooth',
                    block: 'center'
                });
            }
        }

        function showCheckoutStep() {
            const inlineCheckout = document.getElementById('pbtGcInlineCheckout');
            const rightCol = document.querySelector('.pbt-gc-right');

            if (rightCol) rightCol.classList.add('pbt-gc-checkout-mode');
            if (inlineCheckout) inlineCheckout.classList.add('visible');
        }

        function setAmount(amount) {
            updateAmountDisplays(amount);
            showWhoStep(true);
        }

        function buildCleanSummary() {
            const inlineCheckout = document.getElementById('pbtGcInlineCheckout');
            if (!inlineCheckout) return;

            const oldSummary = document.getElementById('pbtGcCleanSummary');
            if (oldSummary) oldSummary.remove();

            const amount = Number(amountInput.value || 0);
            const sendType = sendTypeInput.value;

            let recipientName = '';
            let recipientEmail = '';
            let senderName = '';

            if (sendType === 'other') {
                recipientName = document.getElementById('pbtRecipientName').value.trim();
                recipientEmail = document.getElementById('pbtRecipientEmail').value.trim();
                senderName = document.getElementById('pbtSenderName').value.trim();
            } else {
                recipientName = document.getElementById('pbtSelfName').value.trim();
                recipientEmail = document.getElementById('pbtSelfEmail').value.trim();
                senderName = document.getElementById('pbtSelfName').value.trim();
            }

            const sendLabel = sendType === 'self' ? 'Send to Myself' : 'Send to Someone Else';

            const summaryHtml = `
                <div class="pbt-gc-clean-summary" id="pbtGcCleanSummary">
                    <h3>Order Summary</h3>

                    <div class="pbt-gc-clean-row">
                        <div>
                            <span class="pbt-gc-clean-main">${moneyShort(amount)} Gift Card</span>
                            <span class="pbt-gc-clean-meta">For use at ${escapeHtml(brandName)}</span>
                            <span class="pbt-gc-clean-meta">${escapeHtml(sendLabel)}</span>
                            <span class="pbt-gc-clean-meta">From: ${escapeHtml(senderName) || '-'}</span>
                        </div>
                        <div class="pbt-gc-clean-price">${money(amount)}</div>
                    </div>

                    <div class="pbt-gc-clean-row">
                        <div>
                            <span class="pbt-gc-clean-main">Email Delivery</span>
                            <span class="pbt-gc-clean-meta">Delivered to: ${escapeHtml(recipientEmail) || '-'}</span>
                            <span class="pbt-gc-clean-meta">Recipient: ${escapeHtml(recipientName) || '-'}</span>
                            <span class="pbt-gc-clean-meta">Sent immediately after payment is completed</span>
                        </div>
                        <div class="pbt-gc-clean-price">$0.00</div>
                    </div>

                    <div class="pbt-gc-clean-row pbt-gc-clean-total">
                        <div>Total</div>
                        <div class="pbt-gc-clean-price">${money(amount)}</div>
                    </div>
                </div>
            `;

            inlineCheckout.insertAdjacentHTML('afterbegin', summaryHtml);
        }

        document.querySelectorAll('.pbt-gc-amt[data-amount]').forEach(function (btn) {
            btn.addEventListener('click', function () {
                document.querySelectorAll('.pbt-gc-amt').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');

                const customBtn = document.querySelector('.pbt-gc-custom-btn');
                if (customBtn) customBtn.classList.remove('active');

                const customWrap = document.getElementById('pbtGcCustomWrap');
                if (customWrap) customWrap.style.display = 'none';

                const customInput = document.getElementById('pbtGcCustomInput');
                if (customInput) customInput.value = '';

                setAmount(btn.dataset.amount);
            });
        });

        const customBtn = document.querySelector('.pbt-gc-custom-btn');
        if (customBtn) {
            customBtn.addEventListener('click', function () {
                document.querySelectorAll('.pbt-gc-amt').forEach(b => b.classList.remove('active'));
                this.classList.add('active');

                const customWrap = document.getElementById('pbtGcCustomWrap');
                if (customWrap) customWrap.style.display = 'flex';

                const customInput = document.getElementById('pbtGcCustomInput');
                if (customInput) customInput.focus();
            });
        }

        const customApply = document.getElementById('pbtGcCustomApply');
        if (customApply) {
            customApply.addEventListener('click', function () {
                const customInput = document.getElementById('pbtGcCustomInput');
                const val = parseFloat(customInput ? customInput.value : 0);

                if (!val || val < 25) {
                    alert('Minimum gift card amount is $25.');
                    return;
                }

                if (val > 1000) {
                    alert('Maximum gift card amount is $1000.');
                    return;
                }

                setAmount(val);
            });
        }

        document.querySelectorAll('.pbt-gc-tab').forEach(function (tab) {
            tab.addEventListener('click', function () {
                currentTab = tab.dataset.tab;
                sendTypeInput.value = currentTab;

                document.querySelectorAll('.pbt-gc-tab').forEach(b => b.classList.remove('active'));
                tab.classList.add('active');

                document.getElementById('pbtGcOtherFields').classList.remove('visible');
                document.getElementById('pbtGcSelfFields').classList.remove('visible');

                if (currentTab === 'other') {
                    document.getElementById('pbtGcOtherFields').classList.add('visible');
                } else {
                    document.getElementById('pbtGcSelfFields').classList.add('visible');
                }

                form.classList.add('visible');

                form.scrollIntoView({
                    behavior: 'smooth',
                    block: 'center'
                });
            });
        });

        form.addEventListener('submit', function (e) {
            e.preventDefault();

            if (notice) {
                notice.textContent = '';
            }

            if (!currentTab) {
                if (notice) notice.textContent = 'Please choose who this gift card is for.';
                return;
            }

            const data = new FormData();
            data.append('action', 'pbt_add_gift_card_to_cart');
            data.append('amount', amountInput.value);
            data.append('send_type', sendTypeInput.value);

            if (currentTab === 'other') {
                data.append('recipient_name', document.getElementById('pbtRecipientName').value.trim());
                data.append('recipient_email', document.getElementById('pbtRecipientEmail').value.trim());
                data.append('sender_name', document.getElementById('pbtSenderName').value.trim());
                data.append('sender_email', document.getElementById('pbtSenderEmail').value.trim());
                data.append('gift_message', document.getElementById('pbtGiftMessage').value.trim());
            } else {
                data.append('recipient_name', document.getElementById('pbtSelfName').value.trim());
                data.append('recipient_email', document.getElementById('pbtSelfEmail').value.trim());
                data.append('sender_name', document.getElementById('pbtSelfName').value.trim());
                data.append('sender_email', document.getElementById('pbtSelfEmail').value.trim());
                data.append('gift_message', '');
            }

            const btn = document.getElementById('pbtGcPayBtn');
            btn.disabled = true;
            btn.textContent = 'Preparing checkout...';

            fetch(ajaxUrl, {
                method: 'POST',
                credentials: 'same-origin',
                body: data
            })
            .then(res => res.json())
            .then(json => {
                if (!json.success) {
                    throw new Error(json.data && json.data.message ? json.data.message : 'Could not add gift card to cart.');
                }

                const inlineCheckout = document.getElementById('pbtGcInlineCheckout');

                if (inlineCheckout && json.data && json.data.checkout_html) {
                    inlineCheckout.innerHTML = json.data.checkout_html;
                }

                if (inlineCheckout) {
                    if (!document.getElementById('pbtGcEditBtn')) {
                        inlineCheckout.insertAdjacentHTML('beforebegin', `
                            <button type="button" id="pbtGcEditBtn" class="pbt-gc-edit-btn">
                                ← Edit Gift Card
                            </button>
                        `);
                    }

                    showCheckoutStep();
                    buildCleanSummary();

                    if (window.jQuery) {
                        jQuery(document.body).trigger('init_checkout');
                        jQuery(document.body).trigger('update_checkout');
                    }

                    inlineCheckout.scrollIntoView({
                        behavior: 'smooth',
                        block: 'start'
                    });
                }

                btn.disabled = false;
                btn.textContent = 'Update Gift Card →';
            })
            .catch(err => {
                if (notice) notice.textContent = err.message;
                btn.disabled = false;
                btn.textContent = 'Pay Now →';
            });
        });

        document.addEventListener('click', function (e) {
            if (e.target && e.target.id === 'pbtGcEditBtn') {
                const inlineCheckout = document.getElementById('pbtGcInlineCheckout');
                const rightCol = document.querySelector('.pbt-gc-right');

                if (inlineCheckout) {
                    inlineCheckout.classList.remove('visible');
                }

                if (rightCol) {
                    rightCol.classList.remove('pbt-gc-checkout-mode');
                }

                const oldSummary = document.getElementById('pbtGcCleanSummary');
                if (oldSummary) {
                    oldSummary.remove();
                }

                showWhoStep(false);
                form.classList.add('visible');

                form.scrollIntoView({
                    behavior: 'smooth',
                    block: 'center'
                });
            }
        });

        updateAmountDisplays(currentAmount);

        if (shouldSkipAmountStep) {
            showWhoStep(false);
        } else {
            showAmountStep();
        }
    });
    </script>
    <?php
});