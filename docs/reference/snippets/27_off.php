// PBT Gift Card Database + Code Generator
/**
 * PBT Gift Card Database + Code Generator
 * Product ID: 4116
 *
 * This snippet:
 * - Creates custom gift card database table
 * - Generates gift card code ONLY when WooCommerce order becomes Completed
 * - Saves original amount, balance, recipient/sender details
 * - Gift cards NEVER expire
 *
 * Delivery date has been removed completely.
 */

function pbt_gc_product_id() {
    return 4116;
}

function pbt_gc_table_name() {
    global $wpdb;
    return $wpdb->prefix . 'pbt_gift_cards';
}

function pbt_gc_db_version() {
    return '3.0.0';
}

/**
 * Check if a database column exists.
 */
function pbt_gc_column_exists($table_name, $column_name) {
    global $wpdb;

    $column = $wpdb->get_var(
        $wpdb->prepare(
            "SHOW COLUMNS FROM {$table_name} LIKE %s",
            $column_name
        )
    );

    return !empty($column);
}

/**
 * Create/update gift card database table.
 */
function pbt_gc_create_table() {
    global $wpdb;

    $table_name = pbt_gc_table_name();
    $charset_collate = $wpdb->get_charset_collate();

    require_once ABSPATH . 'wp-admin/includes/upgrade.php';

    $sql = "CREATE TABLE {$table_name} (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        code VARCHAR(50) NOT NULL,
        order_id BIGINT UNSIGNED NOT NULL,
        order_item_id BIGINT UNSIGNED NOT NULL,
        product_id BIGINT UNSIGNED NOT NULL,
        original_amount DECIMAL(10,2) NOT NULL DEFAULT 0.00,
        balance DECIMAL(10,2) NOT NULL DEFAULT 0.00,
        currency VARCHAR(10) NOT NULL DEFAULT '',
        send_type VARCHAR(20) NOT NULL DEFAULT '',
        recipient_name VARCHAR(255) NOT NULL DEFAULT '',
        recipient_email VARCHAR(255) NOT NULL DEFAULT '',
        sender_name VARCHAR(255) NOT NULL DEFAULT '',
        sender_email VARCHAR(255) NOT NULL DEFAULT '',
        gift_message TEXT NULL,
        status VARCHAR(30) NOT NULL DEFAULT 'active',
        created_at DATETIME NOT NULL,
        updated_at DATETIME NOT NULL,
        PRIMARY KEY (id),
        UNIQUE KEY code (code),
        KEY order_id (order_id),
        KEY recipient_email (recipient_email),
        KEY sender_email (sender_email),
        KEY status (status)
    ) {$charset_collate};";

    dbDelta($sql);

    /**
     * Remove old columns from previous versions.
     */
    $columns_to_remove = [
        'delivery_date',
        'expires_at',
        'reminder_sent',
        'reminder_sent_at'
    ];

    foreach ($columns_to_remove as $column) {
        if (pbt_gc_column_exists($table_name, $column)) {
            $wpdb->query("ALTER TABLE {$table_name} DROP COLUMN {$column}");
        }
    }

    update_option('pbt_gc_db_version', pbt_gc_db_version());
}

/**
 * Run table creation/update from admin.
 */
add_action('admin_init', function () {
    if (get_option('pbt_gc_db_version') !== pbt_gc_db_version()) {
        pbt_gc_create_table();
    }
});

/**
 * Also make sure the table exists when needed.
 */
add_action('init', function () {
    if (get_option('pbt_gc_db_version') !== pbt_gc_db_version()) {
        pbt_gc_create_table();
    }
});

/**
 * Generate unique gift card code like PBT-GIFT-8K4X2A.
 */
function pbt_gc_generate_unique_code() {
    global $wpdb;

    $table_name = pbt_gc_table_name();

    $characters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

    do {
        $random = '';

        for ($i = 0; $i < 6; $i++) {
            $random .= $characters[wp_rand(0, strlen($characters) - 1)];
        }

        $code = 'PBT-GIFT-' . $random;

        $exists = $wpdb->get_var(
            $wpdb->prepare(
                "SELECT id FROM {$table_name} WHERE code = %s LIMIT 1",
                $code
            )
        );

    } while ($exists);

    return $code;
}

/**
 * Generate gift card records for a WooCommerce order.
 */
function pbt_gc_generate_for_order($order_id) {
    global $wpdb;

    if (!$order_id) {
        return;
    }

    if (get_option('pbt_gc_db_version') !== pbt_gc_db_version()) {
        pbt_gc_create_table();
    }

    $order = wc_get_order($order_id);

    if (!$order) {
        return;
    }

    $table_name = pbt_gc_table_name();
    $product_id = pbt_gc_product_id();
    $created_any = false;

    foreach ($order->get_items() as $item_id => $item) {
        $item_product_id = (int) $item->get_product_id();

        if ($item_product_id !== (int) $product_id) {
            continue;
        }

        /**
         * Prevent duplicate code generation for this order item.
         */
        $existing_code = $item->get_meta('_pbt_generated_gift_card_code', true);

        if (!empty($existing_code)) {
            continue;
        }

        $amount = (float) $item->get_meta('_pbt_gift_card_amount', true);

        if ($amount <= 0) {
            $amount = (float) $item->get_total();
        }

        if ($amount <= 0) {
            continue;
        }

        $send_type = (string) $item->get_meta('_pbt_gift_card_send_type', true);

        if (!$send_type) {
            $send_type = (string) $item->get_meta('Send Type', true);
        }

        $recipient_name  = (string) $item->get_meta('Recipient Name', true);
        $recipient_email = (string) $item->get_meta('Recipient Email', true);
        $sender_name     = (string) $item->get_meta('Sender Name', true);
        $sender_email    = (string) $item->get_meta('Sender Email', true);
        $gift_message    = (string) $item->get_meta('Gift Message', true);

        if (!$recipient_email) {
            $recipient_email = $order->get_billing_email();
        }

        if (!$sender_email) {
            $sender_email = $order->get_billing_email();
        }

        $now = current_time('mysql');

        $code = pbt_gc_generate_unique_code();

        $inserted = $wpdb->insert(
            $table_name,
            [
                'code'            => $code,
                'order_id'        => $order->get_id(),
                'order_item_id'   => $item_id,
                'product_id'      => $product_id,
                'original_amount' => $amount,
                'balance'         => $amount,
                'currency'        => $order->get_currency(),
                'send_type'       => sanitize_text_field($send_type),
                'recipient_name'  => sanitize_text_field($recipient_name),
                'recipient_email' => sanitize_email($recipient_email),
                'sender_name'     => sanitize_text_field($sender_name),
                'sender_email'    => sanitize_email($sender_email),
                'gift_message'    => sanitize_textarea_field($gift_message),
                'status'          => 'active',
                'created_at'      => $now,
                'updated_at'      => $now,
            ],
            [
                '%s',
                '%d',
                '%d',
                '%d',
                '%f',
                '%f',
                '%s',
                '%s',
                '%s',
                '%s',
                '%s',
                '%s',
                '%s',
                '%s',
                '%s',
                '%s',
            ]
        );

        if ($inserted) {
            $item->add_meta_data('_pbt_generated_gift_card_code', $code, true);
            $item->add_meta_data('Gift Card Code', $code, true);
            $item->save();

            $created_any = true;
        }
    }

    if ($created_any) {
        $order->update_meta_data('_pbt_gift_cards_generated', 'yes');
        $order->save();
    }
}

/**
 * Trigger gift card generation ONLY when order becomes Completed.
 */
add_action('woocommerce_order_status_completed', function ($order_id) {
    pbt_gc_generate_for_order($order_id);
}, 20);