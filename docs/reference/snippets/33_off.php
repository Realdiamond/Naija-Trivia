// PBT Gift Card Amelia Coupon Sync
/**
 * PBT Gift Card Amelia Coupon Sync
 *
 * Purpose:
 * - Create/update matching Amelia coupons for PBT gift cards.
 * - Gift card table remains the source of truth.
 * - Amelia coupon is only a technical bridge so Amelia accepts the code.
 *
 * Rule:
 * - Active + balance > 0 + not expired = Amelia coupon visible
 * - Used / expired / disabled / trash / zero balance = Amelia coupon hidden
 *
 * Delivery date has been removed completely.
 */

function pbt_gc_amelia_gift_table() {
    global $wpdb;
    return $wpdb->prefix . 'pbt_gift_cards';
}

function pbt_gc_amelia_coupon_table() {
    global $wpdb;
    return $wpdb->prefix . 'amelia_coupons';
}

function pbt_gc_amelia_is_gift_code($code) {
    return is_string($code) && strpos($code, 'PBT-GIFT-') === 0;
}

/**
 * Check whether a gift card should be usable inside Amelia.
 */
function pbt_gc_amelia_should_coupon_be_visible($gift_card) {
    if (!$gift_card) {
        return false;
    }

    if ($gift_card->status !== 'active') {
        return false;
    }

    if ((float) $gift_card->balance <= 0) {
        return false;
    }

    $now = current_time('mysql');

    if (!empty($gift_card->expires_at) && $gift_card->expires_at < $now) {
        return false;
    }

    /**
     * Delivery date removed:
     * Gift cards become usable immediately after order completion
     * as long as they are active, funded, and not expired.
     */

    return true;
}

/**
 * Sync one gift card into Amelia coupon table.
 */
function pbt_gc_sync_one_amelia_coupon($gift_card) {
    global $wpdb;

    if (!$gift_card || empty($gift_card->code)) {
        return false;
    }

    if (!pbt_gc_amelia_is_gift_code($gift_card->code)) {
        return false;
    }

    $coupon_table = pbt_gc_amelia_coupon_table();

    $coupon_table_exists = $wpdb->get_var(
        $wpdb->prepare("SHOW TABLES LIKE %s", $coupon_table)
    );

    if (!$coupon_table_exists) {
        return false;
    }

    $visible = pbt_gc_amelia_should_coupon_be_visible($gift_card);

    $status = $visible ? 'visible' : 'hidden';

    /**
     * Amelia:
     * discount = percentage
     * deduction = fixed amount
     *
     * For gift card, we use deduction.
     */
    $deduction = $visible ? round((float) $gift_card->balance, 2) : 0.00;

    $start_date = !empty($gift_card->created_at) ? $gift_card->created_at : current_time('mysql');
    $expiration_date = !empty($gift_card->expires_at) ? $gift_card->expires_at : null;

    $existing_coupon_id = $wpdb->get_var(
        $wpdb->prepare(
            "SELECT id FROM {$coupon_table} WHERE code = %s LIMIT 1",
            $gift_card->code
        )
    );

    $data = [
        'code'                  => $gift_card->code,
        'discount'              => 0,
        'deduction'             => $deduction,
        'limit'                 => 999999,
        'customerLimit'         => 0,
        'status'                => $status,
        'notificationInterval'  => 0,
        'notificationRecurring' => 0,
        'expirationDate'        => $expiration_date,
        'startDate'             => $start_date,
        'allServices'           => 1,
        'allEvents'             => 1,
        'allPackages'           => 1,
    ];

    $formats = [
        '%s',
        '%f',
        '%f',
        '%f',
        '%f',
        '%s',
        '%d',
        '%d',
        '%s',
        '%s',
        '%d',
        '%d',
        '%d',
    ];

    if ($existing_coupon_id) {
        $updated = $wpdb->update(
            $coupon_table,
            $data,
            ['id' => (int) $existing_coupon_id],
            $formats,
            ['%d']
        );

        return $updated !== false;
    }

    $inserted = $wpdb->insert(
        $coupon_table,
        $data,
        $formats
    );

    return (bool) $inserted;
}

/**
 * Sync one gift card by code.
 */
function pbt_gc_sync_amelia_coupon_by_code($code) {
    global $wpdb;

    if (!pbt_gc_amelia_is_gift_code($code)) {
        return false;
    }

    $gift_table = pbt_gc_amelia_gift_table();

    $gift_card = $wpdb->get_row(
        $wpdb->prepare(
            "SELECT * FROM {$gift_table} WHERE code = %s LIMIT 1",
            $code
        )
    );

    if (!$gift_card) {
        return false;
    }

    return pbt_gc_sync_one_amelia_coupon($gift_card);
}

/**
 * Sync all PBT gift cards to Amelia coupons.
 */
function pbt_gc_sync_all_amelia_coupons() {
    global $wpdb;

    $gift_table = pbt_gc_amelia_gift_table();

    $gift_table_exists = $wpdb->get_var(
        $wpdb->prepare("SHOW TABLES LIKE %s", $gift_table)
    );

    if (!$gift_table_exists) {
        return 0;
    }

    $gift_cards = $wpdb->get_results(
        "SELECT * FROM {$gift_table} WHERE code LIKE 'PBT-GIFT-%' ORDER BY id DESC"
    );

    if (empty($gift_cards)) {
        return 0;
    }

    $count = 0;

    foreach ($gift_cards as $gift_card) {
        if (pbt_gc_sync_one_amelia_coupon($gift_card)) {
            $count++;
        }
    }

    return $count;
}

/**
 * When a WooCommerce order becomes completed:
 * code generator runs at priority 20,
 * email sender runs at priority 40,
 * this sync runs at priority 60.
 */
add_action('woocommerce_order_status_completed', function ($order_id) {
    pbt_gc_sync_all_amelia_coupons();
}, 60);

/**
 * Important guard:
 * When customer enters PBT-GIFT code in Amelia coupon field,
 * force-sync that coupon from our gift card table before Amelia validates it.
 *
 * This protects us if someone edited the Amelia coupon manually.
 */
add_filter('amelia_before_validate_coupon_filter', function ($coupon_data) {
    if (!empty($coupon_data['code']) && pbt_gc_amelia_is_gift_code($coupon_data['code'])) {
        pbt_gc_sync_amelia_coupon_by_code($coupon_data['code']);
    }

    return $coupon_data;
}, 1, 1);

/**
 * When admin is on our Gift Cards page, keep Amelia coupons synced.
 * This helps after balance/status/expiry edits from WooCommerce → Gift Cards.
 */
add_action('admin_init', function () {
    if (
        !is_admin() ||
        empty($_GET['page']) ||
        $_GET['page'] !== 'pbt-gift-cards'
    ) {
        return;
    }

    pbt_gc_sync_all_amelia_coupons();
});

/**
 * Daily sync:
 * - Hides expired/used/disabled/trash coupons.
 * - Keeps active funded gift cards visible in Amelia.
 *
 * Delivery date has been removed, so there is no future delivery visibility rule.
 */
add_action('init', function () {
    if (!wp_next_scheduled('pbt_gc_daily_amelia_coupon_sync')) {
        wp_schedule_event(time() + HOUR_IN_SECONDS, 'daily', 'pbt_gc_daily_amelia_coupon_sync');
    }
});

add_action('pbt_gc_daily_amelia_coupon_sync', function () {
    pbt_gc_sync_all_amelia_coupons();
});

/**
 * Manual admin sync URL for testing:
 *
 * /wp-admin/admin.php?pbt_sync_gift_cards_amelia=1
 */
add_action('admin_init', function () {
    if (
        isset($_GET['pbt_sync_gift_cards_amelia']) &&
        current_user_can('manage_woocommerce')
    ) {
        $count = pbt_gc_sync_all_amelia_coupons();

        wp_safe_redirect(
            admin_url('admin.php?page=pbt-gift-cards&notice=amelia_synced&count=' . absint($count))
        );
        exit;
    }
});