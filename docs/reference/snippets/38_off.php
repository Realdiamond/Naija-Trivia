// PBT Gift Card Thank You Page
/**
 * PBT Gift Card Thank You Page
 *
 * Custom WooCommerce Order Received / Thank You page
 * for gift-card-only orders.
 *
 * Product ID: 4116
 */

if (!function_exists('pbt_gcty_product_id')) {
    function pbt_gcty_product_id() {
        return 4116;
    }
}

if (!function_exists('pbt_gcty_brand_name')) {
    function pbt_gcty_brand_name() {
        return 'Potterybytolu Studios';
    }
}

if (!function_exists('pbt_gcty_is_gift_card_order')) {
    function pbt_gcty_is_gift_card_order($order) {
        if (!$order || !is_a($order, 'WC_Order')) {
            return false;
        }

        foreach ($order->get_items() as $item) {
            if ((int) $item->get_product_id() === (int) pbt_gcty_product_id()) {
                return true;
            }
        }

        return false;
    }
}

if (!function_exists('pbt_gcty_money')) {
    function pbt_gcty_money($amount, $currency = '') {
        if (function_exists('wc_price')) {
            return wc_price($amount, [
                'currency' => $currency ?: get_woocommerce_currency(),
            ]);
        }

        return '$' . number_format((float) $amount, 2);
    }
}

if (!function_exists('pbt_gcty_get_gift_card_data')) {
    function pbt_gcty_get_gift_card_data($order) {
        $data = [
            'amount'          => '',
            'send_type'       => '',
            'recipient_name'  => '',
            'recipient_email' => '',
            'sender_name'     => '',
            'sender_email'    => '',
            'gift_message'    => '',
            'gift_code'       => '',
            'email_sent'      => 'Sending soon',
        ];

        if (!$order || !is_a($order, 'WC_Order')) {
            return $data;
        }

        foreach ($order->get_items() as $item) {
            if ((int) $item->get_product_id() !== (int) pbt_gcty_product_id()) {
                continue;
            }

            $amount = $item->get_meta('_pbt_gift_card_amount', true);

            if (!$amount) {
                $amount = $item->get_total();
            }

            $send_type_raw = $item->get_meta('_pbt_gift_card_send_type', true);
            $send_type_label = $send_type_raw === 'self' ? 'Send to Myself' : 'Send to Someone Else';

            $gift_code = $item->get_meta('_pbt_generated_gift_card_code', true);
            $sent      = $item->get_meta('_pbt_gift_card_email_sent', true);

            $data = [
                'amount'          => $amount,
                'send_type'       => $send_type_label,
                'recipient_name'  => $item->get_meta('Recipient Name', true),
                'recipient_email' => $item->get_meta('Recipient Email', true),
                'sender_name'     => $item->get_meta('Sender Name', true),
                'sender_email'    => $item->get_meta('Sender Email', true),
                'gift_message'    => $item->get_meta('Gift Message', true),
                'gift_code'       => $gift_code,
                'email_sent'      => $sent === 'yes' ? 'Sent' : 'Sending soon',
            ];

            break;
        }

        return $data;
    }
}

/**
 * Hide WooCommerce default thank-you content only for gift card orders.
 */
add_action('woocommerce_before_thankyou', function ($order_id) {
    if (!$order_id || !function_exists('wc_get_order')) {
        return;
    }

    $order = wc_get_order($order_id);

    if (!pbt_gcty_is_gift_card_order($order)) {
        return;
    }

    $brand = pbt_gcty_brand_name();
    $gift  = pbt_gcty_get_gift_card_data($order);

    $order_number   = $order->get_order_number();
    $order_total    = $order->get_formatted_order_total();
    $payment_method = $order->get_payment_method_title();
    $order_date     = $order->get_date_created() ? $order->get_date_created()->date_i18n('F j, Y') : '';
    $status         = wc_get_order_status_name($order->get_status());

    $amount_display  = $gift['amount'] !== '' ? pbt_gcty_money($gift['amount'], $order->get_currency()) : $order_total;
    $recipient_name  = $gift['recipient_name'] ?: '-';
    $recipient_email = $gift['recipient_email'] ?: '-';
    $sender_name     = $gift['sender_name'] ?: '-';
    $sender_email    = $gift['sender_email'] ?: '-';

    $email_note = 'Your gift card is being prepared and will be sent shortly.';

    if ($gift['email_sent'] === 'Sent') {
        $email_note = 'Your gift card email has been sent.';
    }

    ?>
    <style>
        /**
         * Hide default WooCommerce thank-you sections for gift-card orders only.
         */
        .woocommerce-order > .woocommerce-notice,
        .woocommerce-order > .woocommerce-order-overview,
        .woocommerce-order > .woocommerce-order-details,
        .woocommerce-order > .woocommerce-customer-details,
        .woocommerce-order > p:not(.pbt-gcty-keep) {
            display: none !important;
        }

        .pbt-gcty-wrap {
            max-width: 1080px;
            margin: 70px auto 90px;
            padding: 0 22px;
            color: #2C2520;
        }

        .pbt-gcty-card {
            background: #FAF7F3;
            border: 1px solid rgba(44, 37, 32, 0.12);
            border-radius: 14px;
            overflow: hidden;
            box-shadow: 0 24px 70px rgba(44, 37, 32, 0.08);
        }

        .pbt-gcty-hero {
            background: linear-gradient(135deg, #2C2520 0%, #4a3028 50%, #C1714F 100%);
            padding: 48px 42px;
            text-align: center;
            color: #fff;
        }

        .pbt-gcty-kicker {
            margin: 0 0 12px;
            color: rgba(255,255,255,.7);
            font-size: 12px;
            letter-spacing: .18em;
            text-transform: uppercase;
            font-weight: 700;
        }

        .pbt-gcty-hero h1 {
            margin: 0;
            font-family: "Italiana", "Playfair Display", serif;
            font-size: clamp(2.4rem, 5vw, 4.8rem);
            line-height: 1.05;
            color: #fff;
        }

        .pbt-gcty-hero p {
            max-width: 680px;
            margin: 18px auto 0;
            color: rgba(255,255,255,.86);
            font-size: 17px;
            line-height: 1.7;
        }

        .pbt-gcty-body {
            padding: 38px 42px 44px;
        }

        .pbt-gcty-status {
            display: grid;
            grid-template-columns: repeat(4, 1fr);
            gap: 14px;
            margin-bottom: 32px;
        }

        .pbt-gcty-status-item {
            background: #fff;
            border: 1px solid rgba(44, 37, 32, 0.10);
            border-radius: 10px;
            padding: 16px;
        }

        .pbt-gcty-status-item span {
            display: block;
            margin-bottom: 7px;
            color: #6B5B52;
            font-size: 11px;
            letter-spacing: .12em;
            text-transform: uppercase;
            font-weight: 700;
        }

        .pbt-gcty-status-item strong {
            color: #2C2520;
            font-size: 15px;
            font-weight: 700;
        }

        .pbt-gcty-grid {
            display: grid;
            grid-template-columns: 1.1fr .9fr;
            gap: 22px;
        }

        .pbt-gcty-box {
            background: #fff;
            border: 1px solid rgba(44, 37, 32, 0.10);
            border-radius: 10px;
            padding: 24px;
        }

        .pbt-gcty-box h2 {
            margin: 0 0 18px;
            font-family: "Italiana", "Playfair Display", serif;
            font-size: 2rem;
            color: #2C2520;
        }

        .pbt-gcty-row {
            display: flex;
            justify-content: space-between;
            gap: 18px;
            padding: 13px 0;
            border-bottom: 1px dashed rgba(44, 37, 32, 0.14);
        }

        .pbt-gcty-row:last-child {
            border-bottom: 0;
        }

        .pbt-gcty-row span {
            color: #6B5B52;
        }

        .pbt-gcty-row strong {
            color: #2C2520;
            text-align: right;
        }

        .pbt-gcty-code {
            margin: 18px 0;
            padding: 22px;
            border-radius: 10px;
            background: #FAF7F3;
            border: 1px solid rgba(193, 113, 79, 0.22);
            text-align: center;
        }

        .pbt-gcty-code span {
            display: block;
            margin-bottom: 8px;
            color: #6B5B52;
            font-size: 11px;
            letter-spacing: .14em;
            text-transform: uppercase;
            font-weight: 700;
        }

        .pbt-gcty-code strong {
            color: #C1714F;
            font-size: clamp(1.5rem, 3vw, 2rem);
            letter-spacing: .08em;
        }

        .pbt-gcty-pending-code {
            display: block;
            color: #C1714F !important;
            font-size: clamp(1.15rem, 2.4vw, 1.7rem) !important;
            letter-spacing: .02em !important;
            line-height: 1.35 !important;
            text-transform: none !important;
            font-weight: 600 !important;
        }

        .pbt-gcty-note {
            margin: 18px 0 0;
            color: #6B5B52;
            line-height: 1.7;
        }

        .pbt-gcty-actions {
            display: flex;
            gap: 12px;
            flex-wrap: wrap;
            margin-top: 30px;
        }

        .pbt-gcty-btn {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            min-height: 56px;
            padding: 16px 24px;
            border-radius: 4px;
            background: #C1714F;
            color: #fff !important;
            text-decoration: none !important;
            font-weight: 700;
            letter-spacing: .06em;
            text-transform: uppercase;
            font-size: 13px;
            line-height: 1.2 !important;
            text-align: center;
            box-sizing: border-box;
        }

        .pbt-gcty-btn:hover,
        .pbt-gcty-btn:focus {
            color: #fff !important;
            text-decoration: none !important;
        }

        .pbt-gcty-btn.secondary {
            background: transparent;
            border: 1px solid rgba(44, 37, 32, 0.18);
            color: #2C2520 !important;
        }

        .pbt-gcty-btn.secondary:hover,
        .pbt-gcty-btn.secondary:focus {
            color: #2C2520 !important;
            text-decoration: none !important;
        }

        @media (max-width: 900px) {
            .pbt-gcty-status,
            .pbt-gcty-grid {
                grid-template-columns: 1fr;
            }

            .pbt-gcty-hero,
            .pbt-gcty-body {
                padding-left: 24px;
                padding-right: 24px;
            }
        }

        @media (max-width: 600px) {
            .pbt-gcty-wrap {
                margin: 40px auto 60px;
                padding: 0 16px;
            }

            .pbt-gcty-row {
                flex-direction: column;
                gap: 6px;
            }

            .pbt-gcty-row strong {
                text-align: left;
            }

            .pbt-gcty-actions {
                flex-direction: column;
            }

            .pbt-gcty-btn {
                width: 100%;
            }
        }
    </style>

    <div class="pbt-gcty-wrap">
        <div class="pbt-gcty-card">
            <div class="pbt-gcty-hero">
                <p class="pbt-gcty-kicker">Gift Card Order Received</p>
                <h1>Thank you!</h1>
                <p>
                    Your <?php echo esc_html($brand); ?> gift card order has been received.
                    <?php echo esc_html($email_note); ?>
                </p>
            </div>

            <div class="pbt-gcty-body">
                <div class="pbt-gcty-status">
                    <div class="pbt-gcty-status-item">
                        <span>Order Number</span>
                        <strong>#<?php echo esc_html($order_number); ?></strong>
                    </div>

                    <div class="pbt-gcty-status-item">
                        <span>Date</span>
                        <strong><?php echo esc_html($order_date); ?></strong>
                    </div>

                    <div class="pbt-gcty-status-item">
                        <span>Total</span>
                        <strong><?php echo wp_kses_post($order_total); ?></strong>
                    </div>

                    <div class="pbt-gcty-status-item">
                        <span>Status</span>
                        <strong><?php echo esc_html($status); ?></strong>
                    </div>
                </div>

                <div class="pbt-gcty-grid">
                    <div class="pbt-gcty-box">
                        <h2>Gift Card Details</h2>

                        <?php if (!empty($gift['gift_code'])) : ?>
                            <div class="pbt-gcty-code">
                                <span>Gift Card Code</span>
                                <strong><?php echo esc_html($gift['gift_code']); ?></strong>
                            </div>
                        <?php else : ?>
                            <div class="pbt-gcty-code">
                                <span>Gift Card Code</span>
                                <strong class="pbt-gcty-pending-code">Your gift card will be sent shortly</strong>
                            </div>
                        <?php endif; ?>

                        <div class="pbt-gcty-row">
                            <span>Gift Card Amount</span>
                            <strong><?php echo wp_kses_post($amount_display); ?></strong>
                        </div>

                        <div class="pbt-gcty-row">
                            <span>Send Type</span>
                            <strong><?php echo esc_html($gift['send_type'] ?: '-'); ?></strong>
                        </div>

                        <div class="pbt-gcty-row">
                            <span>Email Status</span>
                            <strong><?php echo esc_html($gift['email_sent']); ?></strong>
                        </div>


                        <p class="pbt-gcty-note">
                            The gift card can be used for classes, workshops, events, packages, and open studio bookings at <?php echo esc_html($brand); ?>. Gift cards never expire.
                        </p>
                    </div>

                    <div class="pbt-gcty-box">
                        <h2>Recipient</h2>

                        <div class="pbt-gcty-row">
                            <span>Name</span>
                            <strong><?php echo esc_html($recipient_name); ?></strong>
                        </div>

                        <div class="pbt-gcty-row">
                            <span>Email</span>
                            <strong><?php echo esc_html($recipient_email); ?></strong>
                        </div>

                        <div class="pbt-gcty-row">
                            <span>From</span>
                            <strong><?php echo esc_html($sender_name); ?></strong>
                        </div>

                        <div class="pbt-gcty-row">
                            <span>Sender Email</span>
                            <strong><?php echo esc_html($sender_email); ?></strong>
                        </div>

                        <?php if (!empty($gift['gift_message'])) : ?>
                            <div class="pbt-gcty-row">
                                <span>Message</span>
                                <strong><?php echo nl2br(esc_html($gift['gift_message'])); ?></strong>
                            </div>
                        <?php endif; ?>

                        <p class="pbt-gcty-note">
                            Payment method: <?php echo esc_html($payment_method ?: ''); ?>
                        </p>
                    </div>
                </div>

                <div class="pbt-gcty-actions">
                    <a class="pbt-gcty-btn" href="<?php echo esc_url(home_url('/classes/')); ?>">Book a Class</a>
                    <a class="pbt-gcty-btn secondary" href="<?php echo esc_url(home_url('/gift-cards/')); ?>">Buy Another Gift Card</a>
                    <a class="pbt-gcty-btn secondary" href="<?php echo esc_url(home_url('/contact/')); ?>">Contact Us</a>
                </div>
            </div>
        </div>
    </div>
    <?php
}, 1);