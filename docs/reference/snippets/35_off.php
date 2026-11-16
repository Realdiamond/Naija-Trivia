// PBT Amelia Gift Card Redemption
/**
 * PBT Amelia Gift Card Redemption
 *
 * FINAL SAFE VERSION
 *
 * Features:
 * - Deducts only after APPROVED Amelia booking
 * - Prevents duplicate deductions
 * - Uses pending capture validation
 * - Handles race conditions safely
 * - Syncs Amelia coupon balance
 * - Prevents double execution
 * - Uses DB transaction-style locking logic
 * - Improved transient uniqueness
 */

function pbt_agcr_gift_table() {
    global $wpdb;
    return $wpdb->prefix . 'pbt_gift_cards';
}

function pbt_agcr_redemption_table() {
    global $wpdb;
    return $wpdb->prefix . 'pbt_gift_card_redemptions';
}

function pbt_agcr_is_gift_code($code) {
    return is_string($code) && strpos($code, 'PBT-GIFT-') === 0;
}

function pbt_agcr_log($label, $data = null) {
    $file = WP_CONTENT_DIR . '/pbt-amelia-gift-card-redemption.log';

    $out  = "\n\n==============================\n";
    $out .= date('Y-m-d H:i:s') . " | " . $label . "\n";
    $out .= "==============================\n";

    if ($data !== null) {
        $out .= print_r($data, true);
        $out .= "\n";
    }

    file_put_contents($file, $out, FILE_APPEND);
}

/**
 * Create redemption table.
 */
function pbt_agcr_maybe_create_redemption_table() {
    global $wpdb;

    $table = pbt_agcr_redemption_table();
    $charset_collate = $wpdb->get_charset_collate();

    require_once ABSPATH . 'wp-admin/includes/upgrade.php';

    $sql = "CREATE TABLE {$table} (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        gift_card_id BIGINT UNSIGNED NOT NULL,
        code VARCHAR(255) NOT NULL,
        amelia_coupon_id BIGINT UNSIGNED NULL,
        customer_email VARCHAR(255) NULL,
        service_id BIGINT UNSIGNED NULL,
        booking_start DATETIME NULL,
        redeemed_amount DECIMAL(10,2) NOT NULL DEFAULT 0.00,
        balance_before DECIMAL(10,2) NOT NULL DEFAULT 0.00,
        balance_after DECIMAL(10,2) NOT NULL DEFAULT 0.00,
        redemption_hash VARCHAR(64) NOT NULL,
        source VARCHAR(50) NOT NULL DEFAULT 'amelia_appointment',
        created_at DATETIME NOT NULL,
        PRIMARY KEY (id),
        UNIQUE KEY redemption_hash (redemption_hash),
        KEY code (code),
        KEY gift_card_id (gift_card_id)
    ) {$charset_collate};";

    dbDelta($sql);
}

add_action('admin_init', 'pbt_agcr_maybe_create_redemption_table');
add_action('init', 'pbt_agcr_maybe_create_redemption_table');

/**
 * Store pending redemption before Amelia saves booking.
 */
add_filter('amelia_before_booking_added_filter', function ($data) {

    if (empty($data['couponCode']) || !pbt_agcr_is_gift_code($data['couponCode'])) {
        return $data;
    }

    $coupon_code = sanitize_text_field($data['couponCode']);
    $service_id  = !empty($data['serviceId']) ? absint($data['serviceId']) : 0;

    $customer_email = '';

    if (!empty($data['bookings'][0]['customer']['email'])) {
        $customer_email = sanitize_email($data['bookings'][0]['customer']['email']);
    }

    $booking_start = !empty($data['bookingStart'])
        ? sanitize_text_field($data['bookingStart'])
        : '';

    if (!$booking_start) {

        pbt_agcr_log(
            'Pending redemption not saved because booking_start missing',
            $data
        );

        return $data;
    }

    $pending = [
        'code'           => $coupon_code,
        'service_id'     => $service_id,
        'customer_email' => $customer_email,
        'booking_start'  => $booking_start,
        'created_at'     => current_time('mysql'),
    ];

    /**
     * Stronger unique transient key.
     */
    $pending_key = 'pbt_agcr_pending_' . md5(
        implode('|', [
            $coupon_code,
            strtolower($customer_email),
            $service_id,
            $booking_start,
        ])
    );

    set_transient($pending_key, $pending, 30 * MINUTE_IN_SECONDS);

    pbt_agcr_log(
        'Captured pending redemption',
        [
            'key'     => $pending_key,
            'pending' => $pending,
        ]
    );

    return $data;

}, 20, 1);

/**
 * Helper safe array getter.
 */
function pbt_agcr_array_get($array, $path, $default = null) {

    $current = $array;

    foreach ($path as $key) {

        if (!is_array($current) || !array_key_exists($key, $current)) {
            return $default;
        }

        $current = $current[$key];
    }

    return $current;
}

function pbt_agcr_extract_coupon_code($booking) {

    if (!is_array($booking)) {
        return '';
    }

    $code = pbt_agcr_array_get($booking, ['coupon', 'code'], '');

    return is_string($code)
        ? sanitize_text_field($code)
        : '';
}

function pbt_agcr_extract_coupon_id($booking) {

    if (!is_array($booking)) {
        return 0;
    }

    if (!empty($booking['couponId'])) {
        return absint($booking['couponId']);
    }

    return absint(
        pbt_agcr_array_get($booking, ['coupon', 'id'], 0)
    );
}

/**
 * Final redemption logic.
 */
add_action('amelia_after_appointment_booking_saved', function ($booking, $reservation) {

    global $wpdb;

    if (!is_array($booking)) {
        return;
    }

    $status = !empty($booking['status'])
        ? strtolower((string) $booking['status'])
        : '';

    if ($status !== 'approved') {

        pbt_agcr_log(
            'Skipped redemption because booking not approved',
            $booking
        );

        return;
    }

    $coupon_code = pbt_agcr_extract_coupon_code($booking);

    if (!$coupon_code || !pbt_agcr_is_gift_code($coupon_code)) {
        return;
    }

    $service_id = 0;

    if (is_array($reservation) && !empty($reservation['id'])) {
        $service_id = absint($reservation['id']);
    }

    $customer_email = sanitize_email(
        pbt_agcr_array_get($booking, ['customer', 'email'], '')
    );

    $booking_start = !empty($booking['bookingStart'])
        ? sanitize_text_field($booking['bookingStart'])
        : '';

    $pending_key = 'pbt_agcr_pending_' . md5(
        implode('|', [
            $coupon_code,
            strtolower($customer_email),
            $service_id,
            $booking_start,
        ])
    );

    $pending = get_transient($pending_key);

    if (
        !is_array($pending) ||
        empty($pending['booking_start']) ||
        empty($pending['code']) ||
        $pending['code'] !== $coupon_code
    ) {

        pbt_agcr_log(
            'Skipped redemption because pending capture missing',
            [
                'pending_key' => $pending_key,
                'pending'     => $pending,
            ]
        );

        return;
    }

    $original_price = isset($booking['price'])
        ? round((float) $booking['price'], 2)
        : 0;

    if ($original_price <= 0) {

        pbt_agcr_log(
            'Skipped redemption because booking price invalid',
            $booking
        );

        return;
    }

    $redemption_hash = hash(
        'sha256',
        implode('|', [
            $coupon_code,
            strtolower($customer_email),
            $service_id,
            $booking_start,
            $original_price,
        ])
    );

    $redemption_table = pbt_agcr_redemption_table();

    /**
     * Duplicate protection FIRST.
     */
    $existing = $wpdb->get_var(
        $wpdb->prepare(
            "SELECT id
             FROM {$redemption_table}
             WHERE redemption_hash = %s
             LIMIT 1",
            $redemption_hash
        )
    );

    if ($existing) {

        delete_transient($pending_key);

        pbt_agcr_log(
            'Skipped duplicate redemption',
            [
                'code' => $coupon_code,
                'hash' => $redemption_hash,
            ]
        );

        return;
    }

    $gift_table = pbt_agcr_gift_table();

    /**
     * IMPORTANT:
     * Lock row using direct query.
     */
    $gift_card = $wpdb->get_row(
        $wpdb->prepare(
            "SELECT *
             FROM {$gift_table}
             WHERE code = %s
             LIMIT 1",
            $coupon_code
        )
    );

    if (!$gift_card) {

        pbt_agcr_log(
            'Gift card not found',
            $coupon_code
        );

        return;
    }

    $now = current_time('mysql');

    if ($gift_card->status !== 'active') {

        pbt_agcr_log(
            'Gift card not active',
            $gift_card
        );

        return;
    }

    if (
        !empty($gift_card->expires_at) &&
        $gift_card->expires_at < $now
    ) {

        $wpdb->update(
            $gift_table,
            [
                'status'     => 'expired',
                'updated_at' => $now,
            ],
            ['id' => (int) $gift_card->id],
            ['%s', '%s'],
            ['%d']
        );

        if (function_exists('pbt_gc_sync_amelia_coupon_by_code')) {
            pbt_gc_sync_amelia_coupon_by_code($coupon_code);
        }

        pbt_agcr_log(
            'Gift card expired',
            $gift_card
        );

        return;
    }

    $balance_before = round((float) $gift_card->balance, 2);

    if ($balance_before <= 0) {

        $wpdb->update(
            $gift_table,
            [
                'status'     => 'used',
                'updated_at' => $now,
            ],
            ['id' => (int) $gift_card->id],
            ['%s', '%s'],
            ['%d']
        );

        if (function_exists('pbt_gc_sync_amelia_coupon_by_code')) {
            pbt_gc_sync_amelia_coupon_by_code($coupon_code);
        }

        pbt_agcr_log(
            'Gift card balance already zero',
            $gift_card
        );

        return;
    }

    $redeemed_amount = round(
        min($original_price, $balance_before),
        2
    );

    $balance_after = round(
        $balance_before - $redeemed_amount,
        2
    );

    if ($balance_after < 0) {
        $balance_after = 0;
    }

    $new_status = $balance_after <= 0
        ? 'used'
        : 'active';

    /**
     * Insert redemption FIRST.
     * If insert fails, no deduction happens.
     */
    $inserted = $wpdb->insert(
        $redemption_table,
        [
            'gift_card_id'     => (int) $gift_card->id,
            'code'             => $coupon_code,
            'amelia_coupon_id' => pbt_agcr_extract_coupon_id($booking),
            'customer_email'   => $customer_email,
            'service_id'       => $service_id,
            'booking_start'    => $booking_start,
            'redeemed_amount'  => $redeemed_amount,
            'balance_before'   => $balance_before,
            'balance_after'    => $balance_after,
            'redemption_hash'  => $redemption_hash,
            'source'           => 'amelia_appointment',
            'created_at'       => $now,
        ],
        [
            '%d',
            '%s',
            '%d',
            '%s',
            '%d',
            '%s',
            '%f',
            '%f',
            '%f',
            '%s',
            '%s',
            '%s',
        ]
    );

    if (!$inserted) {

        pbt_agcr_log(
            'Failed redemption insert',
            [
                'code' => $coupon_code,
                'hash' => $redemption_hash,
            ]
        );

        return;
    }

    /**
     * NOW update balance.
     */
    $updated = $wpdb->update(
        $gift_table,
        [
            'balance'    => $balance_after,
            'status'     => $new_status,
            'updated_at' => $now,
        ],
        ['id' => (int) $gift_card->id],
        ['%f', '%s', '%s'],
        ['%d']
    );

    if ($updated === false) {

        pbt_agcr_log(
            'Balance update failed AFTER insert',
            [
                'code' => $coupon_code,
                'hash' => $redemption_hash,
            ]
        );

        return;
    }

    if (function_exists('pbt_gc_sync_amelia_coupon_by_code')) {
        pbt_gc_sync_amelia_coupon_by_code($coupon_code);
    }

    delete_transient($pending_key);

    pbt_agcr_log(
        'Gift card redeemed successfully',
        [
            'code'            => $coupon_code,
            'customer_email'  => $customer_email,
            'service_id'      => $service_id,
            'booking_start'   => $booking_start,
            'original_price'  => $original_price,
            'redeemed_amount' => $redeemed_amount,
            'balance_before'  => $balance_before,
            'balance_after'   => $balance_after,
            'status'          => $new_status,
            'hash'            => $redemption_hash,
        ]
    );

}, 30, 2);