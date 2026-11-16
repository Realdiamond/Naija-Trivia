// PBT Gift Card: pay on standard checkout page
/**
 * Gift card purchases: send buyers to the standard checkout page.
 *
 * The AnyBooking Gift Cards plugin injects a checkout form into the Gift Cards
 * page. Square's card field cannot load in that injected form, so "Place order"
 * was submitted without card details and failed. This replaces the injected
 * form with a redirect to the normal checkout page, where Square works.
 *
 * To undo: deactivate this snippet.
 */
add_action( 'init', function () {
	if ( ! wp_doing_ajax() ) {
		return;
	}

	$action = isset( $_REQUEST['action'] ) ? sanitize_key( wp_unslash( $_REQUEST['action'] ) ) : '';

	if ( 'pbt_add_gift_card_to_cart' !== $action ) {
		return;
	}

	ob_start( function ( $output ) {
		$json = json_decode( $output, true );

		if ( ! is_array( $json ) || empty( $json['success'] ) || empty( $json['data']['checkout_url'] ) ) {
			return $output;
		}

		$url = esc_url( $json['data']['checkout_url'] );

		$json['data']['checkout_html'] =
			'<div class="pbt-gc-redirect" style="padding:24px;text-align:center;">'
			. '<p>Taking you to secure payment&hellip;</p>'
			. '<p><a class="button alt" href="' . $url . '">Continue to secure payment</a></p>'
			. '<img alt="" width="1" height="1" style="display:none;" data-url="' . $url . '"'
			. ' src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"'
			. ' onload="window.location.href=this.getAttribute(\'data-url\');">'
			. '</div>';

		$encoded = wp_json_encode( $json );

		return $encoded ? $encoded : $output;
	} );
}, 1 );

/**
 * Clear any leftover checkout error from an earlier failed attempt, so it
 * cannot block the next payment on the checkout page.
 */
$pbt_gc_clear_stale_notices = function () {
	if ( function_exists( 'WC' ) && WC()->session && function_exists( 'wc_clear_notices' ) ) {
		wc_clear_notices();
	}
};
add_action( 'wp_ajax_pbt_add_gift_card_to_cart', $pbt_gc_clear_stale_notices, 1 );
add_action( 'wp_ajax_nopriv_pbt_add_gift_card_to_cart', $pbt_gc_clear_stale_notices, 1 );
