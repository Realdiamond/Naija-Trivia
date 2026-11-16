// backend PHP validation so invalid bookings for open studio
use AmeliaBooking\Domain\Common\Exceptions\CustomException;

/**
 * DEBUG LOGGER
 */
function deb_amelia_write_log($label, $data = null) {
    $file = WP_CONTENT_DIR . '/my-debug.log';

    $out  = "\n==============================\n";
    $out .= date('Y-m-d H:i:s') . " | " . $label . "\n";
    $out .= "==============================\n";

    if ($data !== null) {
        $out .= print_r($data, true) . "\n";
    }

    file_put_contents($file, $out, FILE_APPEND);
}

/**
 * CONFIG
 */
function deb_openstudio_target_package_ids() {
    return [2, 5];
}

function deb_openstudio_target_service_ids() {
    return [11]; // New merged Open Studio service
}

/**
 * SHELF EXPIRY HELPER
 */
function deb_openstudio_calculate_expiry($dateString) {
    $date = new DateTime($dateString);
    $date->modify('+3 days');
    return $date->format('Y-m-d');
}

/**
 * MAIN VALIDATION
 */
add_filter('amelia_before_booking_added_filter', function ($appointment) {

    if (empty($appointment['type']) || $appointment['type'] !== 'package') {
        return $appointment;
    }

    $packageId = (int) ($appointment['packageId'] ?? 0);

    if (!in_array($packageId, deb_openstudio_target_package_ids(), true)) {
        return $appointment;
    }

    if (empty($appointment['package']) || count($appointment['package']) < 1) {
        return $appointment;
    }

    $entries = $appointment['package'];

    $serviceIds = [];
    $dateRows = [];

    foreach ($entries as $entry) {
        $serviceId = (int) ($entry['serviceId'] ?? 0);
        $bookingStart = $entry['bookingStart'] ?? '';

        $serviceIds[] = $serviceId;

        if ($bookingStart) {
            $ts = strtotime($bookingStart);

            if ($ts !== false) {
                $dateRows[] = [
                    'timestamp' => $ts,
                    'date'      => date('Y-m-d', $ts),
                    'serviceId' => $serviceId,
                ];
            }
        }
    }

    /**
     * SERVICE LOCK
     * Both Practice and Create packages must now use the merged Open Studio service.
     */
    $allowedServiceIds = deb_openstudio_target_service_ids();

    foreach ($serviceIds as $sid) {
        if (!in_array($sid, $allowedServiceIds, true)) {
            throw new CustomException('This Open Studio package must use the Open Studio service.');
        }
    }

    /**
     * SORT DATES
     */
    usort($dateRows, fn($a, $b) => $a['timestamp'] <=> $b['timestamp']);

    /**
     * CALENDAR DAY VALIDATION
     */
    if (count($dateRows) >= 2) {
        $first  = $dateRows[0];
        $second = $dateRows[1];

        $firstDateObj  = new DateTime($first['date']);
        $secondDateObj = new DateTime($second['date']);

        if ($packageId === 2) {
            $windowDays = 9; // Practice
        } elseif ($packageId === 5) {
            $windowDays = 7; // Create
        } else {
            $windowDays = 7;
        }

        $lastAllowed = clone $firstDateObj;
        $lastAllowed->modify('+' . $windowDays . ' days');

        $firstClean  = $firstDateObj->format('Y-m-d');
        $secondClean = $secondDateObj->format('Y-m-d');
        $lastClean   = $lastAllowed->format('Y-m-d');

        if (
            $secondClean <= $firstClean ||
            $secondClean > $lastClean
        ) {
            throw new CustomException(
                'Second session must be within the allowed booking window.'
            );
        }
    }

    /**
     * SHELF LOGIC
     */
    $shelfStart = date('Y-m-d');

    if (count($dateRows) === 1) {
        $expiryDate = deb_openstudio_calculate_expiry($dateRows[0]['date']);
    } else {
        $expiryDate = deb_openstudio_calculate_expiry($dateRows[1]['date']);
    }

    /**
     * STORE FOR EMAIL + FUTURE USE
     */
    $appointment['customFields']['shelf_start']  = $shelfStart;
    $appointment['customFields']['shelf_expiry'] = $expiryDate;

    deb_amelia_write_log('SHELF FINAL', [
        'packageId'  => $packageId,
        'serviceIds' => $serviceIds,
        'start'      => $shelfStart,
        'expiry'     => $expiryDate,
    ]);

    return $appointment;

}, 10, 1);