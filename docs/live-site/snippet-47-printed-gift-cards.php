/**
 * PBT Printed Gift Cards (added Dec 2026) - an add-on to the "AnyBooking Gift Cards" plugin.
 *
 * - Gift card checkout: for $50, $100 and $200 the buyer chooses "E-gift card" or "Printed gift card (collect at the studio)".
 *   A printed order gets NO online code and NO code email; the buyer gets a "ready to collect" email instead.
 * - Gift Cards > Printed Cards (administrators only): create printed cards in batches, print them 4 per A4 sheet,
 *   see stock, mark pickup orders as collected, cancel a lost card, and the activation setting.
 * - Printed cards are rows in the plugin's own table (codes PBT-GIFT-...), so Amelia accepts them like online cards.
 * - Setting "Cards must be activated at handover" (default OFF): when on, new cards start inactive and are switched on
 *   by scanning the card's QR code (signed in as an administrator) at handover.
 * While PBT_PGC_TEST_ONLY is true, only signed-in administrators see the checkout choice.
 */
if (!defined('PBT_PGC_TEST_ONLY')) {
    define('PBT_PGC_TEST_ONLY', false);
}

function pbt_pgc_amounts() { return [50, 100, 200]; }
function pbt_pgc_product_id() { return 4116; }
function pbt_pgc_ready() {
    return function_exists('pbt_gc_table_name') && function_exists('pbt_gc_generate_unique_code') && function_exists('wc_get_order');
}
function pbt_pgc_is_admin() { return is_user_logged_in() && current_user_can('manage_options'); }
function pbt_pgc_offer_enabled() { return !PBT_PGC_TEST_ONLY || pbt_pgc_is_admin(); }
function pbt_pgc_require_activation() { return get_option('pbt_pgc_require_activation', '0') === '1'; }
function pbt_pgc_is_printed_amount($amount) { return in_array((int) round((float) $amount), pbt_pgc_amounts(), true) && abs((float) $amount - round((float) $amount)) < 0.001; }
function pbt_pgc_money($amount) { return '$' . number_format((float) $amount, (floor((float) $amount) == (float) $amount) ? 0 : 2); }
function pbt_pgc_contact_line() { return 'tolu@potterybytolu.com · potterybytolu@gmail.com · +1 (204) 506 0437'; }
function pbt_pgc_address() { return '1325 Markham Road, Unit 14, Winnipeg, MB'; }
function pbt_pgc_studio_email() { return 'potterybytolu@gmail.com'; }
function pbt_pgc_admin_url($args = []) { return add_query_arg(array_merge(['page' => 'pbt-printed-cards'], $args), admin_url('admin.php')); }
function pbt_pgc_clean_code($code) { return preg_replace('/[^A-Z0-9-]/', '', strtoupper((string) $code)); }
function pbt_pgc_print_link($ids) { return add_query_arg(['page' => 'pbt-printed-cards', 'pbt_pgc_print' => 1, 'ids' => implode(',', array_map('absint', (array) $ids)), '_wpnonce' => wp_create_nonce('pbt_pgc_print')], admin_url('admin.php')); }

/* ------------------------------------------------------------------ order items */

function pbt_pgc_item_is_printed($item) {
    return $item && is_callable([$item, 'get_meta']) && $item->get_meta('_pbt_gift_card_delivery', true) === 'printed';
}
function pbt_pgc_order_printed_items($order) {
    $items = [];
    if (!$order) { return $items; }
    foreach ($order->get_items() as $item_id => $item) {
        if ((int) $item->get_product_id() === pbt_pgc_product_id() && pbt_pgc_item_is_printed($item)) { $items[$item_id] = $item; }
    }
    return $items;
}
/** Mark a line item as a printed card: the plugin then never generates or emails an online code for it. */
function pbt_pgc_mark_item_printed($item) {
    $item->add_meta_data('_pbt_gift_card_delivery', 'printed', true);
    $item->add_meta_data('Delivery', 'Printed card - collect at the studio', true);
    $item->add_meta_data('_pbt_generated_gift_card_code', 'PRINTED-CARD', true);
    $item->add_meta_data('_pbt_gift_card_email_sent', 'yes', true);
}

/* ------------------------------------------------------------------ checkout (server) */

add_filter('woocommerce_add_cart_item_data', function ($data, $product_id) {
    if ((int) $product_id !== pbt_pgc_product_id() || empty($data['pbt_gift_card']) || !is_array($data['pbt_gift_card'])) { return $data; }
    $want = isset($_POST['pbt_delivery']) ? sanitize_key(wp_unslash($_POST['pbt_delivery'])) : '';
    if ($want === 'printed' && pbt_pgc_offer_enabled() && pbt_pgc_is_printed_amount($data['pbt_gift_card']['amount'] ?? 0)) {
        $data['pbt_gift_card']['delivery'] = 'printed';
    }
    return $data;
}, 10, 2);

add_filter('woocommerce_get_item_data', function ($item_data, $cart_item) {
    if (!empty($cart_item['pbt_gift_card']['delivery']) && $cart_item['pbt_gift_card']['delivery'] === 'printed') {
        $item_data[] = ['key' => 'Delivery', 'value' => 'Printed card - collect at the studio'];
    }
    return $item_data;
}, 20, 2);

add_action('woocommerce_checkout_create_order_line_item', function ($item, $cart_item_key, $values, $order) {
    if (!empty($values['pbt_gift_card']['delivery']) && $values['pbt_gift_card']['delivery'] === 'printed') {
        pbt_pgc_mark_item_printed($item);
    }
}, 20, 4);

/** Safety: never let an online code be generated for a printed item, whatever path completes the order. */
add_action('woocommerce_order_status_completed', function ($order_id) {
    $order = function_exists('wc_get_order') ? wc_get_order($order_id) : null;
    foreach (pbt_pgc_order_printed_items($order) as $item) {
        if (!$item->get_meta('_pbt_generated_gift_card_code', true)) {
            $item->add_meta_data('_pbt_generated_gift_card_code', 'PRINTED-CARD', true);
            $item->add_meta_data('_pbt_gift_card_email_sent', 'yes', true);
            $item->save();
        }
    }
}, 5);

/* ------------------------------------------------------------------ "ready to collect" email */

function pbt_pgc_ready_email_html($name, $amount, $order_number) {
    $c = '#2C2520';
    return '<div style="background:#F7F1EA;padding:24px 12px;font-family:Georgia,serif;color:' . $c . '">'
        . '<div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #E3D3C5;border-radius:6px;padding:28px 26px">'
        . '<div style="font-size:24px;margin:0 0 18px">Pottery by Tolu</div>'
        . '<p style="margin:0 0 12px;font-size:15px;line-height:1.6">Hi ' . esc_html($name ?: 'there') . ',</p>'
        . '<p style="margin:0 0 12px;font-size:15px;line-height:1.6">Thank you for buying a <b>' . esc_html(pbt_pgc_money($amount)) . ' printed gift card</b>. It is ready, and you can collect it at the studio:</p>'
        . '<div style="background:#FAF5EF;border-radius:4px;padding:12px 14px;margin:0 0 12px;font-size:15px;line-height:1.6">1325 Markham Road, Unit 14<br>Winnipeg, MB<br>Order #' . esc_html($order_number) . '</div>'
        . '<p style="margin:0 0 16px;font-size:15px;line-height:1.6">Please bring this email or your order number when you come.</p>'
        . '<p style="margin:0;padding-top:12px;border-top:1px solid #E3D3C5;font-size:13px;line-height:1.6;color:#5C4D44">Questions? ' . esc_html(pbt_pgc_contact_line()) . '</p>'
        . '</div></div>';
}

function pbt_pgc_maybe_send_ready_email($order_id) {
    $order = function_exists('wc_get_order') ? wc_get_order($order_id) : null;
    if (!$order || $order->get_meta('_pbt_pgc_ready_email_sent', true) === 'yes') { return; }
    if (!in_array($order->get_status(), ['processing', 'completed'], true)) { return; }
    $items = pbt_pgc_order_printed_items($order);
    if (!$items) { return; }
    $to = $order->get_billing_email();
    $item = reset($items);
    if (!$to || !is_email($to)) { $to = (string) $item->get_meta('Sender Email', true); }
    if (!$to || !is_email($to)) { return; }
    $name = trim($order->get_billing_first_name()) ?: (string) $item->get_meta('Sender Name', true);
    $amount = (float) $item->get_meta('_pbt_gift_card_amount', true) ?: (float) $item->get_total();
    $headers = function_exists('pbt_gc_email_headers') ? pbt_gc_email_headers() : ['Content-Type: text/html; charset=UTF-8'];
    $sent = wp_mail($to, 'Your gift card is ready to collect', pbt_pgc_ready_email_html($name, $amount, $order->get_order_number()), $headers);
    if ($sent) {
        $order->update_meta_data('_pbt_pgc_ready_email_sent', 'yes');
        $order->add_order_note('Printed gift card: "ready to collect" email sent to the buyer.');
        $order->save();
    }
}
add_action('woocommerce_payment_complete', 'pbt_pgc_maybe_send_ready_email', 30);
add_action('woocommerce_order_status_processing', 'pbt_pgc_maybe_send_ready_email', 30);
add_action('woocommerce_order_status_completed', 'pbt_pgc_maybe_send_ready_email', 30);

/* ------------------------------------------------------------------ thank-you page wording for printed orders */

add_action('woocommerce_before_thankyou', function ($order_id) {
    $order = function_exists('wc_get_order') ? wc_get_order($order_id) : null;
    if (pbt_pgc_order_printed_items($order)) { $GLOBALS['pbt_pgc_ty_buffer'] = true; ob_start(); }
}, 0); // the plugin prints its box at priority 1
add_action('woocommerce_before_thankyou', function () {
    if (empty($GLOBALS['pbt_pgc_ty_buffer'])) { return; }
    $GLOBALS['pbt_pgc_ty_buffer'] = false;
    $html = ob_get_clean();
    $html = str_replace('PRINTED-CARD', 'Printed card - ready to collect at the studio', $html);
    $html = preg_replace('#(Email Status</span>\s*<strong>)Sent(</strong>)#', '$1Pickup email sent$2', $html);
    $html = preg_replace('#(<span>)Gift Card Code(</span>\s*<strong[^>]*>Printed card)#', '$1Your gift card$2', $html);
    echo $html; // already-escaped output of the gift card plugin
}, 999);

/* Gift cards never expire (owner's rule; the plugin's expiry setting is 0) - fix the purchase page wording. */
add_filter('do_shortcode_tag', function ($output, $tag) {
    if ($tag === 'pbt_gift_card_checkout' && is_string($output)) {
        $output = str_replace('Expires after 1 year', 'Never expires', $output);
    }
    return $output;
}, 10, 2);

/* ------------------------------------------------------------------ checkout (browser) */

add_action('wp_footer', function () {
    if (!(wp_script_is('pbt-gc-checkout', 'enqueued') || wp_script_is('pbt-gc-checkout', 'done'))) { return; }
    if (!pbt_pgc_offer_enabled()) {
        echo '<style id="pbt-pgc-tabfix">.pbt-gc-tab{line-height:1.35!important;height:auto!important;min-height:50px;padding-top:10px!important;padding-bottom:10px!important;text-align:left;align-items:center}.pbt-gc-tab span{display:flex!important;flex-direction:column;gap:3px;line-height:1.35!important}.pbt-gc-tab strong,.pbt-gc-tab small{display:block!important;line-height:1.35!important;white-space:normal}</style>';
        return;
    }
    $amounts = wp_json_encode(pbt_pgc_amounts());
    ?>
<style id="pbt-pgc-style">
.pbt-pgc-choice{margin:18px 0 6px;display:flex;flex-direction:column;gap:10px}
.pbt-pgc-choice[hidden],.pbt-pgc-note[hidden]{display:none!important}
.pbt-pgc-opt{display:flex;gap:12px;align-items:flex-start;padding:14px 16px;border:1px solid rgba(44,37,32,.18);border-radius:6px;background:#fff;cursor:pointer;margin:0}
.pbt-pgc-opt input{margin-top:4px;accent-color:#A95F40;flex-shrink:0}
.pbt-pgc-opt.is-on{border:2px solid #A95F40;padding:13px 15px}
.pbt-pgc-opt strong{display:block;font-size:15px;color:#2C2520}
.pbt-pgc-opt small{display:block;font-size:13px;color:#5C4D44;margin-top:2px;line-height:1.45}
.pbt-pgc-note{margin:4px 0 0;font-size:13px;line-height:1.5;color:#5C4D44}
.pbt-pgc-printed .pbt-gc-tab[data-tab="other"],.pbt-pgc-printed #pbtGcWhoWrap{display:none!important}
.pbt-gc-tab{line-height:1.35!important;height:auto!important;min-height:50px;padding-top:10px!important;padding-bottom:10px!important;text-align:left;align-items:center}
.pbt-gc-tab span{display:flex!important;flex-direction:column;gap:3px;line-height:1.35!important}
.pbt-gc-tab strong,.pbt-gc-tab small{display:block!important;line-height:1.35!important;white-space:normal}
</style>
<script id="pbt-pgc-script">
(function () {
    var AMOUNTS = <?php echo $amounts; ?>;
    var step = document.getElementById('pbtGcWhoStep');
    var amountInput = document.getElementById('pbtGcAmount');
    if (!step || !amountInput || document.getElementById('pbtPgcChoice')) { return; }
    var wrap = document.createElement('div');
    wrap.id = 'pbtPgcChoice';
    wrap.className = 'pbt-pgc-choice';
    wrap.hidden = true;
    wrap.innerHTML =
        '<div class="pbt-gc-label">How would you like your gift card?</div>' +
        '<label class="pbt-pgc-opt is-on"><input type="radio" name="pbt_pgc_delivery" value="email" checked><span><strong>E-gift card</strong><small>Sent by email.</small></span></label>' +
        '<label class="pbt-pgc-opt"><input type="radio" name="pbt_pgc_delivery" value="printed"><span><strong>Printed gift card</strong><small>Collect it at the studio: 1325 Markham Road, Unit 14, Winnipeg.</small></span></label>' +
        '<p class="pbt-pgc-note" id="pbtPgcNote" hidden>After payment we will email you when it is ready to collect. Just enter your own name and email below.</p>';
    var heading = step.querySelector('.pbt-gc-simple-heading');
    if (heading && heading.nextSibling) { step.insertBefore(wrap, heading.nextSibling); } else { step.insertBefore(wrap, step.firstChild); }
    var section = document.getElementById('pbt-gift-card-section') || document.body;

    function eligible() {
        var a = parseFloat(amountInput.value || '0');
        return AMOUNTS.indexOf(Math.round(a)) !== -1 && Math.abs(a - Math.round(a)) < 0.001;
    }
    function choice() {
        var r = wrap.querySelector('input[name="pbt_pgc_delivery"]:checked');
        return r ? r.value : 'email';
    }
    function apply() {
        var printed = eligible() && choice() === 'printed';
        wrap.querySelectorAll('.pbt-pgc-opt').forEach(function (l) { l.classList.toggle('is-on', l.querySelector('input').checked); });
        document.getElementById('pbtPgcNote').hidden = !printed;
        section.classList.toggle('pbt-pgc-printed', printed);
        if (printed) {
            var self = document.querySelector('.pbt-gc-tab[data-tab="self"]');
            if (self && !self.classList.contains('active')) { self.click(); }
        }
    }
    wrap.addEventListener('change', apply);
    var last = null;
    setInterval(function () {
        var ok = eligible();
        if (ok !== last) {
            last = ok;
            wrap.hidden = !ok;
            if (!ok) { var e = wrap.querySelector('input[value="email"]'); if (e) { e.checked = true; } }
            apply();
        }
    }, 300);
    var origFetch = window.fetch;
    window.fetch = function (url, opts) {
        try {
            if (opts && opts.body instanceof FormData && opts.body.get('action') === 'pbt_add_gift_card_to_cart') {
                opts.body.set('pbt_delivery', eligible() && choice() === 'printed' ? 'printed' : 'email');
            }
        } catch (err) {}
        return origFetch.apply(this, arguments);
    };
})();
</script>
    <?php
}, 50);

/* ------------------------------------------------------------------ cards */

function pbt_pgc_get_card($by, $value) {
    global $wpdb;
    if (!pbt_pgc_ready()) { return null; }
    $t = pbt_gc_table_name();
    $sql = $by === 'id' ? $wpdb->prepare("SELECT * FROM {$t} WHERE id = %d AND send_type = 'printed'", (int) $value)
                        : $wpdb->prepare("SELECT * FROM {$t} WHERE code = %s AND send_type = 'printed'", pbt_pgc_clean_code($value));
    return $wpdb->get_row($sql);
}
function pbt_pgc_card_in_stock($card) {
    return $card && in_array($card->status, ['active', 'inactive'], true) && (int) $card->order_id === 0 && $card->recipient_name === '' && (float) $card->balance >= (float) $card->original_amount;
}
function pbt_pgc_sync($code) {
    if (function_exists('pbt_gc_sync_amelia_coupon_by_code')) { pbt_gc_sync_amelia_coupon_by_code($code); }
}
function pbt_pgc_create_cards($amount, $qty, $test = false) {
    global $wpdb;
    $ids = [];
    if (!pbt_pgc_ready() || !pbt_pgc_is_printed_amount($amount)) { return $ids; }
    $t = pbt_gc_table_name();
    $now = current_time('mysql');
    $status = pbt_pgc_require_activation() ? 'inactive' : 'active';
    $currency = function_exists('get_woocommerce_currency') ? get_woocommerce_currency() : 'CAD';
    for ($i = 0; $i < $qty; $i++) {
        $code = pbt_gc_generate_unique_code();
        $ok = $wpdb->insert($t, [
            'code' => $code, 'order_id' => 0, 'order_item_id' => 0, 'product_id' => pbt_pgc_product_id(),
            'original_amount' => (float) $amount, 'balance' => (float) $amount, 'currency' => $currency,
            'send_type' => 'printed', 'recipient_name' => '', 'recipient_email' => '', 'sender_name' => 'Printed card',
            'sender_email' => '', 'gift_message' => $test ? 'TEST' : '', 'status' => $status, 'target_system' => 'all',
            'expires_at' => null, 'created_at' => $now, 'updated_at' => $now,
        ], ['%s', '%d', '%d', '%d', '%f', '%f', '%s', '%s', '%s', '%s', '%s', '%s', '%s', '%s', '%s', null, '%s', '%s']);
        if ($ok) { $ids[] = (int) $wpdb->insert_id; pbt_pgc_sync($code); }
    }
    return $ids;
}
/** Hand a card over: switch it on if needed and record who got it. */
function pbt_pgc_hand_over($card, $label, $email = '', $order_id = 0, $item_id = 0) {
    global $wpdb;
    $wpdb->update(pbt_gc_table_name(), [
        'status' => 'active', 'recipient_name' => mb_substr($label, 0, 250), 'recipient_email' => $email,
        'order_id' => (int) $order_id, 'order_item_id' => (int) $item_id, 'updated_at' => current_time('mysql'),
    ], ['id' => (int) $card->id], ['%s', '%s', '%s', '%d', '%d', '%s'], ['%d']);
    pbt_pgc_sync($card->code);
    $user = wp_get_current_user();
    update_option('pbt_pgc_log', array_slice(array_merge([[current_time('mysql'), $user ? $user->user_login : '?', $card->code, $label]], (array) get_option('pbt_pgc_log', [])), 0, 300), false);
}

/* ------------------------------------------------------------------ pickup orders */

function pbt_pgc_pickup_orders($collected) {
    global $wpdb;
    $ids = $wpdb->get_col("SELECT DISTINCT oi.order_id FROM {$wpdb->prefix}woocommerce_order_items oi
        JOIN {$wpdb->prefix}woocommerce_order_itemmeta m ON m.order_item_id = oi.order_item_id
        WHERE m.meta_key = '_pbt_gift_card_delivery' AND m.meta_value = 'printed' ORDER BY oi.order_id DESC LIMIT 300");
    $out = [];
    foreach ($ids as $id) {
        $o = wc_get_order($id);
        if (!$o || !in_array($o->get_status(), ['processing', 'completed', 'on-hold'], true)) { continue; }
        $is_collected = (bool) $o->get_meta('_pbt_pgc_collected_at', true);
        if ($is_collected === (bool) $collected) { $out[] = $o; }
    }
    return $out;
}

/* ------------------------------------------------------------------ QR code on the card */

add_action('template_redirect', function () {
    if (!isset($_GET['pbt_card'])) { return; }
    $code = pbt_pgc_clean_code(wp_unslash($_GET['pbt_card']));
    if (pbt_pgc_is_admin()) { wp_safe_redirect(pbt_pgc_admin_url(['card' => $code])); exit; }
    wp_safe_redirect(home_url('/classes/')); exit;
}, 1);

/* ------------------------------------------------------------------ safety net (only matters when activation is on) */

add_filter('amelia_before_validate_coupon_filter', function ($coupon_data) {
    try {
        $code = !empty($coupon_data['code']) ? pbt_pgc_clean_code($coupon_data['code']) : '';
        if (!$code) { return $coupon_data; }
        $card = pbt_pgc_get_card('code', $code);
        if ($card && $card->status === 'inactive' && !get_transient('pbt_pgc_nudge_' . $card->id)) {
            set_transient('pbt_pgc_nudge_' . $card->id, 1, 6 * HOUR_IN_SECONDS);
            wp_mail(pbt_pgc_studio_email(), 'A printed gift card needs activating',
                '<p>Someone just tried to use printed gift card <b>' . esc_html($card->code) . '</b> (' . esc_html(pbt_pgc_money($card->original_amount)) . ') but it has not been activated yet.</p>'
                . '<p><a href="' . esc_url(pbt_pgc_admin_url(['card' => $card->code])) . '">Open it and tap Activate</a> (you must be signed in as an administrator).</p>',
                ['Content-Type: text/html; charset=UTF-8']);
        }
    } catch (Throwable $e) {}
    return $coupon_data;
}, 0, 1);

/* ------------------------------------------------------------------ admin: actions */

add_action('admin_menu', function () {
    add_submenu_page('pbt-gift-cards', 'Printed Gift Cards', 'Printed Cards', 'manage_options', 'pbt-printed-cards', 'pbt_pgc_render_admin');
}, 20);

/** Keep the page clear on a phone: hide other plugins' banners on this page only. */
add_action('admin_head', function () {
    if (!empty($_GET['page']) && $_GET['page'] === 'pbt-printed-cards') {
        echo '<style>.wrap .notice:not(.pbt-pgc-msg),.update-nag,#wpbody-content > .notice:not(.pbt-pgc-msg),#wpbody-content > .error,#wpbody-content > .updated{display:none!important}</style>';
    }
});

add_action('admin_init', function () {
    if (empty($_REQUEST['page']) || $_REQUEST['page'] !== 'pbt-printed-cards' || !pbt_pgc_is_admin() || !pbt_pgc_ready()) { return; }
    global $wpdb;
    $t = pbt_gc_table_name();

    // Print sheet (GET).
    if (!empty($_GET['pbt_pgc_print'])) {
        check_admin_referer('pbt_pgc_print');
        $ids = array_filter(array_map('absint', explode(',', (string) wp_unslash($_GET['ids'] ?? ''))));
        $cards = [];
        foreach ($ids as $id) { $c = pbt_pgc_get_card('id', $id); if ($c) { $cards[] = $c; } }
        pbt_pgc_print_sheet($cards);
        exit;
    }

    if (empty($_POST['pbt_pgc_action'])) { return; }
    check_admin_referer('pbt_pgc_admin');
    $action = sanitize_key($_POST['pbt_pgc_action']);
    $notice = '';
    $extra = [];

    if ($action === 'generate') {
        $amount = absint($_POST['amount'] ?? 0);
        $qty = max(1, min(100, absint($_POST['qty'] ?? 0)));
        $ids = pbt_pgc_create_cards($amount, $qty, PBT_PGC_TEST_ONLY && !empty($_POST['test']));
        $notice = count($ids) . ' ' . pbt_pgc_money($amount) . ' card(s) created.';
        $extra = ['new' => implode(',', $ids)];
    } elseif ($action === 'settings') {
        update_option('pbt_pgc_require_activation', !empty($_POST['require_activation']) ? '1' : '0', false);
        $notice = 'Settings saved.';
    } elseif ($action === 'cancel') {
        $ids = array_filter(array_map('absint', (array) ($_POST['ids'] ?? [])));
        foreach ($ids as $id) {
            $c = pbt_pgc_get_card('id', $id);
            if ($c && $c->status !== 'trash') {
                $wpdb->update($t, ['status' => 'disabled', 'updated_at' => current_time('mysql')], ['id' => $id], ['%s', '%s'], ['%d']);
                pbt_pgc_sync($c->code);
            }
        }
        $notice = count($ids) . ' card(s) cancelled. They can no longer be used.';
    } elseif ($action === 'collect' || $action === 'handover') {
        $order = !empty($_POST['order_id']) ? wc_get_order(absint($_POST['order_id'])) : null;
        $card = !empty($_POST['card_id']) ? pbt_pgc_get_card('id', absint($_POST['card_id'])) : null;
        $walkin = sanitize_key($_POST['walkin'] ?? '');
        if ($card && !pbt_pgc_card_in_stock($card)) { $card = null; $notice = 'That card is not in stock any more; nothing was recorded for it. '; }
        if ($order) {
            $items = pbt_pgc_order_printed_items($order);
            $item_id = $items ? (int) array_key_first($items) : 0;
            $item = $items ? reset($items) : null;
            $want = $item ? (float) ($item->get_meta('_pbt_gift_card_amount', true) ?: $item->get_total()) : 0;
            if ($card && abs((float) $card->original_amount - $want) > 0.001) { $card = null; $notice .= 'The card amount did not match the order; the card was not linked. '; }
            if ($card) {
                $who = trim($order->get_billing_first_name() . ' ' . $order->get_billing_last_name()) . ' (order #' . $order->get_order_number() . ')';
                pbt_pgc_hand_over($card, $who, sanitize_email($order->get_billing_email()), $order->get_id(), $item_id);
                $order->update_meta_data('_pbt_pgc_card_code', $card->code);
            }
            $order->update_meta_data('_pbt_pgc_collected_at', current_time('mysql'));
            $order->add_order_note('Printed gift card collected' . ($card ? ' (card ' . $card->code . ')' : '') . '.');
            $order->save();
            if ($order->get_status() !== 'completed') { $order->update_status('completed', 'Printed gift card collected at the studio.'); }
            $notice .= 'Order #' . $order->get_order_number() . ' marked as collected.';
        } elseif ($card && in_array($walkin, ['cash', 'card', 'free'], true)) {
            $labels = ['cash' => 'Walk-in, paid cash', 'card' => 'Walk-in, paid by card', 'free' => 'Complimentary'];
            pbt_pgc_hand_over($card, $labels[$walkin]);
            $notice .= 'Card ' . $card->code . ' handed over and active.';
        } elseif ($card && $card->status === 'inactive' && $walkin === 'activate') {
            pbt_pgc_hand_over($card, 'Handed over (not recorded)');
            $notice .= 'Card ' . $card->code . ' is now active.';
        } elseif (!$notice) {
            $notice = 'Nothing was changed: choose an order or how it was paid.';
        }
        if (!empty($_POST['card_code'])) { $extra['card'] = pbt_pgc_clean_code(wp_unslash($_POST['card_code'])); }
    } elseif ($action === 'test_order' && PBT_PGC_TEST_ONLY) {
        $notice = pbt_pgc_create_test_order();
    } elseif ($action === 'test_cleanup' && PBT_PGC_TEST_ONLY) {
        $notice = pbt_pgc_test_cleanup();
    }
    wp_safe_redirect(pbt_pgc_admin_url(array_merge(['notice' => rawurlencode($notice)], $extra)));
    exit;
});

/* ------------------------------------------------------------------ admin: test helpers (test mode only) */

function pbt_pgc_create_test_order() {
    if (!PBT_PGC_TEST_ONLY || !function_exists('wc_create_order')) { return 'Test tools are off.'; }
    $product = wc_get_product(pbt_pgc_product_id());
    if (!$product) { return 'Gift card product not found.'; }
    add_filter('woocommerce_email_enabled_new_order', '__return_false', 99);
    add_filter('woocommerce_email_enabled_customer_processing_order', '__return_false', 99);
    $order = wc_create_order();
    $item_id = $order->add_product($product, 1, ['subtotal' => 50, 'total' => 50]);
    $item = $order->get_item($item_id);
    foreach (['_pbt_is_gift_card' => 'yes', '_pbt_gift_card_amount' => 50, '_pbt_gift_card_send_type' => 'self', 'Gift Card Amount' => '$50.00', 'Send Type' => 'Send to Myself',
              'Recipient Name' => 'Website Test', 'Recipient Email' => 'potterybytolu+gctest@gmail.com', 'Sender Name' => 'Website Test', 'Sender Email' => 'potterybytolu+gctest@gmail.com'] as $k => $v) {
        $item->add_meta_data($k, $v, true);
    }
    pbt_pgc_mark_item_printed($item);
    $item->save();
    $order->set_billing_first_name('Website');
    $order->set_billing_last_name('Test (please ignore)');
    $order->set_billing_email('potterybytolu+gctest@gmail.com');
    $order->set_payment_method_title('TEST - no payment');
    $order->update_meta_data('_pbt_pgc_test', 'yes');
    $order->calculate_totals(false);
    $order->set_status('processing', 'TEST order created by the printed gift card test tool (no payment).');
    $order->save();
    pbt_pgc_maybe_send_ready_email($order->get_id());
    return 'Test pickup order #' . $order->get_order_number() . ' created.';
}

function pbt_pgc_test_cleanup() {
    global $wpdb;
    if (!PBT_PGC_TEST_ONLY) { return 'Test tools are off.'; }
    $t = pbt_gc_table_name();
    $codes = $wpdb->get_col("SELECT code FROM {$t} WHERE send_type = 'printed' AND gift_message = 'TEST'");
    $coupons = $wpdb->prefix . 'amelia_coupons';
    foreach ($codes as $code) {
        $cid = $wpdb->get_var($wpdb->prepare("SELECT id FROM {$coupons} WHERE code = %s", $code));
        if ($cid) {
            foreach (['amelia_coupons_to_services', 'amelia_coupons_to_events', 'amelia_coupons_to_packages'] as $rel) {
                if ($wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $wpdb->prefix . $rel))) { $wpdb->delete($wpdb->prefix . $rel, ['couponId' => (int) $cid], ['%d']); }
            }
            $wpdb->delete($coupons, ['id' => (int) $cid], ['%d']);
        }
        $wpdb->delete($t, ['code' => $code], ['%s']);
    }
    $n = 0;
    foreach (wc_get_orders(['limit' => 50, 'status' => 'any', 'meta_query' => [['key' => '_pbt_pgc_test', 'value' => 'yes']]]) as $o) { $o->delete(true); $n++; }
    return count($codes) . ' test card(s) and ' . $n . ' test order(s) deleted.';
}

/* ------------------------------------------------------------------ admin: page */

function pbt_pgc_render_admin() {
    global $wpdb;
    if (!pbt_pgc_is_admin()) { wp_die('Only administrators can open this page.'); }
    if (!pbt_pgc_ready()) { echo '<div class="wrap"><h1>Printed Gift Cards</h1><p>The AnyBooking Gift Cards plugin and WooCommerce must be active.</p></div>'; return; }
    $t = pbt_gc_table_name();
    $notice = isset($_GET['notice']) ? sanitize_text_field(rawurldecode(wp_unslash($_GET['notice']))) : '';
    $nonce = wp_nonce_field('pbt_pgc_admin', '_wpnonce', true, false);
    $all = $wpdb->get_results("SELECT * FROM {$t} WHERE send_type = 'printed' ORDER BY id DESC LIMIT 2000");
    $stock = array_values(array_filter($all, 'pbt_pgc_card_in_stock'));
    echo '<div class="wrap pbt-pgc"><h1>Printed Gift Cards</h1>';
    echo '<style>.pbt-pgc .card{max-width:none;margin:14px 0;padding:16px 18px}.pbt-pgc h2{margin-top:0}.pbt-pgc table td,.pbt-pgc table th{vertical-align:middle}.pbt-pgc code{font-size:13px}.pbt-pgc .pbt-pgc-grid{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end}.pbt-pgc .pbt-pgc-grid label{display:flex;flex-direction:column;gap:4px}.pbt-pgc .pbt-pgc-tag{display:inline-block;padding:2px 8px;border-radius:10px;font-size:12px;background:#f0f0f1}.pbt-pgc .pbt-pgc-tag.ok{background:#d7f0dd}.pbt-pgc .pbt-pgc-tag.wait{background:#fcf0d0}.pbt-pgc .pbt-pgc-tag.off{background:#f6d6d6}</style>';
    if (PBT_PGC_TEST_ONLY) { echo '<div class="notice notice-warning pbt-pgc-msg"><p><b>Test mode:</b> only administrators see the "Printed gift card" choice at checkout. Customers see the gift card page as before.</p></div>'; }
    if ($notice) { echo '<div class="notice notice-success is-dismissible pbt-pgc-msg"><p>' . esc_html($notice) . '</p></div>'; }

    // Hand-over screen (opened by scanning a card's QR code).
    if (!empty($_GET['card'])) {
        $card = pbt_pgc_get_card('code', wp_unslash($_GET['card']));
        echo '<div class="card"><h2>Gift card ' . ($card ? '<code>' . esc_html($card->code) . '</code>' : '') . '</h2>';
        if (!$card) {
            echo '<p>This code is not a printed gift card.</p>';
        } else {
            $state = $card->status === 'inactive' ? '<span class="pbt-pgc-tag wait">Not activated yet</span>' : ($card->status === 'active' ? '<span class="pbt-pgc-tag ok">Active</span>' : '<span class="pbt-pgc-tag off">' . esc_html(ucfirst($card->status)) . '</span>');
            echo '<p style="font-size:16px"><b>' . esc_html(pbt_pgc_money($card->original_amount)) . '</b> card &middot; balance ' . esc_html(pbt_pgc_money($card->balance)) . ' &middot; ' . $state . '</p>';
            if (pbt_pgc_card_in_stock($card)) {
                $orders = array_filter(pbt_pgc_pickup_orders(false), function ($o) use ($card) {
                    foreach (pbt_pgc_order_printed_items($o) as $it) { if (abs((float) ($it->get_meta('_pbt_gift_card_amount', true) ?: $it->get_total()) - (float) $card->original_amount) < 0.001) { return true; } }
                    return false;
                });
                echo '<form method="post" style="display:flex;flex-direction:column;gap:12px;max-width:520px">' . $nonce . '<input type="hidden" name="pbt_pgc_action" value="handover"><input type="hidden" name="card_id" value="' . (int) $card->id . '"><input type="hidden" name="card_code" value="' . esc_attr($card->code) . '">';
                echo '<label style="display:flex;flex-direction:column;gap:6px"><b>Who is it for?</b><select name="order_id" style="font-size:16px;padding:8px"><option value="">Not an online order</option>';
                foreach ($orders as $o) { echo '<option value="' . (int) $o->get_id() . '">Pickup order #' . esc_html($o->get_order_number()) . ' - ' . esc_html(trim($o->get_billing_first_name() . ' ' . $o->get_billing_last_name())) . '</option>'; }
                echo '</select></label>';
                echo '<label style="display:flex;flex-direction:column;gap:6px"><b>If not an online order</b><select name="walkin" style="font-size:16px;padding:8px"><option value="cash">Walk-in, paid cash</option><option value="card">Walk-in, paid by card</option><option value="free">Complimentary</option>' . ($card->status === 'inactive' ? '<option value="activate">Just activate it</option>' : '') . '</select></label>';
                echo '<button class="button button-primary" style="font-size:18px;padding:10px 18px;height:auto">' . ($card->status === 'inactive' ? 'Activate and hand over' : 'Record hand over') . '</button></form>';
            } else {
                echo '<p>Handed over to: <b>' . esc_html($card->recipient_name ?: '-') . '</b></p>';
            }
        }
        echo '<p><a href="' . esc_url(pbt_pgc_admin_url()) . '">&larr; All printed cards</a></p></div></div>';
        return;
    }

    // Just created.
    if (!empty($_GET['new'])) {
        $new = array_filter(array_map('absint', explode(',', (string) wp_unslash($_GET['new']))));
        if ($new) { echo '<div class="card"><h2>New cards are ready to print</h2><p><a class="button button-primary button-hero" target="_blank" href="' . esc_url(pbt_pgc_print_link($new)) . '">Print these ' . count($new) . ' card(s)</a></p></div>'; }
    }

    // Pickup orders.
    $waiting = pbt_pgc_pickup_orders(false);
    echo '<div class="card"><h2>Waiting for pickup (' . count($waiting) . ')</h2>';
    if (!$waiting) { echo '<p>No printed gift card orders are waiting.</p>'; }
    else {
        echo '<table class="widefat striped"><thead><tr><th>Order</th><th>Date</th><th>Buyer</th><th>Amount</th><th>Card given</th><th></th></tr></thead><tbody>';
        foreach ($waiting as $o) {
            $items = pbt_pgc_order_printed_items($o); $it = reset($items);
            $amt = (float) ($it->get_meta('_pbt_gift_card_amount', true) ?: $it->get_total());
            echo '<tr><td><a href="' . esc_url($o->get_edit_order_url()) . '">#' . esc_html($o->get_order_number()) . '</a></td><td>' . esc_html(wc_format_datetime($o->get_date_created())) . '</td><td>' . esc_html(trim($o->get_billing_first_name() . ' ' . $o->get_billing_last_name())) . '<br><small>' . esc_html($o->get_billing_email()) . '</small></td><td>' . esc_html(pbt_pgc_money($amt)) . '</td>';
            echo '<td><form method="post" style="display:flex;gap:6px;align-items:center">' . $nonce . '<input type="hidden" name="pbt_pgc_action" value="collect"><input type="hidden" name="order_id" value="' . (int) $o->get_id() . '"><select name="card_id"><option value="">Not recorded</option>';
            foreach ($stock as $c) { if (abs((float) $c->original_amount - $amt) < 0.001) { echo '<option value="' . (int) $c->id . '">' . esc_html($c->code) . '</option>'; } }
            echo '</select><button class="button button-primary">Mark collected</button></form></td><td></td></tr>';
        }
        echo '</tbody></table>';
    }
    $done = array_slice(pbt_pgc_pickup_orders(true), 0, 10);
    if ($done) {
        echo '<p style="margin-top:12px"><b>Recently collected:</b> ';
        echo implode(' &middot; ', array_map(function ($o) { return '#' . esc_html($o->get_order_number()) . ' ' . esc_html(trim($o->get_billing_first_name())) . ($o->get_meta('_pbt_pgc_card_code', true) ? ' (' . esc_html($o->get_meta('_pbt_pgc_card_code', true)) . ')' : ''); }, $done));
        echo '</p>';
    }
    echo '</div>';

    // Create cards.
    echo '<div class="card"><h2>Create printed cards</h2><form method="post" class="pbt-pgc-grid">' . $nonce . '<input type="hidden" name="pbt_pgc_action" value="generate">';
    echo '<label>Amount<select name="amount">'; foreach (pbt_pgc_amounts() as $a) { echo '<option value="' . (int) $a . '">' . esc_html(pbt_pgc_money($a)) . '</option>'; } echo '</select></label>';
    echo '<label>How many<input type="number" name="qty" min="1" max="100" value="4" style="width:90px"></label>';
    if (PBT_PGC_TEST_ONLY) { echo '<label style="flex-direction:row;align-items:center;gap:6px"><input type="checkbox" name="test" value="1"> Test cards (deleted by the clean-up button)</label>'; }
    echo '<button class="button button-primary">Create cards</button></form>';
    echo '<p class="description">New cards are ' . (pbt_pgc_require_activation() ? '<b>inactive</b> until you scan them at handover.' : '<b>active straight away</b>, so keep printed cards somewhere safe.') . ' Cards never expire. Print on A4 at "Actual size / 100%", then cut into 4.</p></div>';

    // Stock.
    $counts = [];
    foreach (pbt_pgc_amounts() as $a) { $counts[$a] = ['stock' => 0, 'out' => 0, 'used' => 0, 'off' => 0]; }
    foreach ($all as $c) {
        $a = (int) round((float) $c->original_amount); if (!isset($counts[$a])) { continue; }
        if (in_array($c->status, ['disabled', 'trash', 'expired'], true)) { $counts[$a]['off']++; }
        elseif (pbt_pgc_card_in_stock($c)) { $counts[$a]['stock']++; }
        elseif ((float) $c->balance < (float) $c->original_amount) { $counts[$a]['used']++; }
        else { $counts[$a]['out']++; }
    }
    echo '<div class="card"><h2>Stock</h2><table class="widefat" style="max-width:640px"><thead><tr><th>Amount</th><th>In stock</th><th>Handed out</th><th>Used</th><th>Cancelled</th></tr></thead><tbody>';
    foreach ($counts as $a => $n) { echo '<tr><td><b>' . esc_html(pbt_pgc_money($a)) . '</b></td><td>' . (int) $n['stock'] . '</td><td>' . (int) $n['out'] . '</td><td>' . (int) $n['used'] . '</td><td>' . (int) $n['off'] . '</td></tr>'; }
    echo '</tbody></table>';
    $show_all = !empty($_GET['all']);
    $list = $show_all ? $all : $stock;
    echo '<p style="margin:14px 0 6px">' . ($show_all ? '<a href="' . esc_url(pbt_pgc_admin_url()) . '">Show cards in stock only</a>' : '<a href="' . esc_url(pbt_pgc_admin_url(['all' => 1])) . '">Show all printed cards</a>') . '</p>';
    if ($list) {
        echo '<form method="post" id="pbt-pgc-list">' . $nonce . '<input type="hidden" name="pbt_pgc_action" value="cancel">';
        echo '<p style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="button button-primary" id="pbt-pgc-print">Print selected</button> <button class="button" onclick="return confirm(\'Cancel the selected cards? They will stop working.\')">Cancel selected</button></p>';
        echo '<table class="widefat striped"><thead><tr><td class="check-column"><input type="checkbox" onclick="document.querySelectorAll(\'.pbt-pgc-cb\').forEach(function(b){b.checked=this.checked}.bind(this))"></td><th>Code</th><th>Amount</th><th>Balance</th><th>Status</th><th>Given to</th><th>Created</th></tr></thead><tbody>';
        foreach ($list as $c) {
            $st = $c->status === 'inactive' ? 'wait' : ($c->status === 'active' ? 'ok' : 'off');
            echo '<tr><th class="check-column"><input type="checkbox" class="pbt-pgc-cb" name="ids[]" value="' . (int) $c->id . '"></th><td><a href="' . esc_url(pbt_pgc_admin_url(['card' => $c->code])) . '"><code>' . esc_html($c->code) . '</code></a>' . ($c->gift_message === 'TEST' ? ' <span class="pbt-pgc-tag">test</span>' : '') . '</td><td>' . esc_html(pbt_pgc_money($c->original_amount)) . '</td><td>' . esc_html(pbt_pgc_money($c->balance)) . '</td><td><span class="pbt-pgc-tag ' . $st . '">' . esc_html($c->status === 'inactive' ? 'Not activated' : ucfirst($c->status)) . '</span></td><td>' . esc_html($c->recipient_name ?: ($c->status === 'disabled' ? '' : 'In stock')) . '</td><td>' . esc_html(mysql2date('M j, Y', $c->created_at)) . '</td></tr>';
        }
        echo '</tbody></table></form>';
        $base = pbt_pgc_print_link([]);
        echo '<script>document.getElementById("pbt-pgc-print").addEventListener("click",function(){var ids=[].map.call(document.querySelectorAll(".pbt-pgc-cb:checked"),function(b){return b.value});if(!ids.length){alert("Tick the cards to print first.");return}window.open(' . wp_json_encode($base) . '.replace(/([?&])ids=[^&]*/,"$1ids="+ids.join(",")),"_blank")});</script>';
    } else {
        echo '<p>No cards to show.</p>';
    }
    echo '</div>';

    // Settings.
    echo '<div class="card"><h2>Settings</h2><form method="post">' . $nonce . '<input type="hidden" name="pbt_pgc_action" value="settings">';
    echo '<label style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" name="require_activation" value="1" ' . checked(pbt_pgc_require_activation(), true, false) . '> <span><b>Cards must be activated at handover (scan the QR code)</b><br><span class="description">Off: cards work as soon as they are created. On: cards created from now on stay inactive until an administrator scans the card and taps Activate; if someone tries an inactive card, the studio gets an email with a one-tap link. Cards already created are not changed.</span></span></label>';
    echo '<p><button class="button button-primary">Save settings</button></p></form></div>';

    if (PBT_PGC_TEST_ONLY) {
        echo '<div class="card"><h2>Test tools (test mode only)</h2><form method="post" style="display:inline">' . $nonce . '<input type="hidden" name="pbt_pgc_action" value="test_order"><button class="button">Create a test pickup order ($50, no payment)</button></form> ';
        echo '<form method="post" style="display:inline">' . $nonce . '<input type="hidden" name="pbt_pgc_action" value="test_cleanup"><button class="button" onclick="return confirm(\'Delete all test cards and test orders?\')">Delete test cards and test orders</button></form></div>';
    }
    echo '</div>';
}

/* ------------------------------------------------------------------ print sheet: A4, 4 cards (each half of A5) */

function pbt_pgc_print_sheet($cards) {
    nocache_headers();
    header('Content-Type: text/html; charset=utf-8');
    $pages = array_chunk($cards, 4);
    ?><!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Gift cards to print</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Italiana&family=Playfair+Display:ital,wght@0,400;0,600;1,400&family=DM+Mono:wght@500&display=swap" rel="stylesheet">
<script src="https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js"></script>
<style>
@page{size:A4;margin:0}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;background:#e9e4de;font-family:'Playfair Display',Georgia,serif;color:#2C2520}
.bar{position:sticky;top:0;z-index:2;background:#2C2520;color:#fff;padding:12px 16px;display:flex;gap:14px;align-items:center;flex-wrap:wrap;font-family:system-ui,sans-serif;font-size:14px}
.bar button{font-size:16px;padding:8px 18px;background:#C1714F;color:#fff;border:0;border-radius:4px;cursor:pointer}
.sheet{width:210mm;height:297mm;margin:10mm auto;background:#fff;position:relative;display:grid;grid-template-columns:105mm 105mm;grid-template-rows:148.5mm 148.5mm;overflow:hidden;page-break-after:always;break-after:page}
.sheet:last-child{page-break-after:auto;break-after:auto}
.cut-v{position:absolute;left:105mm;top:0;height:297mm;border-left:0.2mm dashed #9C8F86}
.cut-h{position:absolute;top:148.5mm;left:0;width:210mm;border-top:0.2mm dashed #9C8F86}
.slot{padding:8mm}
.card{height:100%;border:0.3mm solid #C1714F;border-radius:1.6mm;background:#FAF5EF;padding:5.5mm 5.5mm 4mm;display:flex;flex-direction:column;gap:2.8mm}
.top{display:flex;justify-content:space-between;align-items:center}
.brand{font-family:'Italiana',serif;font-size:14.5pt;letter-spacing:.04em}
.where{font-size:6.5pt;letter-spacing:.18em;text-transform:uppercase;color:#8A4B30}
.rule{height:0.25mm;background:#E3D3C5}
.eyebrow{font-size:8.5pt;letter-spacing:.2em;text-transform:uppercase;color:#8A4B30}
.title{font-family:'Italiana',serif;font-size:27pt;line-height:1.05}
.amt{display:flex;align-items:baseline;gap:2.5mm}
.amt b{font-family:'Italiana',serif;font-weight:400;font-size:42pt;line-height:1;color:#A95F40}
.amt i{font-size:10pt;color:#5C4D44}
.desc{font-size:9.5pt;line-height:1.4;color:#4A3D35}
.codebox{display:flex;gap:3.5mm;align-items:center;background:#fff;border:0.25mm solid #E3D3C5;border-radius:1mm;padding:2.5mm}
.qr{width:23mm;height:23mm;flex-shrink:0}
.qr canvas{display:none!important}.qr img{width:23mm!important;height:23mm!important;display:block}
.codelbl{font-size:6.5pt;letter-spacing:.16em;text-transform:uppercase;color:#6B5B52}
.code{font-family:'DM Mono',monospace;font-size:12.5pt;letter-spacing:.04em;margin-top:1mm;white-space:nowrap}
.how{font-size:9.5pt;line-height:1.45;color:#4A3D35}
.foot{margin-top:auto;border-top:0.25mm solid #E3D3C5;padding-top:2.6mm;font-size:7.6pt;line-height:1.5;color:#5C4D44}
@media print{body{background:#fff}.bar{display:none}.sheet{margin:0}}
</style></head><body>
<div class="bar"><button onclick="window.print()">Print</button><span><?php echo (int) count($cards); ?> card(s) on <?php echo (int) count($pages); ?> A4 sheet(s). In the print window choose <b>A4</b>, <b>Actual size / 100%</b> (not "Fit to page"), margins <b>None</b>, and turn on <b>Background graphics</b>. Then cut on the dashed lines.</span></div>
<?php foreach ($pages as $page) : ?>
<div class="sheet"><span class="cut-v"></span><span class="cut-h"></span>
<?php foreach ($page as $c) : ?>
<div class="slot"><div class="card">
<div class="top"><div class="brand">Pottery by Tolu</div><div class="where">Studio &middot; Winnipeg</div></div>
<div class="rule"></div>
<div><div class="eyebrow">A gift for you</div><div class="title">Gift Card</div></div>
<div class="amt"><b><?php echo esc_html(pbt_pgc_money($c->original_amount)); ?></b><i>never expires</i></div>
<div class="desc">For pottery classes, workshops and studio time.</div>
<div class="codebox"><div class="qr" data-qr="<?php echo esc_attr(home_url('/?pbt_card=' . rawurlencode($c->code))); ?>"></div><div><div class="codelbl">Gift card code</div><div class="code"><?php echo esc_html($c->code); ?></div></div></div>
<div class="how">To use it, book at <b>potterybytolu.com</b> and enter this code at checkout.</div>
<div class="foot">Any issue with your card? Contact us:<br>tolu@potterybytolu.com &middot; potterybytolu@gmail.com<br>+1 (204) 506 0437<br><?php echo esc_html(pbt_pgc_address()); ?></div>
</div></div>
<?php endforeach; ?>
</div>
<?php endforeach; ?>
<?php if (!$cards) : ?><p style="text-align:center;font-family:system-ui">No cards selected.</p><?php endif; ?>
<script>
document.querySelectorAll('.qr').forEach(function (el) {
  if (window.QRCode) { new QRCode(el, { text: el.getAttribute('data-qr'), width: 256, height: 256, correctLevel: QRCode.CorrectLevel.M }); }
  else { el.textContent = 'QR'; }
});
</script>
</body></html><?php
}
