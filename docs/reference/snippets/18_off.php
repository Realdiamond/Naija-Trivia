// Backend PHP → forces the amount to stay deposit or full

/**
 * Amelia Deposit / Full Payment Backend Enforcement
 * Works for services, events, payment links, and package purchase flow.
 */

if (!defined('ABSPATH')) {
	exit;
}

if (!defined('DEB_AMELIA_DEPOSIT_PERCENT')) {
	define('DEB_AMELIA_DEPOSIT_PERCENT', 40);
}

function deb_amelia_get_pay_choice() {
	if (empty($_COOKIE['amelia_pay_choice'])) {
		return 'deposit';
	}

	$choice = sanitize_text_field(wp_unslash($_COOKIE['amelia_pay_choice']));

	return $choice === 'full' ? 'full' : 'deposit';
}

function deb_amelia_log($label, $data = null) {
	if (!defined('WP_DEBUG') || !WP_DEBUG) {
		return;
	}

	$message = '[DEB Amelia Deposit] ' . $label;

	if ($data !== null) {
		if (is_array($data) || is_object($data)) {
			$message .= ' => ' . wp_json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
		} else {
			$message .= ' => ' . $data;
		}
	}

	error_log($message);
}

function deb_amelia_money($amount) {
	return round((float) $amount, 2);
}

function deb_amelia_deposit_amount($full_price) {
	return deb_amelia_money(deb_amelia_money($full_price) * (DEB_AMELIA_DEPOSIT_PERCENT / 100));
}

function deb_amelia_array_get($array, $path, $default = null) {
	$value = $array;

	foreach ($path as $segment) {
		if (!is_array($value) || !array_key_exists($segment, $value)) {
			return $default;
		}

		$value = $value[$segment];
	}

	return $value;
}

function deb_amelia_collect_numeric_prices($data, &$candidates = []) {
	if (!is_array($data)) {
		return;
	}

	$price_keys = [
		'price',
		'total',
		'amount',
		'bookingPrice',
		'totalPrice',
		'aggregatedPrice',
		'paymentAmount',
		'packagePrice',
		'calculatedPrice',
		'finalPrice',
		'basePrice',
		'fullPrice',
	];

	foreach ($data as $key => $value) {
		if (in_array($key, $price_keys, true) && is_numeric($value) && (float) $value > 0) {
			$candidates[] = (float) $value;
		}

		if (is_array($value)) {
			deb_amelia_collect_numeric_prices($value, $candidates);
		}
	}
}

function deb_amelia_extract_full_price($booking, $fallback_price = 0) {
	$candidates = [];

	if (is_numeric($fallback_price) && (float) $fallback_price > 0) {
		$candidates[] = (float) $fallback_price;
	}

	if (is_array($booking)) {
		deb_amelia_collect_numeric_prices($booking, $candidates);

		$nested_paths = [
			['appointment', 'price'],
			['appointment', 'total'],
			['appointment', 'bookingPrice'],
			['appointment', 'aggregatedPrice'],

			['service', 'price'],
			['event', 'price'],

			['package', 'price'],
			['package', 'total'],
			['package', 'amount'],
			['package', 'calculatedPrice'],
			['package', 'packagePrice'],
			['package', 'totalPrice'],

			['packageCustomer', 'price'],
			['packageCustomer', 'total'],
			['packageCustomer', 'amount'],
			['packageCustomer', 'packagePrice'],
			['packageCustomer', 'totalPrice'],

			['payment', 'amount'],
			['payment', 'price'],
			['payment', 'total'],

			['reservation', 'price'],
			['reservation', 'amount'],
			['reservation', 'total'],
		];

		foreach ($nested_paths as $path) {
			$value = deb_amelia_array_get($booking, $path);

			if (is_numeric($value) && (float) $value > 0) {
				$candidates[] = (float) $value;
			}
		}

		$qty = 1;

		foreach (['persons', 'tickets', 'quantity', 'bookingsCount', 'personsCount'] as $qty_key) {
			if (isset($booking[$qty_key]) && is_numeric($booking[$qty_key]) && (float) $booking[$qty_key] > 0) {
				$qty = (float) $booking[$qty_key];
				break;
			}
		}

		$unit_paths = [
			['service', 'price'],
			['event', 'price'],
			['package', 'price'],
			['appointment', 'price'],
		];

		foreach ($unit_paths as $unit_path) {
			$unit_price = deb_amelia_array_get($booking, $unit_path);

			if (is_numeric($unit_price) && (float) $unit_price > 0) {
				$candidates[] = (float) $unit_price * $qty;
			}
		}
	}

	$candidates = array_filter($candidates, function ($value) {
		return is_numeric($value) && (float) $value > 0;
	});

	if (empty($candidates)) {
		return 0.0;
	}

	return deb_amelia_money(max($candidates));
}

function deb_amelia_expected_amount($booking, $fallback_price = 0) {
	$choice     = deb_amelia_get_pay_choice();
	$full_price = deb_amelia_extract_full_price($booking, $fallback_price);

	if ($choice === 'full') {
		return $full_price;
	}

	return deb_amelia_deposit_amount($full_price);
}

function deb_amelia_stamp_payment_choice($data) {
	$choice = deb_amelia_get_pay_choice();

	if (!is_array($data)) {
		return $data;
	}

	$data['deb_pay_choice'] = $choice;
	$data['deb_deposit_percent'] = DEB_AMELIA_DEPOSIT_PERCENT;

	$full = deb_amelia_extract_full_price($data, 0);

	if ($full > 0) {
		$data['deb_full_amount'] = $full;
		$data['deb_expected_pay_now'] = $choice === 'full'
			? $full
			: deb_amelia_deposit_amount($full);
		$data['deb_remaining_amount'] = $choice === 'full'
			? 0
			: deb_amelia_money($full - $data['deb_expected_pay_now']);
	}

	return $data;
}

/**
 * Services / Events / Normal bookings.
 */
add_filter('amelia_modify_payment_amount', function ($price, $booking) {
	$choice   = deb_amelia_get_pay_choice();
	$full     = deb_amelia_extract_full_price($booking, $price);
	$expected = deb_amelia_expected_amount($booking, $price);

	deb_amelia_log('modify_payment_amount.choice', $choice);
	deb_amelia_log('modify_payment_amount.original_price', $price);
	deb_amelia_log('modify_payment_amount.full_price', $full);
	deb_amelia_log('modify_payment_amount.expected', $expected);
	deb_amelia_log('modify_payment_amount.booking', $booking);

	if ($full <= 0) {
		return $price;
	}

	return $expected;
}, 999, 2);

add_filter('amelia_before_payment', function ($paymentData, $amount) {
	$choice = deb_amelia_get_pay_choice();

	deb_amelia_log('before_payment.choice', $choice);
	deb_amelia_log('before_payment.amount', $amount);
	deb_amelia_log('before_payment.paymentData', $paymentData);

	if (is_array($paymentData)) {
		$paymentData = deb_amelia_stamp_payment_choice($paymentData);

		if (isset($paymentData['meta']) && is_array($paymentData['meta'])) {
			$paymentData['meta']['deb_pay_choice'] = $choice;
			$paymentData['meta']['deb_deposit_percent'] = DEB_AMELIA_DEPOSIT_PERCENT;
		}

		if (isset($paymentData['description']) && is_string($paymentData['description'])) {
			$paymentData['description'] .= ' | Pay choice: ' . $choice;
		}
	}

	$full_price = deb_amelia_extract_full_price(is_array($paymentData) ? $paymentData : [], $amount);

	if ($full_price > 0) {
		$expected = $choice === 'full'
			? $full_price
			: deb_amelia_deposit_amount($full_price);

		if (abs(deb_amelia_money($amount) - deb_amelia_money($expected)) > 0.01) {
			deb_amelia_log('before_payment.blocked_mismatch', [
				'choice'   => $choice,
				'amount'   => $amount,
				'expected' => $expected,
				'full'     => $full_price,
			]);

			if (class_exists('\AmeliaBooking\Domain\Common\Exceptions\CustomException')) {
				throw new \AmeliaBooking\Domain\Common\Exceptions\CustomException(
					'Payment validation failed. Please refresh the booking form and try again.'
				);
			}
		}
	}

	return $paymentData;
}, 999, 2);

add_filter('amelia_before_booking_added_filter', function ($appointment) {
	deb_amelia_log('before_booking_added.choice', deb_amelia_get_pay_choice());
	deb_amelia_log('before_booking_added.payload', $appointment);

	return deb_amelia_stamp_payment_choice($appointment);
}, 999, 1);

/**
 * Package purchase flow.
 * This is the important new part.
 */
add_filter('amelia_before_package_customer_added_filter', function ($packageCustomer) {
	$choice = deb_amelia_get_pay_choice();

	deb_amelia_log('before_package_customer_added.choice', $choice);
	deb_amelia_log('before_package_customer_added.payload_before', $packageCustomer);

	if (is_array($packageCustomer)) {
		$packageCustomer = deb_amelia_stamp_payment_choice($packageCustomer);
	}

	deb_amelia_log('before_package_customer_added.payload_after', $packageCustomer);

	return $packageCustomer;
}, 999, 1);

add_action('amelia_before_package_customer_added', function ($packageCustomer) {
	deb_amelia_log('action.before_package_customer_added.choice', deb_amelia_get_pay_choice());
	deb_amelia_log('action.before_package_customer_added.payload', $packageCustomer);
}, 10, 1);

add_action('amelia_after_package_booked_frontend', function ($packageCustomer) {
	deb_amelia_log('action.after_package_booked_frontend.choice', deb_amelia_get_pay_choice());
	deb_amelia_log('action.after_package_booked_frontend.payload', $packageCustomer);
}, 10, 1);

/**
 * Payment links.
 */
add_filter('amelia_payment_link_amount', function ($amount, $data) {
	$choice = deb_amelia_get_pay_choice();
	$full   = deb_amelia_extract_full_price(is_array($data) ? $data : [], $amount);

	if ($full <= 0) {
		return $amount;
	}

	$expected = $choice === 'full'
		? $full
		: deb_amelia_deposit_amount($full);

	deb_amelia_log('payment_link_amount.choice', $choice);
	deb_amelia_log('payment_link_amount.original', $amount);
	deb_amelia_log('payment_link_amount.full', $full);
	deb_amelia_log('payment_link_amount.expected', $expected);
	deb_amelia_log('payment_link_amount.data', $data);

	return $expected;
}, 999, 2);

add_filter('amelia_before_payment_processed_filter', function ($paymentData, $reservation) {
	deb_amelia_log('before_payment_processed.paymentData_before', $paymentData);
	deb_amelia_log('before_payment_processed.reservation', $reservation);

	if (is_array($paymentData)) {
		$paymentData = deb_amelia_stamp_payment_choice($paymentData);
	}

	deb_amelia_log('before_payment_processed.paymentData_after', $paymentData);

	return $paymentData;
}, 999, 2);

/**
 * Extra logs.
 */
add_action('amelia_before_booking_added', function ($appointment) {
	deb_amelia_log('action.before_booking_added.choice', deb_amelia_get_pay_choice());
	deb_amelia_log('action.before_booking_added.payload', $appointment);
}, 10, 1);