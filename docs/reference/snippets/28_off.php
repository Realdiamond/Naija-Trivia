// PBT Gift Card Email Sender
/**
 * PBT Gift Card Email Sender
 *
 * Sends custom gift card email ONLY after order becomes Completed
 * and after gift card code has been generated.
 *
 * Gift cards never expire.
 *
 * New behavior:
 * - Order Completed
 * - Gift card code generated first
 * - Gift card email is delayed by 20 seconds
 */

function pbt_gc_contact_page_url() {
    return home_url('/contact/');
}

function pbt_gc_brand_name() {
    return 'Potterybytolu Studios';
}

function pbt_gc_email_delay_seconds() {
    return 20;
}

function pbt_gc_format_money($amount, $currency = 'CAD') {
    if (function_exists('wc_price')) {
        return wc_price($amount, ['currency' => $currency]);
    }

    return $currency . ' ' . number_format((float) $amount, 2);
}

function pbt_gc_email_headers() {
    return [
        'Content-Type: text/html; charset=UTF-8',
    ];
}

function pbt_gc_build_recipient_email_html($data) {
    $brand       = esc_html(pbt_gc_brand_name());
    $amount      = pbt_gc_format_money($data['amount'], $data['currency']);
    $code        = esc_html($data['code']);
    $recipient   = esc_html($data['recipient_name']);
    $sender      = esc_html($data['sender_name']);
    $message     = nl2br(esc_html($data['gift_message']));
    $contact_url = esc_url(pbt_gc_contact_page_url());

    ob_start();
    ?>
    <div style="margin:0;padding:0;background:#faf7f3;font-family:Arial,sans-serif;color:#2c2520;">
        <div style="max-width:640px;margin:0 auto;padding:32px 20px;">
            <div style="background:#ffffff;border:1px solid #eadfd5;border-radius:12px;overflow:hidden;">

                <div style="background:#2c2520;padding:28px 30px;text-align:center;">
                    <h1 style="margin:0;color:#ffffff;font-size:28px;font-weight:500;">
                        <?php echo $brand; ?> Gift Card
                    </h1>
                </div>

                <div style="padding:34px 30px;">

                    <p style="font-size:16px;line-height:1.7;margin:0 0 18px;">
                        Hi <?php echo $recipient ?: 'there'; ?>,
                    </p>

                    <p style="font-size:16px;line-height:1.7;margin:0 0 22px;">
                        <?php echo $sender ?: 'Someone'; ?> sent you a <?php echo $amount; ?> gift card for <?php echo $brand; ?>.
                    </p>

                    <?php if (!empty($message)) : ?>
                        <div style="background:#faf7f3;border-left:4px solid #c1714f;padding:18px 20px;margin:24px 0;">
                            <p style="margin:0;font-size:15px;line-height:1.7;color:#6b5b52;">
                                <?php echo $message; ?>
                            </p>
                        </div>
                    <?php endif; ?>

                    <div style="background:#faf7f3;border:1px solid #eadfd5;border-radius:10px;padding:24px;margin:28px 0;text-align:center;">

                        <p style="margin:0 0 10px;font-size:13px;letter-spacing:.12em;text-transform:uppercase;color:#6b5b52;">
                            Gift Card Code
                        </p>

                        <div style="font-size:28px;font-weight:700;letter-spacing:.08em;color:#c1714f;">
                            <?php echo $code; ?>
                        </div>

                    </div>

                    <table width="100%" cellpadding="0" cellspacing="0" style="margin:26px 0;border-collapse:collapse;">
                        <tr>
                            <td style="padding:12px 0;border-bottom:1px solid #eadfd5;color:#6b5b52;">
                                Amount
                            </td>

                            <td style="padding:12px 0;border-bottom:1px solid #eadfd5;text-align:right;font-weight:700;">
                                <?php echo $amount; ?>
                            </td>
                        </tr>
                    </table>

                    <p style="font-size:15px;line-height:1.7;margin:0 0 20px;color:#6b5b52;">
                        Use this code when booking a class, workshop, event, package, or open studio session on the website. Gift cards never expire.
                    </p>

                    <p style="font-size:15px;line-height:1.7;margin:0;color:#6b5b52;">
                        If you need help with your gift card, please contact us here:
                        <a href="<?php echo $contact_url; ?>" style="color:#c1714f;font-weight:700;">
                            Contact <?php echo $brand; ?>
                        </a>.
                    </p>

                </div>
            </div>
        </div>
    </div>
    <?php

    return ob_get_clean();
}

function pbt_gc_build_sender_copy_email_html($data) {
    $brand       = esc_html(pbt_gc_brand_name());
    $amount      = pbt_gc_format_money($data['amount'], $data['currency']);
    $code        = esc_html($data['code']);
    $recipient   = esc_html($data['recipient_name']);
    $sender      = esc_html($data['sender_name']);
    $contact_url = esc_url(pbt_gc_contact_page_url());

    ob_start();
    ?>
    <div style="margin:0;padding:0;background:#faf7f3;font-family:Arial,sans-serif;color:#2c2520;">
        <div style="max-width:640px;margin:0 auto;padding:32px 20px;">
            <div style="background:#ffffff;border:1px solid #eadfd5;border-radius:12px;overflow:hidden;">

                <div style="background:#2c2520;padding:28px 30px;text-align:center;">
                    <h1 style="margin:0;color:#ffffff;font-size:28px;font-weight:500;">
                        Gift Card Copy
                    </h1>
                </div>

                <div style="padding:34px 30px;">

                    <p style="font-size:16px;line-height:1.7;margin:0 0 18px;">
                        Hi <?php echo $sender ?: 'there'; ?>,
                    </p>

                    <p style="font-size:16px;line-height:1.7;margin:0 0 22px;">
                        Your <?php echo $amount; ?> gift card for <?php echo $recipient ?: 'the recipient'; ?> has been created for <?php echo $brand; ?>.
                    </p>

                    <div style="background:#faf7f3;border:1px solid #eadfd5;border-radius:10px;padding:24px;margin:28px 0;text-align:center;">

                        <p style="margin:0 0 10px;font-size:13px;letter-spacing:.12em;text-transform:uppercase;color:#6b5b52;">
                            Gift Card Code
                        </p>

                        <div style="font-size:28px;font-weight:700;letter-spacing:.08em;color:#c1714f;">
                            <?php echo $code; ?>
                        </div>

                    </div>

                    <table width="100%" cellpadding="0" cellspacing="0" style="margin:26px 0;border-collapse:collapse;">
                        <tr>
                            <td style="padding:12px 0;border-bottom:1px solid #eadfd5;color:#6b5b52;">
                                Amount
                            </td>

                            <td style="padding:12px 0;border-bottom:1px solid #eadfd5;text-align:right;font-weight:700;">
                                <?php echo $amount; ?>
                            </td>
                        </tr>
                    </table>

                    <p style="font-size:15px;line-height:1.7;margin:0 0 20px;color:#6b5b52;">
                        This gift card can be used for classes, workshops, events, packages, and open studio bookings. Gift cards never expire.
                    </p>

                    <p style="font-size:15px;line-height:1.7;margin:0;color:#6b5b52;">
                        Need help? Contact us here:
                        <a href="<?php echo $contact_url; ?>" style="color:#c1714f;font-weight:700;">
                            Contact <?php echo $brand; ?>
                        </a>.
                    </p>

                </div>
            </div>
        </div>
    </div>
    <?php

    return ob_get_clean();
}

/**
 * Main email sender for an order.
 *
 * Safe to run multiple times because it checks:
 * _pbt_gift_card_email_sent = yes
 */
function pbt_gc_send_gift_card_emails_for_order($order_id) {
    global $wpdb;

    if (!$order_id || !function_exists('wc_get_order')) {
        return;
    }

    $order = wc_get_order($order_id);

    if (!$order) {
        return;
    }

    $table = $wpdb->prefix . 'pbt_gift_cards';

    foreach ($order->get_items() as $item_id => $item) {

        $code = $item->get_meta('_pbt_generated_gift_card_code', true);

        if (!$code) {
            continue;
        }

        $already_sent = $item->get_meta('_pbt_gift_card_email_sent', true);

        if ($already_sent === 'yes') {
            continue;
        }

        $gift_card = $wpdb->get_row(
            $wpdb->prepare(
                "SELECT * FROM {$table} WHERE code = %s LIMIT 1",
                $code
            ),
            ARRAY_A
        );

        if (!$gift_card) {
            continue;
        }

        $recipient_email = sanitize_email($gift_card['recipient_email']);
        $sender_email    = sanitize_email($gift_card['sender_email']);

        if (!$recipient_email || !is_email($recipient_email)) {
            continue;
        }

        $data = [
            'code'            => $gift_card['code'],
            'amount'          => $gift_card['original_amount'],
            'currency'        => $gift_card['currency'] ?: $order->get_currency(),
            'recipient_name'  => $gift_card['recipient_name'],
            'recipient_email' => $recipient_email,
            'sender_name'     => $gift_card['sender_name'],
            'sender_email'    => $sender_email,
            'gift_message'    => $gift_card['gift_message'],
            'send_type'       => $gift_card['send_type'],
        ];

        $recipient_subject = 'You received a ' . pbt_gc_brand_name() . ' gift card';

        $recipient_body = pbt_gc_build_recipient_email_html($data);

        $recipient_sent = wp_mail(
            $recipient_email,
            $recipient_subject,
            $recipient_body,
            pbt_gc_email_headers()
        );

        $sender_sent = false;

        if (
            $sender_email &&
            is_email($sender_email) &&
            strtolower($sender_email) !== strtolower($recipient_email)
        ) {

            $sender_subject = 'Your ' . pbt_gc_brand_name() . ' gift card copy';

            $sender_body = pbt_gc_build_sender_copy_email_html($data);

            $sender_sent = wp_mail(
                $sender_email,
                $sender_subject,
                $sender_body,
                pbt_gc_email_headers()
            );
        }

        if ($recipient_sent) {

            $item->add_meta_data('_pbt_gift_card_email_sent', 'yes', true);

            $item->add_meta_data(
                '_pbt_gift_card_email_sent_at',
                current_time('mysql'),
                true
            );

            $item->delete_meta_data('_pbt_gift_card_email_scheduled');
            $item->delete_meta_data('_pbt_gift_card_email_scheduled_at');
            $item->delete_meta_data('_pbt_gift_card_delivery_pending_note_added');

            $item->save();

            $wpdb->update(
                $table,
                [
                    'updated_at' => current_time('mysql'),
                ],
                [
                    'code' => $code,
                ],
                [
                    '%s',
                ],
                [
                    '%s',
                ]
            );

            $order->add_order_note(
                'Gift card email sent for code ' . $code . '.'
            );

            if ($sender_sent) {
                $order->add_order_note(
                    'Gift card sender copy sent for code ' . $code . '.'
                );
            }
        }
    }

    $order->delete_meta_data('_pbt_gift_card_email_scheduled');
    $order->delete_meta_data('_pbt_gift_card_email_scheduled_at');

    $order->save();
}

/**
 * Schedule delayed gift card email for an order.
 */
function pbt_gc_schedule_delayed_gift_card_email_for_order($order_id) {

    if (!$order_id || !function_exists('wc_get_order')) {
        return;
    }

    $order = wc_get_order($order_id);

    if (!$order) {
        return;
    }

    /**
     * If already sent, no need to schedule.
     */
    foreach ($order->get_items() as $item) {

        $sent = $item->get_meta('_pbt_gift_card_email_sent', true);

        if ($sent === 'yes') {
            return;
        }
    }

    $hook = 'pbt_gc_send_delayed_gift_card_emails';

    $args = [(int) $order_id];

    /**
     * Avoid duplicate scheduled events.
     */
    if (!wp_next_scheduled($hook, $args)) {

        wp_schedule_single_event(
            time() + pbt_gc_email_delay_seconds(),
            $hook,
            $args
        );

        $order->update_meta_data(
            '_pbt_gift_card_email_scheduled',
            'yes'
        );

        $order->update_meta_data(
            '_pbt_gift_card_email_scheduled_at',
            current_time('mysql')
        );

        $order->save();

        foreach ($order->get_items() as $item) {

            $code = $item->get_meta('_pbt_generated_gift_card_code', true);

            if (!$code) {
                continue;
            }

            $item->add_meta_data(
                '_pbt_gift_card_email_scheduled',
                'yes',
                true
            );

            $item->add_meta_data(
                '_pbt_gift_card_email_scheduled_at',
                current_time('mysql'),
                true
            );

            $item->save();

            $order->add_order_note(
                'Gift card email for code ' .
                $code .
                ' scheduled to send in ' .
                pbt_gc_email_delay_seconds() .
                ' seconds.'
            );
        }
    }
}

/**
 * Delayed email event handler.
 */
add_action('pbt_gc_send_delayed_gift_card_emails', function ($order_id) {

    pbt_gc_send_gift_card_emails_for_order((int) $order_id);

}, 10, 1);

/**
 * On Completed:
 * Code generator runs at priority 20.
 * This runs at priority 40 and schedules email 20 seconds later.
 */
add_action('woocommerce_order_status_completed', function ($order_id) {

    pbt_gc_schedule_delayed_gift_card_email_for_order($order_id);

}, 40);

/**
 * Clean old scheduled delivery cron if it exists.
 */
add_action('init', function () {

    $timestamp = wp_next_scheduled(
        'pbt_gc_daily_delivery_email_check'
    );

    if ($timestamp) {
        wp_unschedule_event(
            $timestamp,
            'pbt_gc_daily_delivery_email_check'
        );
    }

});