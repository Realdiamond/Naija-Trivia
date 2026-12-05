<?php
if (!defined('ABSPATH')) exit;

if (!class_exists('WP_List_Table')) {
    require_once(ABSPATH . 'wp-admin/includes/class-wp-list-table.php');
}

class PBT_GC_List_Table extends WP_List_Table {

    public function __construct() {
        parent::__construct([
            'singular' => 'gift_card',
            'plural'   => 'gift_cards',
            'ajax'     => false
        ]);
    }

    public function get_columns() {
        return [
            'cb'        => '<input type="checkbox" />',
            'gift_card' => 'Gift Card',
            'recipient' => 'Recipient',
            'balance'   => 'Balance',
            'status'    => 'Status',
            'email'     => 'Email',
            'expires'   => 'Expires',
            'order'     => 'Order',
            'date'      => 'Date'
        ];
    }

    protected function get_sortable_columns() {
        return [
            'gift_card' => ['code', false],
            'balance'   => ['balance', false],
            'date'      => ['created_at', true]
        ];
    }

    public function get_bulk_actions() {
        $view = sanitize_text_field($_GET['view'] ?? 'all');
        
        $actions = [];
        
        if ($view === 'trash') {
            $actions['restore'] = 'Restore';
            $actions['delete_permanently'] = 'Delete Permanently';
        } else {
            $actions['deactivate'] = 'Deactivate';
            $actions['reactivate'] = 'Reactivate';
            $actions['mark_used']  = 'Mark Used';
            $actions['trash']      = 'Move to Trash';
        }

        return $actions;
    }

    protected function column_default($item, $column_name) {
        switch ($column_name) {
            case 'recipient':
                return '<strong>' . esc_html($item->recipient_name) . '</strong><div class="pbt-gc-muted">' . esc_html($item->recipient_email) . '</div>';
            case 'balance':
                return pbt_gc_admin_money($item->balance, $item->currency) . '<div class="pbt-gc-muted">Original: ' . pbt_gc_admin_money($item->original_amount, $item->currency) . '</div>';
            case 'status':
                return pbt_gc_admin_status_badge($item->status);
            case 'email':
                return esc_html(pbt_gc_admin_email_status($item));
            case 'expires':
                return esc_html(date_i18n('Y-m-d', strtotime($item->expires_at)));
            case 'order':
                $order_url = admin_url('admin.php?page=wc-orders&action=edit&id=' . absint($item->order_id));
                return '<a href="' . esc_url($order_url) . '">#' . absint($item->order_id) . '</a>';
            case 'date':
                return esc_html(date_i18n('Y-m-d', strtotime($item->created_at)));
            default:
                return '';
        }
    }

    protected function column_cb($item) {
        return sprintf(
            '<input type="checkbox" name="%1$s[]" value="%2$s" />',
            $this->_args['singular'],
            $item->id
        );
    }

    protected function column_gift_card($item) {
        $view = sanitize_text_field($_GET['view'] ?? 'all');
        $detail_url  = pbt_gc_admin_url(['action' => 'view', 'id' => absint($item->id)]);
        $history_url = pbt_gc_admin_url(['action' => 'history', 'id' => absint($item->id)]);
        $export_url  = wp_nonce_url(
            pbt_gc_admin_url(['pbt_gc_export_history' => 1, 'id' => absint($item->id)]),
            'pbt_gc_export_history_' . absint($item->id)
        );

        $actions = [
            'view'    => '<a href="' . esc_url($detail_url) . '">View</a>',
            'history' => '<a href="' . esc_url($history_url) . '">History</a>',
            'export'  => '<a href="' . esc_url($export_url) . '">Export</a>',
        ];

        if ($view === 'trash') {
            $actions['restore'] = $this->get_action_link($item->id, 'restore', 'Restore');
            $actions['delete']  = $this->get_action_link($item->id, 'delete_permanently', 'Delete Permanently', true);
        } else {
            $actions['trash']   = $this->get_action_link($item->id, 'trash', 'Trash', true);
        }

        $redemption_count = pbt_gc_admin_redemption_count($item->id);

        $code_link = sprintf(
            '<a href="%s" class="pbt-gc-code-link"><strong>%s</strong></a>',
            esc_url($detail_url),
            esc_html($item->code)
        );

        $row_actions = $this->row_actions($actions);

        $meta = sprintf('<div class="pbt-gc-muted">Redemptions: %d</div>', absint($redemption_count));

        return $code_link . $row_actions . $meta;
    }

    private function get_action_link($id, $action, $label, $delete = false) {
        $url = wp_nonce_url(
            pbt_gc_admin_url(['pbt_gc_admin_action' => $action, 'pbt_gc_id' => $id]),
            'pbt_gc_admin_action_nonce'
        );
        $class = $delete ? 'submitdelete' : '';
        $onclick = $delete ? ' onclick="return confirm(\'Are you sure?\');"' : '';
        return sprintf('<a href="%s" class="%s"%s>%s</a>', esc_url($url), esc_attr($class), $onclick, esc_html($label));
    }

    public function process_bulk_action() {
        if (!isset($_REQUEST['_wpnonce']) || !wp_verify_nonce($_REQUEST['_wpnonce'], 'bulk-' . $this->_args['plural'])) {
            return;
        }

        $action = $this->current_action();
        if (!$action) {
            return;
        }

        $items = isset($_REQUEST['gift_card']) ? (array) $_REQUEST['gift_card'] : [];
        if (empty($items)) {
            return;
        }

        global $wpdb;
        $table = pbt_gc_admin_table_name();
        $now = current_time('mysql');

        $processed = 0;

        foreach ($items as $id) {
            $id = absint($id);
            $gift_card = $wpdb->get_row($wpdb->prepare("SELECT * FROM {$table} WHERE id = %d LIMIT 1", $id));

            if (!$gift_card) continue;

            if ($action === 'deactivate' && $gift_card->status !== 'trash') {
                $wpdb->update($table, ['status' => 'disabled', 'updated_at' => $now], ['id' => $id]);
                pbt_gc_admin_sync_amelia_coupon_if_possible($gift_card->code);
                $processed++;
            } elseif ($action === 'reactivate' && $gift_card->status !== 'trash' && (float)$gift_card->balance > 0) {
                $wpdb->update($table, ['status' => 'active', 'updated_at' => $now], ['id' => $id]);
                pbt_gc_admin_sync_amelia_coupon_if_possible($gift_card->code);
                $processed++;
            } elseif ($action === 'mark_used' && $gift_card->status !== 'trash') {
                $wpdb->update($table, ['status' => 'used', 'balance' => 0, 'updated_at' => $now], ['id' => $id]);
                pbt_gc_admin_sync_amelia_coupon_if_possible($gift_card->code);
                $processed++;
            } elseif ($action === 'trash') {
                $wpdb->update($table, ['status' => 'trash', 'updated_at' => $now], ['id' => $id]);
                pbt_gc_admin_sync_amelia_coupon_if_possible($gift_card->code);
                $processed++;
            } elseif ($action === 'restore' && $gift_card->status === 'trash') {
                $restore_status = (float)$gift_card->balance <= 0 ? 'used' : 'active';
                $wpdb->update($table, ['status' => $restore_status, 'updated_at' => $now], ['id' => $id]);
                pbt_gc_admin_sync_amelia_coupon_if_possible($gift_card->code);
                $processed++;
            } elseif ($action === 'delete_permanently' && $gift_card->status === 'trash') {
                pbt_gc_admin_delete_matching_amelia_coupon($gift_card->code);
                $wpdb->delete($table, ['id' => $id]);
                $processed++;
            }
        }

        if ($processed > 0) {
            $redirect = add_query_arg(['notice' => 'bulk_' . $action . '_success'], pbt_gc_admin_url());
            wp_redirect($redirect);
            exit;
        }
    }

    protected function extra_tablenav($which) {
        if ($which === 'top') {
            $settings_url = pbt_gc_admin_url(['action' => 'settings']);
            $export_all_history_url = wp_nonce_url(
                pbt_gc_admin_url(['pbt_gc_export_all_history' => 1]),
                'pbt_gc_export_all_history'
            );
            echo '<div class="alignleft actions">';
            echo '<a href="' . esc_url($settings_url) . '" class="button">Settings</a> ';
            echo '<a href="' . esc_url($export_all_history_url) . '" class="button">Export All Redemption History</a>';
            echo '</div>';
        }
    }

    public function prepare_items() {
        $this->process_bulk_action();

        $columns = $this->get_columns();
        $hidden = [];
        $sortable = $this->get_sortable_columns();
        $this->_column_headers = [$columns, $hidden, $sortable];

        global $wpdb;
        $table = pbt_gc_admin_table_name();

        $per_page = 20;
        $current_page = $this->get_pagenum();
        $search = sanitize_text_field($_GET['s'] ?? '');
        $view = sanitize_text_field($_GET['view'] ?? 'all');
        $orderby = sanitize_text_field($_GET['orderby'] ?? 'created_at');
        $order = strtoupper(sanitize_text_field($_GET['order'] ?? 'DESC'));

        if (!in_array($order, ['ASC', 'DESC'])) {
            $order = 'DESC';
        }

        if (!in_array($orderby, ['code', 'balance', 'created_at'])) {
            $orderby = 'created_at';
        }

        $allowed_views = ['all', 'active', 'used', 'expired', 'disabled', 'trash'];
        if (!in_array($view, $allowed_views, true)) {
            $view = 'all';
        }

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

        $offset = ($current_page - 1) * $per_page;
        
        $count_query = "SELECT COUNT(*) FROM {$table} WHERE {$where}";
        $data_query = "SELECT * FROM {$table} WHERE {$where} ORDER BY {$orderby} {$order} LIMIT %d OFFSET %d";

        if (!empty($params)) {
            $total_items = (int) $wpdb->get_var($wpdb->prepare($count_query, $params));
            $params[] = $per_page;
            $params[] = $offset;
            $this->items = $wpdb->get_results($wpdb->prepare($data_query, $params));
        } else {
            $total_items = (int) $wpdb->get_var($count_query);
            $this->items = $wpdb->get_results($wpdb->prepare($data_query, $per_page, $offset));
        }

        $this->set_pagination_args([
            'total_items' => $total_items,
            'per_page'    => $per_page,
            'total_pages' => ceil($total_items / $per_page)
        ]);
    }
}
