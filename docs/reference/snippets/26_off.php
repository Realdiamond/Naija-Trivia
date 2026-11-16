//  PBT Gift Card Responsive CSS
add_action('wp_head', function () {
    ?>
    <style>
        /* PBT Gift Card Responsive CSS */

        @media (max-width: 900px) {
            .pbt-gc-wrap {
                padding: 60px 22px !important;
            }

            .pbt-gc-grid {
                grid-template-columns: 1fr !important;
                gap: 36px !important;
                max-width: 100% !important;
            }

            .pbt-gc-left {
                display: flex;
                flex-direction: column;
                align-items: center;
            }

            .pbt-gc-card {
                max-width: 86% !important;
                padding: 24px 26px !important;
            }

            .pbt-gc-trust {
                width: 86% !important;
                max-width: 86% !important;
                margin-top: 24px !important;
            }

            .pbt-gc-right {
                width: 100% !important;
            }

            .pbt-gc-title {
                font-size: 3rem !important;
            }

            .pbt-gc-sub {
                font-size: 1.05rem !important;
            }
        }

        @media (max-width: 600px) {
            .pbt-gc-wrap {
                padding: 28px 12px !important;
            }

            .pbt-gc-grid {
                gap: 28px !important;
            }

            .pbt-gc-card {
                max-width: 88% !important;
                padding: 22px 24px !important;
                border-radius: 12px !important;
            }

            .pbt-gc-card-value {
                font-size: 2.4rem !important;
            }

            .pbt-gc-brand {
                font-size: .9rem !important;
            }

            .pbt-gc-trust {
                width: 88% !important;
                max-width: 88% !important;
                grid-template-columns: repeat(3, 1fr) !important;
            }

            .pbt-gc-trust div {
                padding: 18px 6px !important;
            }

            .pbt-gc-trust span {
                font-size: .9rem !important;
                line-height: 1.35 !important;
            }

            .pbt-gc-simple-heading {
                margin-bottom: 26px !important;
            }

            .pbt-gc-simple-heading h2 {
                font-size: 2.7rem !important;
                line-height: 1.1 !important;
            }

            .pbt-gc-simple-heading p {
                font-size: 1.15rem !important;
                line-height: 1.45 !important;
            }

            /* Keep Send tabs side-by-side on mobile */
            .pbt-gc-tabs {
                grid-template-columns: 1fr 1fr !important;
                display: grid !important;
                width: 100% !important;
            }

            .pbt-gc-tab {
                border-bottom: 0 !important;
                border-right: 1px solid rgba(44,37,32,.12) !important;
                padding: 14px 10px !important;
                gap: 8px !important;
                justify-content: center !important;
                text-align: left !important;
                min-height: 74px !important;
            }

            .pbt-gc-tab:last-child {
                border-right: 0 !important;
            }

            .pbt-gc-tab span {
                display: block !important;
            }

            .pbt-gc-tab strong {
                display: block !important;
                font-size: .78rem !important;
                line-height: 1.15 !important;
                letter-spacing: 0 !important;
                word-spacing: 0 !important;
                white-space: normal !important;
            }

            .pbt-gc-tab small {
                display: none !important;
            }

            .pbt-gc-row {
                grid-template-columns: 1fr !important;
                gap: 8px !important;
                margin-bottom: 10px !important;
            }

            .pbt-gc-form input,
            .pbt-gc-form textarea,
            .pbt-gc-custom-wrap input {
                padding: 13px 14px !important;
                font-size: 1rem !important;
            }

            .pbt-gc-summary {
                padding: 16px 18px !important;
                margin: 18px 0 !important;
            }

            .pbt-gc-pay-btn {
                padding: 16px 22px !important;
            }

            .pbt-gc-edit-btn {
                margin: 18px 0 !important;
                padding: 15px 20px !important;
            }

            /* Reduce checkout container padding */
            .pbt-gc-inline-checkout {
                padding: 16px !important;
                margin-top: 20px !important;
            }

            /* Make order summary use the cream checkout box directly */
            .pbt-gc-clean-summary {
                background: transparent !important;
                border: 0 !important;
                padding: 0 !important;
                margin: 0 0 20px !important;
            }

            .pbt-gc-clean-summary h3 {
                font-size: 2.6rem !important;
                line-height: 1.05 !important;
                margin-bottom: 24px !important;
            }

            .pbt-gc-clean-row {
                padding: 14px 0 !important;
                gap: 14px !important;
            }

            .pbt-gc-clean-main {
                font-size: 1.05rem !important;
                line-height: 1.35 !important;
            }

            .pbt-gc-clean-meta {
                font-size: .95rem !important;
                line-height: 1.35 !important;
            }

            .pbt-gc-clean-price {
                font-size: 1.05rem !important;
                min-width: 88px !important;
                text-align: right !important;
            }

            .pbt-gc-clean-total {
                font-size: 1.05rem !important;
            }

            .pbt-gc-clean-total .pbt-gc-clean-price {
                font-size: 1.25rem !important;
            }

            #pbtGcInlineCheckout .woocommerce-checkout-payment ul.payment_methods {
                padding-bottom: 14px !important;
                margin-bottom: 14px !important;
            }

            #pbtGcInlineCheckout #place_order {
                padding: 15px 20px !important;
            }
        }

        @media (max-width: 420px) {
            .pbt-gc-wrap {
                padding: 24px 10px !important;
            }

            .pbt-gc-card {
                max-width: 92% !important;
            }

            .pbt-gc-trust {
                width: 92% !important;
                max-width: 92% !important;
            }

            .pbt-gc-trust div {
                padding: 14px 4px !important;
            }

            .pbt-gc-trust span {
                font-size: .82rem !important;
            }

            .pbt-gc-simple-heading h2 {
                font-size: 2.35rem !important;
            }

            .pbt-gc-simple-heading p {
                font-size: 1rem !important;
            }

            .pbt-gc-tab {
                padding: 12px 8px !important;
                gap: 6px !important;
            }

            .pbt-gc-tab strong {
                font-size: .72rem !important;
            }

            .pbt-gc-inline-checkout {
                padding: 14px !important;
            }

            .pbt-gc-clean-summary h3 {
                font-size: 2.25rem !important;
            }

            .pbt-gc-clean-row {
                gap: 10px !important;
            }

            .pbt-gc-clean-main {
                font-size: 1rem !important;
            }

            .pbt-gc-clean-meta {
                font-size: .88rem !important;
            }

            .pbt-gc-clean-price {
                min-width: 78px !important;
                font-size: 1rem !important;
            }
        }
    </style>
    <?php
});