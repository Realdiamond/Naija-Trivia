// PBT Amelia Gift Card Field Frontend
/**
 * PBT Amelia Gift Card Field Frontend
 *
 * Keeps Amelia's real coupon field,
 * moves it below Summary and above payment methods,
 * then hides it behind a checkbox:
 *
 * [ ] I have a gift card
 *
 * Fixed:
 * - Does not re-move field while typing
 * - Prevents coupon input from losing focus
 * - Renames coupon error alert to gift card wording
 */

add_action('wp_footer', function () {
    if (is_admin()) {
        return;
    }
    ?>
    <style>
        .pbt-amelia-giftcard-field-wrap {
            margin: 18px 0;
            padding: 0;
        }

        .pbt-gc-toggle-row {
            width: 100%;
            min-height: 56px;
            display: flex;
            align-items: center;
            gap: 12px;
            padding: 16px 18px;
            border: 1px solid #d9d9d9;
            border-radius: 10px;
            background: #fff;
            cursor: pointer;
            box-sizing: border-box;
            color: #1a2c37;
            font-size: 16px;
            font-weight: 600;
        }

        .pbt-gc-toggle-row input {
            width: 20px;
            height: 20px;
            margin: 0;
            accent-color: #c1714f;
        }

        .pbt-gc-toggle-row span {
            line-height: 1.2;
        }

        .pbt-gc-real-field {
            display: none;
            margin-top: 14px;
            padding: 16px;
            border: 1px solid rgba(193, 113, 79, 0.24);
            border-radius: 10px;
            background: #fffaf7;
        }

        .pbt-amelia-giftcard-field-wrap.pbt-gc-open .pbt-gc-real-field {
            display: block;
        }

        .pbt-gc-real-field .am-fs__coupon {
            display: flex !important;
            align-items: flex-end !important;
            gap: 10px !important;
            width: 100% !important;
            margin: 0 !important;
        }

        .pbt-gc-real-field .am-fs__coupon .el-form-item {
            flex: 1 1 auto !important;
            margin-bottom: 0 !important;
        }

        .pbt-gc-real-field .am-fs__coupon button {
            flex: 0 0 auto !important;
            margin-bottom: 0 !important;
        }

        .pbt-gc-real-field .el-form-item__label {
            font-weight: 700 !important;
            color: #1a2c37 !important;
        }

        .pbt-gc-real-field .el-input__wrapper {
            min-height: 46px !important;
        }

        @media (max-width: 600px) {
            .pbt-gc-toggle-row {
                padding: 14px 16px;
                font-size: 15px;
            }

            .pbt-gc-real-field {
                padding: 14px;
            }

            .pbt-gc-real-field .am-fs__coupon {
                flex-direction: column !important;
                align-items: stretch !important;
            }

            .pbt-gc-real-field .am-fs__coupon button {
                width: 100% !important;
            }
        }
    </style>

    <script>
        (function () {
            var pbtTimer = null;
            var pbtIsTyping = false;

            function pbtFindPaymentRoot() {
                return document.querySelector('.am-fs__payments');
            }

            function pbtFindCouponForm(root) {
                if (!root) return null;

                var coupon = root.querySelector('.am-fs__coupon');

                if (!coupon) return null;

                var form = coupon.closest('form');

                return form || coupon;
            }

            function pbtFindPaymentTarget(root) {
                if (!root) return null;

                return (
                    root.querySelector('.am-fs__payments-pm') ||
                    root.querySelector('.am-fs__payment-square') ||
                    root.querySelector('.am-fs__payments-main')
                );
            }

            function pbtRenameCouponText(container) {
                if (!container) return;

                var labels = container.querySelectorAll('label span, .el-form-item__label span');

                labels.forEach(function (label) {
                    var text = (label.textContent || '').trim().toLowerCase();

                    if (text === 'coupon:' || text === 'coupon') {
                        label.textContent = 'Gift Card:';
                    }
                });

                var buttons = container.querySelectorAll('button .am-button__inner, button span');

                buttons.forEach(function (btnText) {
                    var text = (btnText.textContent || '').trim().toLowerCase();

                    if (text === 'add') {
                        btnText.textContent = 'Apply';
                    }
                });
            }

            function pbtRenameCouponAlerts() {
                var alerts = document.querySelectorAll('.el-alert__title');

                alerts.forEach(function (alert) {
                    var text = (alert.textContent || '').trim().toLowerCase();

                    if (text === 'the coupon you entered is not valid') {
                        alert.textContent = 'Invalid gift card code. Please check the code and try again.';
                    }

                    if (text === 'coupon limit reached') {
                        alert.textContent = 'Gift card limit reached.';
                    }
                });
            }

            function pbtEnsureToggle(wrap) {
                var toggle = wrap.querySelector('.pbt-gc-toggle-row');

                if (toggle) return toggle;

                toggle = document.createElement('label');
                toggle.className = 'pbt-gc-toggle-row';

                var checkbox = document.createElement('input');
                checkbox.type = 'checkbox';
                checkbox.className = 'pbt-gc-toggle-input';

                var text = document.createElement('span');
                text.textContent = 'I have a gift card';

                toggle.appendChild(checkbox);
                toggle.appendChild(text);

                wrap.insertBefore(toggle, wrap.firstChild);

                checkbox.addEventListener('change', function () {
                    if (checkbox.checked) {
                        wrap.classList.add('pbt-gc-open');
                    } else {
                        wrap.classList.remove('pbt-gc-open');
                    }
                });

                return toggle;
            }

            function pbtEnsureFieldBox(wrap) {
                var fieldBox = wrap.querySelector('.pbt-gc-real-field');

                if (fieldBox) return fieldBox;

                fieldBox = document.createElement('div');
                fieldBox.className = 'pbt-gc-real-field';
                wrap.appendChild(fieldBox);

                return fieldBox;
            }

            function pbtIsInsideGiftCardInput() {
                var active = document.activeElement;

                if (!active) return false;

                return !!active.closest('.pbt-gc-real-field');
            }

            function pbtMoveGiftCardField() {
                pbtRenameCouponAlerts();

                if (pbtIsTyping || pbtIsInsideGiftCardInput()) {
                    return;
                }

                var root = pbtFindPaymentRoot();

                if (!root) return;

                var couponForm = pbtFindCouponForm(root);
                var paymentTarget = pbtFindPaymentTarget(root);

                if (!couponForm || !paymentTarget) return;

                var existingWrap = root.querySelector('.pbt-amelia-giftcard-field-wrap');
                var wrap = existingWrap || document.createElement('div');

                wrap.className = 'pbt-amelia-giftcard-field-wrap';

                var checkboxWasChecked = false;
                var oldCheckbox = wrap.querySelector('.pbt-gc-toggle-input');

                if (oldCheckbox && oldCheckbox.checked) {
                    checkboxWasChecked = true;
                }

                if (!existingWrap) {
                    paymentTarget.parentNode.insertBefore(wrap, paymentTarget);
                }

                pbtEnsureToggle(wrap);

                var fieldBox = pbtEnsureFieldBox(wrap);

                /**
                 * Important:
                 * Only append/move the coupon form if it is not already inside our field box.
                 * This prevents input focus from being lost while typing.
                 */
                if (!fieldBox.contains(couponForm)) {
                    fieldBox.appendChild(couponForm);
                }

                pbtRenameCouponText(wrap);
                pbtRenameCouponAlerts();

                var checkbox = wrap.querySelector('.pbt-gc-toggle-input');

                if (checkboxWasChecked || wrap.classList.contains('pbt-gc-open')) {
                    checkbox.checked = true;
                    wrap.classList.add('pbt-gc-open');
                }
            }

            function pbtScheduleMove() {
                clearTimeout(pbtTimer);
                pbtTimer = setTimeout(pbtMoveGiftCardField, 160);
            }

            document.addEventListener('DOMContentLoaded', function () {
                pbtRenameCouponAlerts();
                pbtScheduleMove();
            });

            /**
             * Run only on clicks/navigation, not while typing.
             */
            document.addEventListener('click', function (e) {
                pbtRenameCouponAlerts();

                if (e.target && e.target.closest('.pbt-gc-real-field')) {
                    return;
                }

                pbtScheduleMove();
            });

            document.addEventListener('focusin', function (e) {
                if (e.target && e.target.closest('.pbt-gc-real-field')) {
                    pbtIsTyping = true;
                }
            });

            document.addEventListener('focusout', function (e) {
                if (e.target && e.target.closest('.pbt-gc-real-field')) {
                    setTimeout(function () {
                        pbtIsTyping = false;
                        pbtRenameCouponAlerts();
                    }, 300);
                }
            });

            var observer = new MutationObserver(function () {
                pbtRenameCouponAlerts();

                if (pbtIsTyping || pbtIsInsideGiftCardInput()) {
                    return;
                }

                pbtScheduleMove();
            });

            observer.observe(document.body, {
                childList: true,
                subtree: true
            });

            /**
             * Light backup check.
             * Do not run while typing.
             */
            setInterval(function () {
                pbtRenameCouponAlerts();

                if (!pbtIsTyping && !pbtIsInsideGiftCardInput()) {
                    pbtMoveGiftCardField();
                }
            }, 2000);
        })();
    </script>
    <?php
});