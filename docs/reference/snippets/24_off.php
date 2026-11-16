// AJAX add to cart + save data
add_action('wp_ajax_pbt_add_gift_card_to_cart', 'pbt_add_gift_card_to_cart');
add_action('wp_ajax_nopriv_pbt_add_gift_card_to_cart', 'pbt_add_gift_card_to_cart');

function pbt_add_gift_card_to_cart() {
    try {
        if (!function_exists('WC')) {
            wp_send_json_error(['message' => 'WooCommerce is not active.']);
        }

        if (null === WC()->cart) {
            wc_load_cart();
        }

        if (!WC()->cart) {
            wp_send_json_error(['message' => 'WooCommerce cart is not available.']);
        }

        wc_clear_notices();

        $product_id = 4116;
        $product = wc_get_product($product_id);

        if (!$product) {
            wp_send_json_error(['message' => 'Gift card product was not found. Check product ID 4116.']);
        }

        if ($product->is_type('variable')) {
            wp_send_json_error([
                'message' => 'Product 4116 is still a variable product. Change it to a Simple virtual product with price 1.'
            ]);
        }

        if (!$product->is_purchasable()) {
            wp_send_json_error([
                'message' => 'Gift card product is not purchasable. Make sure it is published, in stock, and has a regular price.'
            ]);
        }

        $amount = isset($_POST['amount']) ? round((float) $_POST['amount'], 2) : 0;
        $send_type = sanitize_text_field($_POST['send_type'] ?? '');

        $recipient_name  = sanitize_text_field($_POST['recipient_name'] ?? '');
        $recipient_email = sanitize_email($_POST['recipient_email'] ?? '');
        $sender_name     = sanitize_text_field($_POST['sender_name'] ?? '');
        $sender_email    = sanitize_email($_POST['sender_email'] ?? '');
        $gift_message    = sanitize_textarea_field($_POST['gift_message'] ?? '');

        /**
         * Delivery date has been removed completely.
         * All gift cards are delivered immediately after the WooCommerce order is Completed.
         */

        if ($amount < 25 || $amount > 1000) {
            wp_send_json_error(['message' => 'Gift card amount must be between $25 and $1000.']);
        }

        if (!in_array($send_type, ['other', 'self'], true)) {
            wp_send_json_error(['message' => 'Please choose who this gift card is for.']);
        }

        if (!$recipient_name || !$recipient_email || !is_email($recipient_email)) {
            wp_send_json_error(['message' => 'Please enter a valid recipient name and email.']);
        }

        if (!$sender_name || !$sender_email || !is_email($sender_email)) {
            wp_send_json_error(['message' => 'Please enter a valid sender name and email.']);
        }

        /**
         * Keep gift card checkout clean:
         * one gift card purchase at a time.
         */
        WC()->cart->empty_cart();

        $cart_item_data = [
            'pbt_gift_card' => [
                'amount'          => $amount,
                'send_type'       => $send_type,
                'recipient_name'  => $recipient_name,
                'recipient_email' => $recipient_email,
                'sender_name'     => $sender_name,
                'sender_email'    => $sender_email,
                'gift_message'    => $gift_message,
            ],
            'pbt_unique_key' => md5(microtime() . wp_rand()),
        ];

        $cart_key = WC()->cart->add_to_cart($product_id, 1, 0, [], $cart_item_data);

        if (!$cart_key) {
            $notices = wc_get_notices('error');
            $message = 'Could not add the gift card to cart.';

            if (!empty($notices[0]['notice'])) {
                $message = wp_strip_all_tags($notices[0]['notice']);
            }

            wc_clear_notices();

            wp_send_json_error(['message' => $message]);
        }

        WC()->cart->calculate_totals();
        WC()->cart->set_session();

        /**
         * Generate fresh checkout HTML after cart has been updated.
         * This fixes checkout showing once and then not showing again.
         */
        if (!defined('WOOCOMMERCE_CHECKOUT')) {
            define('WOOCOMMERCE_CHECKOUT', true);
        }

        ob_start();
        echo do_shortcode('[woocommerce_checkout]');
        $checkout_html = ob_get_clean();

        wp_send_json_success([
            'message'       => 'Gift card added to cart.',
            'checkout_url'  => wc_get_checkout_url(),
            'checkout_html' => $checkout_html,
        ]);

    } catch (Throwable $e) {
        wp_send_json_error([
            'message' => 'PHP error: ' . $e->getMessage(),
            'file'    => $e->getFile(),
            'line'    => $e->getLine(),
        ]);
    }
}

/**
 * Set gift card cart price to selected amount.
 */
add_action('woocommerce_before_calculate_totals', function ($cart) {
    if (is_admin() && !defined('DOING_AJAX')) {
        return;
    }

    if (!$cart) {
        return;
    }

    foreach ($cart->get_cart() as $cart_item) {
        if (empty($cart_item['pbt_gift_card']['amount'])) {
            continue;
        }

        $amount = round((float) $cart_item['pbt_gift_card']['amount'], 2);

        if ($amount > 0 && isset($cart_item['data'])) {
            $cart_item['data']->set_price($amount);
        }
    }
}, 20);

/**
 * Show gift card data in cart/checkout/order review.
 *
 * Delivery date has been removed.
 */
add_filter('woocommerce_get_item_data', function ($item_data, $cart_item) {
    if (empty($cart_item['pbt_gift_card'])) {
        return $item_data;
    }

    $gift = $cart_item['pbt_gift_card'];

    $item_data[] = [
        'key'   => 'Gift Card Amount',
        'value' => wc_price($gift['amount']),
    ];

    $item_data[] = [
        'key'   => 'Send Type',
        'value' => $gift['send_type'] === 'self' ? 'Send to Myself' : 'Send to Someone Else',
    ];

    $item_data[] = [
        'key'   => 'Recipient Name',
        'value' => esc_html($gift['recipient_name']),
    ];

    $item_data[] = [
        'key'   => 'Recipient Email',
        'value' => esc_html($gift['recipient_email']),
    ];

    $item_data[] = [
        'key'   => 'Sender Name',
        'value' => esc_html($gift['sender_name']),
    ];

    $item_data[] = [
        'key'   => 'Sender Email',
        'value' => esc_html($gift['sender_email']),
    ];

    if (!empty($gift['gift_message'])) {
        $item_data[] = [
            'key'   => 'Gift Message',
            'value' => esc_html($gift['gift_message']),
        ];
    }

    return $item_data;
}, 10, 2);

/**
 * Save gift card data to WooCommerce order item.
 *
 * Delivery date has been removed.
 */
add_action('woocommerce_checkout_create_order_line_item', function ($item, $cart_item_key, $values, $order) {
    if (empty($values['pbt_gift_card'])) {
        return;
    }

    $gift = $values['pbt_gift_card'];

    $item->add_meta_data('_pbt_is_gift_card', 'yes', true);
    $item->add_meta_data('_pbt_gift_card_amount', $gift['amount'], true);
    $item->add_meta_data('_pbt_gift_card_send_type', $gift['send_type'], true);
    $item->add_meta_data('_pbt_gift_card_recipient_email', $gift['recipient_email'], true);
    $item->add_meta_data('_pbt_gift_card_sender_email', $gift['sender_email'], true);

    $item->add_meta_data('Gift Card Amount', wc_price($gift['amount']), true);
    $item->add_meta_data('Send Type', $gift['send_type'] === 'self' ? 'Send to Myself' : 'Send to Someone Else', true);
    $item->add_meta_data('Recipient Name', $gift['recipient_name'], true);
    $item->add_meta_data('Recipient Email', $gift['recipient_email'], true);
    $item->add_meta_data('Sender Name', $gift['sender_name'], true);
    $item->add_meta_data('Sender Email', $gift['sender_email'], true);

    if (!empty($gift['gift_message'])) {
        $item->add_meta_data('Gift Message', $gift['gift_message'], true);
    }
}, 10, 4);