// PBT Gift Card Admin Page
/**
 * PBT Gift Card Admin Page
 *
 * WooCommerce → Gift Cards
 *
 * Main page:
 * - Clean list table
 * - All / Active / Used / Expired / Disabled / Trash views
 * - Click gift card code to view details
 * - View history / export single gift card history
 * - Export all redemption history
 *
 * Detail page:
 * - View full gift card information
 * - Deactivate / reactivate
 * - Mark used
 * - Update balance
 * - Update expiry
 * - Move to trash / restore
 * - View redemption history
 * - Export redemption history
 *
 * Delivery date has been removed completely.
 */

if (!function_exists('pbt_gc_admin_table_name')) {
    function pbt_gc_admin_table_name() {
        global $wpdb;
        return $wpdb->prefix . 'pbt_gift_cards';
    }
}

if (!function_exists('pbt_gc_admin_redemptions_table_name')) {
    function pbt_gc_admin_redemptions_table_name() {
        global $wpdb;
        return $wpdb->prefix . 'pbt_gift_card_redemptions';
    }
}

if (!function_exists('pbt_gc_admin_amelia_coupon_table_name')) {
    function pbt_gc_admin_amelia_coupon_table_name() {
        global $wpdb;
        return $wpdb->prefix . 'amelia_coupons';
    }
}

if (!function_exists('pbt_gc_admin_url')) {
    function pbt_gc_admin_url($args = []) {
        return add_query_arg(
            array_merge(['page' => 'pbt-gift-cards'], $args),
            admin_url('admin.php')
        );
    }
}

add_action('admin_menu', function () {
    add_submenu_page(
        'woocommerce',
        'Gift Cards',
        'Gift Cards',
        'manage_woocommerce',
        'pbt-gift-cards',
        'pbt_gc_render_admin_page'
    );
});

function pbt_gc_admin_money($amount, $currency = '') {
    if (function_exists('wc_price')) {
        return wc_price($amount, ['currency' => $currency ?: get_woocommerce_currency()]);
    }

    return '$' . number_format((float) $amount, 2);
}

function pbt_gc_admin_status_badge($status) {
    $status = strtolower((string) $status);

    $colors = [
        'active'   => '#2271b1',
        'used'     => '#646970',
        'expired'  => '#b32d2e',
        'disabled' => '#b32d2e',
        'trash'    => '#8c8f94',
    ];

    $labels = [
        'active'   => 'Active',
        'used'     => 'Used',
        'expired'  => 'Expired',
        'disabled' => 'Disabled',
        'trash'    => 'Trash',
    ];

    $color = $colors[$status] ?? '#646970';
    $label = $labels[$status] ?? ucfirst($status);

    return '<span class="pbt-gc-status-badge" style="background:' . esc_attr($color) . ';">' . esc_html($label) . '</span>';
}

function pbt_gc_admin_email_status($gift_card) {
    if (!function_exists('wc_get_order')) {
        return 'Unknown';
    }

    $order = wc_get_order((int) $gift_card->order_id);

    if (!$order) {
        return 'Unknown';
    }

    foreach ($order->get_items() as $item) {
        $code = $item->get_meta('_pbt_generated_gift_card_code', true);

        if ($code !== $gift_card->code) {
            continue;
        }

        $sent = $item->get_meta('_pbt_gift_card_email_sent', true);

        if ($sent === 'yes') {
            return 'Sent';
        }

        return 'Not sent';
    }

    return 'Not sent';
}

/**
 * Count redemptions for one gift card.
 */
function pbt_gc_admin_redemption_count($gift_card_id) {
    global $wpdb;

    $table = pbt_gc_admin_redemptions_table_name();

    $exists = $wpdb->get_var(
        $wpdb->prepare("SHOW TABLES LIKE %s", $table)
    );

    if (!$exists) {
        return 0;
    }

    return (int) $wpdb->get_var(
        $wpdb->prepare(
            "SELECT COUNT(*) FROM {$table} WHERE gift_card_id = %d",
            (int) $gift_card_id
        )
    );
}

/**
 * Get redemptions for one gift card.
 */
function pbt_gc_admin_get_redemptions($gift_card_id) {
    global $wpdb;

    $table = pbt_gc_admin_redemptions_table_name();

    $exists = $wpdb->get_var(
        $wpdb->prepare("SHOW TABLES LIKE %s", $table)
    );

    if (!$exists) {
        return [];
    }

    return $wpdb->get_results(
        $wpdb->prepare(
            "SELECT *
             FROM {$table}
             WHERE gift_card_id = %d
             ORDER BY created_at DESC",
            (int) $gift_card_id
        )
    );
}

/**
 * Delete matching Amelia coupon when gift card is permanently deleted.
 * Redemption history is kept.
 */
function pbt_gc_admin_delete_matching_amelia_coupon($code) {
    global $wpdb;

    if (empty($code)) {
        return false;
    }

    $coupon_table = $wpdb->prefix . 'amelia_coupons';

    $coupon_table_exists = $wpdb->get_var(
        $wpdb->prepare("SHOW TABLES LIKE %s", $coupon_table)
    );

    if (!$coupon_table_exists) {
        return false;
    }

    $coupon_id = $wpdb->get_var(
        $wpdb->prepare(
            "SELECT id FROM {$coupon_table} WHERE code = %s LIMIT 1",
            $code
        )
    );

    if (!$coupon_id) {
        return false;
    }

    $relation_tables = [
        $wpdb->prefix . 'amelia_coupons_to_services'  => 'couponId',
        $wpdb->prefix . 'amelia_coupons_to_events'    => 'couponId',
        $wpdb->prefix . 'amelia_coupons_to_packages'  => 'couponId',
    ];

    foreach ($relation_tables as $relation_table => $coupon_column) {
        $exists = $wpdb->get_var(
            $wpdb->prepare("SHOW TABLES LIKE %s", $relation_table)
        );

        if ($exists) {
            $wpdb->delete(
                $relation_table,
                [$coupon_column => (int) $coupon_id],
                ['%d']
            );
        }
    }

    $deleted = $wpdb->delete(
        $coupon_table,
        ['id' => (int) $coupon_id],
        ['%d']
    );

    return (bool) $deleted;
}

/**
 * Sync Amelia coupon after admin changes.
 */
function pbt_gc_admin_sync_amelia_coupon_if_possible($code) {
    if (!empty($code) && function_exists('pbt_gc_sync_amelia_coupon_by_code')) {
        pbt_gc_sync_amelia_coupon_by_code($code);
    }
}

/**
 * Export redemption history CSV.
 *
 * Supports:
 * - Single gift card history export
 * - All gift cards redemption history export
 */
add_action('admin_init', function () {
    if (!current_user_can('manage_woocommerce')) {
        return;
    }

    if (!empty($_GET['pbt_gc_export_all_history'])) {
        check_admin_referer('pbt_gc_export_all_history');

        pbt_gc_admin_export_redemptions_csv(0);
        exit;
    }

    if (!empty($_GET['pbt_gc_export_history']) && !empty($_GET['id'])) {
        $gift_card_id = absint($_GET['id']);

        check_admin_referer('pbt_gc_export_history_' . $gift_card_id);

        pbt_gc_admin_export_redemptions_csv($gift_card_id);
        exit;
    }
});

/**
 * Export redemption history as CSV.
 *
 * If $gift_card_id is 0, export all redemption history.
 * If $gift_card_id is provided, export only that gift card history.
 */
function pbt_gc_admin_export_redemptions_csv($gift_card_id = 0) {
    global $wpdb;

    $gift_table = pbt_gc_admin_table_name();
    $redemption_table = pbt_gc_admin_redemptions_table_name();

    $redemption_table_exists = $wpdb->get_var(
        $wpdb->prepare("SHOW TABLES LIKE %s", $redemption_table)
    );

    if (!$redemption_table_exists) {
        wp_safe_redirect(pbt_gc_admin_url(['notice' => 'no_history_table']));
        exit;
    }

    if ($gift_card_id) {
        $gift_card = $wpdb->get_row(
            $wpdb->prepare("SELECT * FROM {$gift_table} WHERE id = %d LIMIT 1", $gift_card_id)
        );

        if (!$gift_card) {
            wp_safe_redirect(pbt_gc_admin_url(['notice' => 'not_found']));
            exit;
        }

        $filename = 'gift-card-' . sanitize_file_name($gift_card->code) . '-redemption-history.csv';

        $redemptions = $wpdb->get_results(
            $wpdb->prepare(
                "SELECT 
                    r.*,
                    g.status AS gift_card_status,
                    g.original_amount,
                    g.balance AS current_balance,
                    g.currency,
                    g.recipient_name,
                    g.recipient_email,
                    g.sender_name,
                    g.sender_email,
                    g.expires_at
                 FROM {$redemption_table} r
                 LEFT JOIN {$gift_table} g ON r.gift_card_id = g.id
                 WHERE r.gift_card_id = %d
                 ORDER BY r.created_at DESC",
                $gift_card_id
            )
        );
    } else {
        $filename = 'all-gift-card-redemption-history-' . date('Y-m-d') . '.csv';

        $redemptions = $wpdb->get_results(
            "SELECT 
                r.*,
                g.status AS gift_card_status,
                g.original_amount,
                g.balance AS current_balance,
                g.currency,
                g.recipient_name,
                g.recipient_email,
                g.sender_name,
                g.sender_email,
                g.expires_at
             FROM {$redemption_table} r
             LEFT JOIN {$gift_table} g ON r.gift_card_id = g.id
             ORDER BY r.created_at DESC"
        );
    }

    nocache_headers();
    header('Content-Type: text/csv; charset=utf-8');
    header('Content-Disposition: attachment; filename="' . $filename . '"');

    $output = fopen('php://output', 'w');

    fputcsv($output, [
        'Gift Card Code',
        'Gift Card Status',
        'Original Amount',
        'Current Balance',
        'Currency',
        'Recipient Name',
        'Recipient Email',
        'Sender Name',
        'Sender Email',
        'Customer Email Used In Amelia',
        'Service ID',
        'Booking Date',
        'Amount Used',
        'Balance Before',
        'Balance After',
        'Source',
        'Date Used',
        'Gift Card Expiry',
        'Redemption Hash',
    ]);

    foreach ($redemptions as $redemption) {
        fputcsv($output, [
            $redemption->code,
            $redemption->gift_card_status,
            $redemption->original_amount,
            $redemption->current_balance,
            $redemption->currency,
            $redemption->recipient_name,
            $redemption->recipient_email,
            $redemption->sender_name,
            $redemption->sender_email,
            $redemption->customer_email,
            $redemption->service_id,
            $redemption->booking_start,
            $redemption->redeemed_amount,
            $redemption->balance_before,
            $redemption->balance_after,
            $redemption->source,
            $redemption->created_at,
            $redemption->expires_at,
            $redemption->redemption_hash,
        ]);
    }

    fclose($output);
    exit;
}

/**
 * Handle admin actions.
 */
add_action('admin_init', function () {
    if (
        empty($_POST['pbt_gc_admin_action']) ||
        empty($_POST['pbt_gc_id']) ||
        !current_user_can('manage_woocommerce')
    ) {
        return;
    }

    check_admin_referer('pbt_gc_admin_action_nonce');

    global $wpdb;

    $table = pbt_gc_admin_table_name();
    $gift_card_id = absint($_POST['pbt_gc_id']);
    $action = sanitize_text_field($_POST['pbt_gc_admin_action']);
    $now = current_time('mysql');

    if (!$gift_card_id) {
        return;
    }

    $gift_card = $wpdb->get_row(
        $wpdb->prepare("SELECT * FROM {$table} WHERE id = %d LIMIT 1", $gift_card_id)
    );

    if (!$gift_card) {
        wp_safe_redirect(pbt_gc_admin_url(['notice' => 'not_found']));
        exit;
    }

    $redirect_args = [
        'action' => 'view',
        'id'     => $gift_card_id,
    ];

    if ($action === 'deactivate') {
        if ($gift_card->status === 'trash') {
            wp_safe_redirect(pbt_gc_admin_url(array_merge($redirect_args, ['notice' => 'restore_first'])));
            exit;
        }

        $wpdb->update(
            $table,
            ['status' => 'disabled', 'updated_at' => $now],
            ['id' => $gift_card_id],
            ['%s', '%s'],
            ['%d']
        );

        pbt_gc_admin_sync_amelia_coupon_if_possible($gift_card->code);

        wp_safe_redirect(pbt_gc_admin_url(array_merge($redirect_args, ['notice' => 'deactivated'])));
        exit;
    }

    if ($action === 'reactivate') {
        if ($gift_card->status === 'trash') {
            wp_safe_redirect(pbt_gc_admin_url(array_merge($redirect_args, ['notice' => 'restore_first'])));
            exit;
        }

        if ((float) $gift_card->balance <= 0) {
            wp_safe_redirect(pbt_gc_admin_url(array_merge($redirect_args, ['notice' => 'cannot_reactivate_zero_balance'])));
            exit;
        }

        $wpdb->update(
            $table,
            ['status' => 'active', 'updated_at' => $now],
            ['id' => $gift_card_id],
            ['%s', '%s'],
            ['%d']
        );

        pbt_gc_admin_sync_amelia_coupon_if_possible($gift_card->code);

        wp_safe_redirect(pbt_gc_admin_url(array_merge($redirect_args, ['notice' => 'reactivated'])));
        exit;
    }

    if ($action === 'mark_used') {
        if ($gift_card->status === 'trash') {
            wp_safe_redirect(pbt_gc_admin_url(array_merge($redirect_args, ['notice' => 'restore_first'])));
            exit;
        }

        $wpdb->update(
            $table,
            ['status' => 'used', 'balance' => 0, 'updated_at' => $now],
            ['id' => $gift_card_id],
            ['%s', '%f', '%s'],
            ['%d']
        );

        pbt_gc_admin_sync_amelia_coupon_if_possible($gift_card->code);

        wp_safe_redirect(pbt_gc_admin_url(array_merge($redirect_args, ['notice' => 'used'])));
        exit;
    }

    if ($action === 'update_balance') {
        if ($gift_card->status === 'trash') {
            wp_safe_redirect(pbt_gc_admin_url(array_merge($redirect_args, ['notice' => 'restore_first'])));
            exit;
        }

        $new_balance = isset($_POST['pbt_gc_new_balance']) ? round((float) $_POST['pbt_gc_new_balance'], 2) : 0;

        if ($new_balance < 0) {
            $new_balance = 0;
        }

        if ($new_balance <= 0) {
            $new_status = 'used';
        } else {
            $new_status = $gift_card->status === 'disabled' ? 'disabled' : 'active';
        }

        $wpdb->update(
            $table,
            [
                'balance'    => $new_balance,
                'status'     => $new_status,
                'updated_at' => $now,
            ],
            ['id' => $gift_card_id],
            ['%f', '%s', '%s'],
            ['%d']
        );

        pbt_gc_admin_sync_amelia_coupon_if_possible($gift_card->code);

        wp_safe_redirect(pbt_gc_admin_url(array_merge($redirect_args, ['notice' => 'balance_updated'])));
        exit;
    }

    if ($action === 'update_expiry') {
        if ($gift_card->status === 'trash') {
            wp_safe_redirect(pbt_gc_admin_url(array_merge($redirect_args, ['notice' => 'restore_first'])));
            exit;
        }

        if ((float) $gift_card->balance <= 0) {
            wp_safe_redirect(pbt_gc_admin_url(array_merge($redirect_args, ['notice' => 'cannot_extend_zero_balance'])));
            exit;
        }

        $new_expiry = sanitize_text_field($_POST['pbt_gc_new_expiry'] ?? '');

        if (!$new_expiry) {
            wp_safe_redirect(pbt_gc_admin_url(array_merge($redirect_args, ['notice' => 'missing_expiry'])));
            exit;
        }

        $new_expiry_datetime = $new_expiry . ' 23:59:59';

        $new_status = $gift_card->status === 'disabled' ? 'disabled' : 'active';

        $wpdb->update(
            $table,
            [
                'expires_at' => $new_expiry_datetime,
                'status'     => $new_status,
                'updated_at' => $now,
            ],
            ['id' => $gift_card_id],
            ['%s', '%s', '%s'],
            ['%d']
        );

        pbt_gc_admin_sync_amelia_coupon_if_possible($gift_card->code);

        wp_safe_redirect(pbt_gc_admin_url(array_merge($redirect_args, ['notice' => 'expiry_updated'])));
        exit;
    }

    if ($action === 'trash') {
        $wpdb->update(
            $table,
            ['status' => 'trash', 'updated_at' => $now],
            ['id' => $gift_card_id],
            ['%s', '%s'],
            ['%d']
        );

        pbt_gc_admin_sync_amelia_coupon_if_possible($gift_card->code);

        wp_safe_redirect(pbt_gc_admin_url(['notice' => 'trashed']));
        exit;
    }

    if ($action === 'restore') {
        $restore_status = 'active';

        if ((float) $gift_card->balance <= 0) {
            $restore_status = 'used';
        }

        $wpdb->update(
            $table,
            ['status' => $restore_status, 'updated_at' => $now],
            ['id' => $gift_card_id],
            ['%s', '%s'],
            ['%d']
        );

        pbt_gc_admin_sync_amelia_coupon_if_possible($gift_card->code);

        wp_safe_redirect(pbt_gc_admin_url(['view' => 'trash', 'notice' => 'restored']));
        exit;
    }

    if ($action === 'delete_permanently') {
        if ($gift_card->status !== 'trash') {
            wp_safe_redirect(pbt_gc_admin_url(array_merge($redirect_args, ['notice' => 'trash_first'])));
            exit;
        }

        pbt_gc_admin_delete_matching_amelia_coupon($gift_card->code);

        $wpdb->delete(
            $table,
            ['id' => $gift_card_id],
            ['%d']
        );

        wp_safe_redirect(pbt_gc_admin_url(['view' => 'trash', 'notice' => 'deleted']));
        exit;
    }
});

function pbt_gc_render_admin_page() {
    if (!current_user_can('manage_woocommerce')) {
        wp_die('You do not have permission to view this page.');
    }

    $action = sanitize_text_field($_GET['action'] ?? '');
    $id = absint($_GET['id'] ?? 0);

    echo '<div class="wrap pbt-gc-admin-wrap">';

    pbt_gc_admin_styles();

    if (($action === 'view' || $action === 'history') && $id) {
        pbt_gc_render_detail_page($id, $action);
    } else {
        pbt_gc_render_list_page();
    }

    echo '</div>';
}

function pbt_gc_admin_styles() {
    ?>
    <style>
        .pbt-gc-admin-wrap h1 {
            margin-bottom: 14px;
        }

        .pbt-gc-status-badge {
            display: inline-block;
            padding: 4px 9px;
            border-radius: 999px;
            color: #fff;
            font-size: 12px;
            font-weight: 600;
        }

        .pbt-gc-code-link {
            color: #C1714F;
            font-weight: 700;
            text-decoration: none;
        }

        .pbt-gc-code-link:hover {
            color: #A85A3A;
            text-decoration: underline;
        }

        .pbt-gc-muted {
            color: #646970;
            font-size: 12px;
            margin-top: 4px;
        }

        .pbt-gc-admin-card {
            background: #fff;
            border: 1px solid #ccd0d4;
            padding: 20px;
            margin-top: 18px;
            max-width: 1100px;
        }

        .pbt-gc-detail-grid {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 18px;
            margin-top: 18px;
        }

        .pbt-gc-detail-box {
            border: 1px solid #e2e4e7;
            background: #fff;
            padding: 16px;
        }

        .pbt-gc-detail-box h2 {
            margin-top: 0;
            font-size: 16px;
        }

        .pbt-gc-detail-row {
            display: flex;
            justify-content: space-between;
            gap: 20px;
            padding: 8px 0;
            border-bottom: 1px solid #f0f0f1;
        }

        .pbt-gc-detail-row:last-child {
            border-bottom: 0;
        }

        .pbt-gc-actions form {
            display: inline-block;
            margin: 0 6px 8px 0;
        }

        .pbt-gc-actions input[type="date"],
        .pbt-gc-actions input[type="number"] {
            min-height: 30px;
        }

        .pbt-gc-history-table {
            margin-top: 12px;
        }

        .pbt-gc-history-actions,
        .pbt-gc-main-actions {
            display: flex;
            gap: 8px;
            flex-wrap: wrap;
            margin: 12px 0;
        }

        @media (max-width: 900px) {
            .pbt-gc-detail-grid {
                grid-template-columns: 1fr;
            }
        }
    </style>
    <?php
}

function pbt_gc_render_list_page() {
    global $wpdb;

    $table = pbt_gc_admin_table_name();

    $view = sanitize_text_field($_GET['view'] ?? 'all');
    $search = sanitize_text_field($_GET['s'] ?? '');
    $notice = sanitize_text_field($_GET['notice'] ?? '');

    $allowed_views = ['all', 'active', 'used', 'expired', 'disabled', 'trash'];

    if (!in_array($view, $allowed_views, true)) {
        $view = 'all';
    }

    $counts = [
        'all'      => (int) $wpdb->get_var("SELECT COUNT(*) FROM {$table} WHERE status != 'trash'"),
        'active'   => (int) $wpdb->get_var("SELECT COUNT(*) FROM {$table} WHERE status = 'active'"),
        'used'     => (int) $wpdb->get_var("SELECT COUNT(*) FROM {$table} WHERE status = 'used'"),
        'expired'  => (int) $wpdb->get_var("SELECT COUNT(*) FROM {$table} WHERE status = 'expired'"),
        'disabled' => (int) $wpdb->get_var("SELECT COUNT(*) FROM {$table} WHERE status = 'disabled'"),
        'trash'    => (int) $wpdb->get_var("SELECT COUNT(*) FROM {$table} WHERE status = 'trash'"),
    ];

    if ($view === 'all') {
        $where = "status != 'trash'";
    } else {
        $where = $wpdb->prepare("status = %s", $view);
    }

    $params = [];

    if ($search) {
        $like = '%' . $wpdb->esc_like($search) . '%';

        $where .= " AND (
            code LIKE %s
            OR recipient_email LIKE %s
            OR recipient_name LIKE %s
            OR sender_email LIKE %s
            OR sender_name LIKE %s
        )";

        $params = [$like, $like, $like, $like, $like];
    }

    if (!empty($params)) {
        $gift_cards = $wpdb->get_results(
            $wpdb->prepare(
                "SELECT * FROM {$table} WHERE {$where} ORDER BY created_at DESC LIMIT 200",
                $params
            )
        );
    } else {
        $gift_cards = $wpdb->get_results(
            "SELECT * FROM {$table} WHERE {$where} ORDER BY created_at DESC LIMIT 200"
        );
    }

    $export_all_history_url = wp_nonce_url(
        pbt_gc_admin_url(['pbt_gc_export_all_history' => 1]),
        'pbt_gc_export_all_history'
    );

    ?>
    <h1 class="wp-heading-inline">Gift Cards</h1>

    <?php pbt_gc_admin_notice($notice); ?>

    <ul class="subsubsub">
        <?php
        $views = [
            'all'      => 'All',
            'active'   => 'Active',
            'used'     => 'Used',
            'expired'  => 'Expired',
            'disabled' => 'Disabled',
            'trash'    => 'Trash',
        ];

        $i = 0;
        $total_views = count($views);

        foreach ($views as $view_key => $label) :
            $i++;
            $url_args = $view_key === 'all' ? [] : ['view' => $view_key];
            ?>
            <li>
                <a href="<?php echo esc_url(pbt_gc_admin_url($url_args)); ?>" class="<?php echo $view === $view_key ? 'current' : ''; ?>">
                    <?php echo esc_html($label); ?>
                    <span class="count">(<?php echo absint($counts[$view_key]); ?>)</span>
                </a>
                <?php echo $i < $total_views ? ' | ' : ''; ?>
            </li>
        <?php endforeach; ?>
    </ul>

    <div class="pbt-gc-main-actions" style="clear:both;">
        <a href="<?php echo esc_url($export_all_history_url); ?>" class="button button-secondary">
            Export All Redemption History
        </a>
    </div>

    <form method="get" style="clear:both;margin: 16px 0;">
        <input type="hidden" name="page" value="pbt-gift-cards">

        <?php if ($view !== 'all') : ?>
            <input type="hidden" name="view" value="<?php echo esc_attr($view); ?>">
        <?php endif; ?>

        <input type="search" name="s" value="<?php echo esc_attr($search); ?>" placeholder="Search gift cards..." style="min-width:320px;">
        <button class="button">Search Gift Cards</button>

        <?php if ($search) : ?>
            <a href="<?php echo esc_url(pbt_gc_admin_url($view !== 'all' ? ['view' => $view] : [])); ?>" class="button">Clear</a>
        <?php endif; ?>
    </form>

    <table class="wp-list-table widefat fixed striped table-view-list">
        <thead>
            <tr>
                <th>Gift Card</th>
                <th>Recipient</th>
                <th>Balance</th>
                <th>Status</th>
                <th>Email</th>
                <th>Expires</th>
                <th>Order</th>
                <th>Date</th>
            </tr>
        </thead>

        <tbody>
            <?php if (empty($gift_cards)) : ?>
                <tr>
                    <td colspan="8">No gift cards found.</td>
                </tr>
            <?php else : ?>
                <?php foreach ($gift_cards as $gift_card) : ?>
                    <?php
                    $detail_url  = pbt_gc_admin_url(['action' => 'view', 'id' => absint($gift_card->id)]);
                    $history_url = pbt_gc_admin_url(['action' => 'history', 'id' => absint($gift_card->id)]);
                    $export_url  = wp_nonce_url(
                        pbt_gc_admin_url(['pbt_gc_export_history' => 1, 'id' => absint($gift_card->id)]),
                        'pbt_gc_export_history_' . absint($gift_card->id)
                    );

                    $order_url = admin_url('admin.php?page=wc-orders&action=edit&id=' . absint($gift_card->order_id));
                    $redemption_count = pbt_gc_admin_redemption_count($gift_card->id);
                    ?>
                    <tr>
                        <td>
                            <a href="<?php echo esc_url($detail_url); ?>" class="pbt-gc-code-link">
                                <?php echo esc_html($gift_card->code); ?>
                            </a>

                            <div class="row-actions">
                                <span class="view">
                                    <a href="<?php echo esc_url($detail_url); ?>">View</a>
                                </span>
                                |
                                <span class="history">
                                    <a href="<?php echo esc_url($history_url); ?>">History</a>
                                </span>
                                |
                                <span class="export">
                                    <a href="<?php echo esc_url($export_url); ?>">Export</a>
                                </span>

                                <?php if ($view === 'trash') : ?>
                                    |
                                    <span class="restore">
                                        <?php pbt_gc_quick_action_link($gift_card->id, 'restore', 'Restore'); ?>
                                    </span>
                                    |
                                    <span class="delete">
                                        <?php pbt_gc_quick_action_link($gift_card->id, 'delete_permanently', 'Delete Permanently', true); ?>
                                    </span>
                                <?php else : ?>
                                    |
                                    <span class="trash">
                                        <?php pbt_gc_quick_action_link($gift_card->id, 'trash', 'Trash', true); ?>
                                    </span>
                                <?php endif; ?>
                            </div>

                            <div class="pbt-gc-muted">
                                Redemptions: <?php echo absint($redemption_count); ?>
                            </div>
                        </td>

                        <td>
                            <strong><?php echo esc_html($gift_card->recipient_name); ?></strong>
                            <div class="pbt-gc-muted"><?php echo esc_html($gift_card->recipient_email); ?></div>
                        </td>

                        <td>
                            <?php echo pbt_gc_admin_money($gift_card->balance, $gift_card->currency); ?>
                            <div class="pbt-gc-muted">
                                Original: <?php echo pbt_gc_admin_money($gift_card->original_amount, $gift_card->currency); ?>
                            </div>
                        </td>

                        <td><?php echo pbt_gc_admin_status_badge($gift_card->status); ?></td>

                        <td><?php echo esc_html(pbt_gc_admin_email_status($gift_card)); ?></td>

                        <td><?php echo esc_html(date_i18n('Y-m-d', strtotime($gift_card->expires_at))); ?></td>

                        <td>
                            <a href="<?php echo esc_url($order_url); ?>">
                                #<?php echo absint($gift_card->order_id); ?>
                            </a>
                        </td>

                        <td><?php echo esc_html(date_i18n('Y-m-d', strtotime($gift_card->created_at))); ?></td>
                    </tr>
                <?php endforeach; ?>
            <?php endif; ?>
        </tbody>
    </table>

    <p class="description" style="margin-top:14px;">
        Showing latest 200 gift cards. Use search to find a gift card by code, name, or email.
    </p>
    <?php
}

function pbt_gc_render_detail_page($id, $current_action = 'view') {
    global $wpdb;

    $table = pbt_gc_admin_table_name();

    $gift_card = $wpdb->get_row(
        $wpdb->prepare("SELECT * FROM {$table} WHERE id = %d LIMIT 1", $id)
    );

    if (!$gift_card) {
        echo '<h1>Gift Card Not Found</h1>';
        echo '<p><a href="' . esc_url(pbt_gc_admin_url()) . '" class="button">Back to Gift Cards</a></p>';
        return;
    }

    $notice = sanitize_text_field($_GET['notice'] ?? '');
    $order_url = admin_url('admin.php?page=wc-orders&action=edit&id=' . absint($gift_card->order_id));
    $expiry_date_value = $gift_card->expires_at ? date('Y-m-d', strtotime($gift_card->expires_at)) : '';
    $history_url = pbt_gc_admin_url(['action' => 'history', 'id' => absint($gift_card->id)]);
    $detail_url = pbt_gc_admin_url(['action' => 'view', 'id' => absint($gift_card->id)]);
    $export_url = wp_nonce_url(
        pbt_gc_admin_url(['pbt_gc_export_history' => 1, 'id' => absint($gift_card->id)]),
        'pbt_gc_export_history_' . absint($gift_card->id)
    );

    ?>
    <p>
        <a href="<?php echo esc_url(pbt_gc_admin_url()); ?>">&larr; Back to Gift Cards</a>
    </p>

    <h1>
        Gift Card
        <span style="color:#C1714F;"><?php echo esc_html($gift_card->code); ?></span>
    </h1>

    <?php pbt_gc_admin_notice($notice); ?>

    <div class="pbt-gc-history-actions">
        <a href="<?php echo esc_url($detail_url); ?>" class="button <?php echo $current_action === 'view' ? 'button-primary' : ''; ?>">Details</a>
        <a href="<?php echo esc_url($history_url); ?>" class="button <?php echo $current_action === 'history' ? 'button-primary' : ''; ?>">View History</a>
        <a href="<?php echo esc_url($export_url); ?>" class="button">Export History CSV</a>
    </div>

    <div class="pbt-gc-admin-card">
        <h2>Gift Card Summary</h2>

        <div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap;margin-bottom:14px;">
            <?php echo pbt_gc_admin_status_badge($gift_card->status); ?>
            <strong>Balance:</strong> <?php echo pbt_gc_admin_money($gift_card->balance, $gift_card->currency); ?>
            <strong>Original:</strong> <?php echo pbt_gc_admin_money($gift_card->original_amount, $gift_card->currency); ?>
            <strong>Order:</strong> <a href="<?php echo esc_url($order_url); ?>">#<?php echo absint($gift_card->order_id); ?></a>
            <strong>Redemptions:</strong> <?php echo absint(pbt_gc_admin_redemption_count($gift_card->id)); ?>
            <strong>Email:</strong> <?php echo esc_html(pbt_gc_admin_email_status($gift_card)); ?>
        </div>

        <div class="pbt-gc-actions">
            <?php if ($gift_card->status !== 'trash') : ?>
                <?php if ($gift_card->status !== 'disabled') : ?>
                    <?php pbt_gc_action_form($gift_card->id, 'deactivate', 'Deactivate', true); ?>
                <?php else : ?>
                    <?php pbt_gc_action_form($gift_card->id, 'reactivate', 'Reactivate', false, 'button button-primary'); ?>
                <?php endif; ?>

                <?php if ($gift_card->status !== 'used') : ?>
                    <?php pbt_gc_action_form($gift_card->id, 'mark_used', 'Mark Used', true); ?>
                <?php endif; ?>

                <?php pbt_gc_action_form($gift_card->id, 'trash', 'Move to Trash', true); ?>
            <?php else : ?>
                <?php pbt_gc_action_form($gift_card->id, 'restore', 'Restore', false, 'button button-primary'); ?>
                <?php pbt_gc_action_form($gift_card->id, 'delete_permanently', 'Delete Permanently', true, 'button button-link-delete'); ?>
            <?php endif; ?>
        </div>
    </div>

    <?php if ($current_action === 'history') : ?>
        <?php pbt_gc_render_redemption_history_section($gift_card); ?>
    <?php else : ?>
        <div class="pbt-gc-detail-grid">
            <div class="pbt-gc-detail-box">
                <h2>Recipient</h2>
                <div class="pbt-gc-detail-row"><strong>Name</strong><span><?php echo esc_html($gift_card->recipient_name); ?></span></div>
                <div class="pbt-gc-detail-row"><strong>Email</strong><span><?php echo esc_html($gift_card->recipient_email); ?></span></div>
                <div class="pbt-gc-detail-row"><strong>Send Type</strong><span><?php echo esc_html($gift_card->send_type); ?></span></div>
            </div>

            <div class="pbt-gc-detail-box">
                <h2>Sender</h2>
                <div class="pbt-gc-detail-row"><strong>Name</strong><span><?php echo esc_html($gift_card->sender_name); ?></span></div>
                <div class="pbt-gc-detail-row"><strong>Email</strong><span><?php echo esc_html($gift_card->sender_email); ?></span></div>
            </div>

            <div class="pbt-gc-detail-box">
                <h2>Dates</h2>
                <div class="pbt-gc-detail-row"><strong>Created</strong><span><?php echo esc_html($gift_card->created_at); ?></span></div>
                <div class="pbt-gc-detail-row"><strong>Expires</strong><span><?php echo esc_html($gift_card->expires_at); ?></span></div>
                <div class="pbt-gc-detail-row"><strong>Email</strong><span><?php echo esc_html(pbt_gc_admin_email_status($gift_card)); ?></span></div>
            </div>

            <div class="pbt-gc-detail-box">
                <h2>Update Gift Card</h2>

                <form method="post" style="margin-bottom:14px;">
                    <?php wp_nonce_field('pbt_gc_admin_action_nonce'); ?>
                    <input type="hidden" name="pbt_gc_id" value="<?php echo absint($gift_card->id); ?>">
                    <input type="hidden" name="pbt_gc_admin_action" value="update_balance">

                    <label><strong>Balance</strong></label><br>
                    <input type="number" step="0.01" min="0" name="pbt_gc_new_balance" value="<?php echo esc_attr($gift_card->balance); ?>">
                    <button type="submit" class="button">Update Balance</button>
                </form>

                <form method="post">
                    <?php wp_nonce_field('pbt_gc_admin_action_nonce'); ?>
                    <input type="hidden" name="pbt_gc_id" value="<?php echo absint($gift_card->id); ?>">
                    <input type="hidden" name="pbt_gc_admin_action" value="update_expiry">

                    <label><strong>Expiry Date</strong></label><br>
                    <input type="date" name="pbt_gc_new_expiry" value="<?php echo esc_attr($expiry_date_value); ?>">
                    <button type="submit" class="button">Update Expiry</button>
                </form>
            </div>

            <?php if (!empty($gift_card->gift_message)) : ?>
                <div class="pbt-gc-detail-box" style="grid-column:1 / -1;">
                    <h2>Gift Message</h2>
                    <p><?php echo nl2br(esc_html($gift_card->gift_message)); ?></p>
                </div>
            <?php endif; ?>
        </div>

        <?php pbt_gc_render_redemption_history_section($gift_card); ?>
    <?php endif; ?>
    <?php
}

function pbt_gc_render_redemption_history_section($gift_card) {
    $redemptions = pbt_gc_admin_get_redemptions($gift_card->id);
    $export_url = wp_nonce_url(
        pbt_gc_admin_url(['pbt_gc_export_history' => 1, 'id' => absint($gift_card->id)]),
        'pbt_gc_export_history_' . absint($gift_card->id)
    );
    ?>
    <div class="pbt-gc-admin-card" id="pbt-gc-history">
        <h2>Redemption History</h2>

        <p class="description">
            This shows every time this gift card was used in Amelia. The history is kept for audit even if the gift card is later deleted.
        </p>

        <p>
            <a href="<?php echo esc_url($export_url); ?>" class="button">Export History CSV</a>
        </p>

        <table class="wp-list-table widefat fixed striped table-view-list pbt-gc-history-table">
            <thead>
                <tr>
                    <th>Date Used</th>
                    <th>Customer Email</th>
                    <th>Service ID</th>
                    <th>Booking Date</th>
                    <th>Amount Used</th>
                    <th>Balance Before</th>
                    <th>Balance After</th>
                    <th>Source</th>
                </tr>
            </thead>

            <tbody>
                <?php if (empty($redemptions)) : ?>
                    <tr>
                        <td colspan="8">No redemption history yet.</td>
                    </tr>
                <?php else : ?>
                    <?php foreach ($redemptions as $redemption) : ?>
                        <tr>
                            <td><?php echo esc_html($redemption->created_at); ?></td>
                            <td><?php echo esc_html($redemption->customer_email); ?></td>
                            <td><?php echo esc_html($redemption->service_id); ?></td>
                            <td><?php echo esc_html($redemption->booking_start); ?></td>
                            <td><?php echo pbt_gc_admin_money($redemption->redeemed_amount, $gift_card->currency); ?></td>
                            <td><?php echo pbt_gc_admin_money($redemption->balance_before, $gift_card->currency); ?></td>
                            <td><?php echo pbt_gc_admin_money($redemption->balance_after, $gift_card->currency); ?></td>
                            <td><?php echo esc_html($redemption->source); ?></td>
                        </tr>
                    <?php endforeach; ?>
                <?php endif; ?>
            </tbody>
        </table>
    </div>
    <?php
}

function pbt_gc_admin_notice($notice) {
    if (!$notice) {
        return;
    }

    $messages = [
        'deactivated'                    => ['success', 'Gift card deactivated.'],
        'reactivated'                    => ['success', 'Gift card reactivated.'],
        'used'                           => ['success', 'Gift card marked as used.'],
        'balance_updated'                => ['success', 'Gift card balance updated.'],
        'expiry_updated'                 => ['success', 'Gift card expiry updated.'],
        'trashed'                        => ['success', 'Gift card moved to trash.'],
        'restored'                       => ['success', 'Gift card restored.'],
        'deleted'                        => ['success', 'Gift card permanently deleted and matching Amelia coupon removed.'],

        'not_found'                      => ['error', 'Gift card was not found.'],
        'restore_first'                  => ['error', 'This gift card is in Trash. Restore it before making changes.'],
        'trash_first'                    => ['error', 'Move this gift card to Trash before deleting it permanently.'],
        'missing_expiry'                 => ['error', 'Please choose a valid expiry date.'],
        'cannot_extend_zero_balance'     => ['error', 'This gift card has $0 balance. Please update the balance before extending the expiry date.'],
        'cannot_reactivate_zero_balance' => ['error', 'This gift card has $0 balance. Please update the balance before reactivating it.'],
        'no_history_table'               => ['error', 'The redemption history table does not exist yet.'],
        'amelia_synced'                  => ['success', 'Gift cards synced with Amelia coupons.'],
    ];

    if (empty($messages[$notice])) {
        return;
    }

    [$type, $message] = $messages[$notice];

    $class = $type === 'error' ? 'notice notice-error is-dismissible' : 'notice notice-success is-dismissible';

    echo '<div class="' . esc_attr($class) . '"><p>' . esc_html($message) . '</p></div>';
}

function pbt_gc_action_form($id, $action, $label, $confirm = false, $class = 'button') {
    ?>
    <form method="post">
        <?php wp_nonce_field('pbt_gc_admin_action_nonce'); ?>
        <input type="hidden" name="pbt_gc_id" value="<?php echo absint($id); ?>">
        <input type="hidden" name="pbt_gc_admin_action" value="<?php echo esc_attr($action); ?>">
        <button
            type="submit"
            class="<?php echo esc_attr($class); ?>"
            <?php if ($confirm) : ?>
                onclick="return confirm('Are you sure?');"
            <?php endif; ?>
        >
            <?php echo esc_html($label); ?>
        </button>
    </form>
    <?php
}

function pbt_gc_quick_action_link($id, $action, $label, $confirm = false) {
    ?>
    <form method="post" style="display:inline;">
        <?php wp_nonce_field('pbt_gc_admin_action_nonce'); ?>
        <input type="hidden" name="pbt_gc_id" value="<?php echo absint($id); ?>">
        <input type="hidden" name="pbt_gc_admin_action" value="<?php echo esc_attr($action); ?>">
        <button
            type="submit"
            class="button-link"
            style="color:<?php echo $action === 'delete_permanently' || $action === 'trash' ? '#b32d2e' : '#2271b1'; ?>;"
            <?php if ($confirm) : ?>
                onclick="return confirm('Are you sure?');"
            <?php endif; ?>
        >
            <?php echo esc_html($label); ?>
        </button>
    </form>
    <?php
}