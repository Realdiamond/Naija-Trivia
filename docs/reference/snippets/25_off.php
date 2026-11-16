// PBT Simplify Gift Card Checkout
/**
 * PBT Gift Card - Minimal WooCommerce Checkout
 * Product ID: 4116
 *
 * This snippet:
 * - Detects gift-card-only checkout
 * - Disables coupons
 * - Removes WooCommerce billing/additional fields
 * - Copies sender details into WooCommerce order billing data
 * - Styles only the WooCommerce payment area
 */

function pbt_checkout_has_gift_card_only() {
    if (!function_exists('WC') || !WC()->cart || WC()->cart->is_empty()) {
        return false;
    }

    $gift_card_product_id = 4116;

    foreach (WC()->cart->get_cart() as $cart_item) {
        if ((int) $cart_item['product_id'] !== (int) $gift_card_product_id) {
            return false;
        }
    }

    return true;
}

/**
 * Disable coupons for gift-card-only checkout.
 */
add_filter('woocommerce_coupons_enabled', function ($enabled) {
    if (pbt_checkout_has_gift_card_only()) {
        return false;
    }

    return $enabled;
}, 100);

/**
 * Remove checkout fields only for gift-card-only checkout.
 */
add_filter('woocommerce_checkout_fields', function ($fields) {
    if (!pbt_checkout_has_gift_card_only()) {
        return $fields;
    }

    unset($fields['billing']['billing_first_name']);
    unset($fields['billing']['billing_last_name']);
    unset($fields['billing']['billing_company']);
    unset($fields['billing']['billing_country']);
    unset($fields['billing']['billing_address_1']);
    unset($fields['billing']['billing_address_2']);
    unset($fields['billing']['billing_city']);
    unset($fields['billing']['billing_state']);
    unset($fields['billing']['billing_postcode']);
    unset($fields['billing']['billing_phone']);
    unset($fields['billing']['billing_email']);

    unset($fields['order']['order_comments']);

    return $fields;
}, 100);

/**
 * Copy sender details from gift-card cart data into WooCommerce billing data.
 */
add_action('woocommerce_checkout_create_order', function ($order, $data) {
    if (!pbt_checkout_has_gift_card_only()) {
        return;
    }

    foreach (WC()->cart->get_cart() as $cart_item) {
        if (empty($cart_item['pbt_gift_card'])) {
            continue;
        }

        $gift = $cart_item['pbt_gift_card'];

        $sender_name  = $gift['sender_name'] ?? '';
        $sender_email = $gift['sender_email'] ?? '';

        $name_parts = preg_split('/\s+/', trim($sender_name), 2);

        $first_name = $name_parts[0] ?? '';
        $last_name  = $name_parts[1] ?? '';

        $order->set_billing_first_name($first_name);
        $order->set_billing_last_name($last_name);
        $order->set_billing_email($sender_email);

        break;
    }
}, 20, 2);

/**
 * Minimal checkout CSS.
 * Step flow and clean order summary are handled in:
 * "CSS + JS + WooCommerce add-to-cart handler"
 */
add_action('wp_head', function () {
    ?>
    <style>
        /* Hide coupon completely inside gift card inline checkout */
        #pbtGcInlineCheckout .woocommerce-form-coupon-toggle,
        #pbtGcInlineCheckout .checkout_coupon,
        #pbtGcInlineCheckout form.checkout_coupon,
        #pbtGcInlineCheckout .woocommerce-form-coupon,
        #pbtGcInlineCheckout .coupon {
            display: none !important;
        }

        /* Hide billing/additional checkout fields */
        #pbtGcInlineCheckout .woocommerce-billing-fields,
        #pbtGcInlineCheckout .woocommerce-additional-fields,
        #pbtGcInlineCheckout #customer_details,
        #pbtGcInlineCheckout #order_review_heading {
            display: none !important;
        }

        /* Hide WooCommerce info notices inside the inline checkout */
        #pbtGcInlineCheckout .woocommerce-info {
            display: none !important;
        }

        /* Keep checkout container clean */
        #pbtGcInlineCheckout #order_review {
            width: 100% !important;
            float: none !important;
        }

        /* Hide default WooCommerce order table.
           Custom clean summary is built by JS. */
        #pbtGcInlineCheckout .woocommerce-checkout-review-order-table {
            display: none !important;
        }

        /* Payment area */
        #pbtGcInlineCheckout .woocommerce-checkout-payment {
            background: transparent !important;
            border-radius: 0 !important;
        }

        #pbtGcInlineCheckout .woocommerce-checkout-payment ul.payment_methods {
            border-bottom: 1px solid rgba(44,37,32,.12) !important;
            padding: 0 0 18px !important;
            margin: 0 0 18px !important;
        }

        #pbtGcInlineCheckout .woocommerce-checkout-payment .payment_box {
            background: rgba(255,255,255,.5) !important;
            color: #6B5B52 !important;
        }

        #pbtGcInlineCheckout .woocommerce-checkout-payment .payment_box::before {
            border-bottom-color: rgba(255,255,255,.5) !important;
        }

        #pbtGcInlineCheckout .woocommerce-privacy-policy-text {
            font-size: 0.82rem;
            color: #6B5B52;
            line-height: 1.6;
            margin-bottom: 18px;
        }

        #pbtGcInlineCheckout #place_order {
            width: 100%;
            background: #C1714F !important;
            color: #fff !important;
            border: none !important;
            padding: 16px 28px !important;
            border-radius: 3px !important;
            font-family: "Playfair Display", serif !important;
            font-weight: 700 !important;
            letter-spacing: .08em !important;
            text-transform: uppercase !important;
            transition: background .3s ease, transform .3s ease;
        }

        #pbtGcInlineCheckout #place_order:hover {
            background: #A85A3A !important;
            transform: translateY(-2px);
        }

        #pbtGcInlineCheckout .woocommerce-error,
        #pbtGcInlineCheckout .woocommerce-message {
            background: #FAF7F3 !important;
            border-top-color: #C1714F !important;
            color: #2C2520 !important;
        }
    </style>
    <?php
});