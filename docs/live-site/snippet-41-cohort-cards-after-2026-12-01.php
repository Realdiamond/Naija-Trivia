// Register the shortcode [amelia_cohort_cards]
add_shortcode('amelia_cohort_cards', 'render_amelia_cohort_cards_shortcode');

// Register a debug shortcode [amelia_cohort_debug service_id=X date="10/09/2026" time="6:00 pm"]
// (admins only; provider_id is no longer needed)
add_shortcode('amelia_cohort_debug', 'render_amelia_cohort_debug_shortcode');

/**
 * If no appointment matches the exact start time, fall back to any appointment
 * for the same service on the same local DATE. Set to false to disable.
 */
if (!defined('AMELIA_COHORT_DATE_FALLBACK')) {
    define('AMELIA_COHORT_DATE_FALLBACK', true);
}

/**
 * Waiting list (added Dec 2026). When a class is full and its Amelia service has
 * "Show waiting list after booking is full" switched on (Amelia > Catalog > service > Pricing & duration),
 * the card shows a JOIN WAITING LIST button. It opens a popup with the WPForms form "Class waiting list"
 * (name, email, optional phone); the class name and start date fill its hidden "Class" field.
 * Entries: WPForms > Entries > Class waiting list (each one is also emailed to the studio).
 * While PBT_WAITLIST_TEST_ONLY is true, only a signed-in admin visiting the page with ?wl_test=1 sees it.
 */
if (!defined('PBT_WAITLIST_TEST_ONLY')) {
    define('PBT_WAITLIST_TEST_ONLY', false);
}
if (!defined('PBT_WAITLIST_FORM_ID')) {
    define('PBT_WAITLIST_FORM_ID', 4852);   // WPForms "Class waiting list"
}
if (!defined('PBT_WAITLIST_CLASS_FIELD')) {
    define('PBT_WAITLIST_CLASS_FIELD', 15); // its hidden "Class" field
}

function amelia_cohort_waitlist_enabled($service_id) {
    global $wpdb;
    $raw = $wpdb->get_var(
        $wpdb->prepare(
            "SELECT settings FROM {$wpdb->prefix}amelia_services WHERE id = %d LIMIT 1",
            absint($service_id)
        )
    );
    $settings = $raw ? json_decode($raw, true) : null;
    return is_array($settings) && !empty($settings['waitingList']['enabled']);
}


/**
 * Parse an ACF date value into a DateTime object.
 *
 * IMPORTANT: d/m/Y must come before m/d/Y because ACF date
 * fields in non-US locales return DD/MM/YYYY. If m/d/Y is
 * tried first, "10/09/2026" is misread as October 9 instead
 * of September 10 — causing every DB lookup to miss.
 */
function amelia_cohort_parse_date($date_value) {

    if (empty($date_value)) {
        return false;
    }

    $date_value = trim((string) $date_value);
    $timezone   = wp_timezone();

    $formats = array(
        'Y-m-d',   // 2026-09-10  (most unambiguous — try first)
        'd/m/Y',   // 10/09/2026  (DD/MM/YYYY — must be before m/d/Y)
        'd-m-Y',   // 10-09-2026
        'Y/m/d',   // 2026/09/10
        'F j, Y',  // September 10, 2026
        'j F Y',   // 10 September 2026
        'M j, Y',  // Sep 10, 2026
        'j M Y',   // 10 Sep 2026
        'm/d/Y',   // 09/10/2026  (MM/DD/YYYY — US format, last resort)
        'm-d-Y',   // 09-10-2026
    );

    foreach ($formats as $format) {
        $date   = DateTime::createFromFormat('!' . $format, $date_value, $timezone);
        $errors = DateTime::getLastErrors();
        if (
            $date instanceof DateTime &&
            ( $errors === false || ( $errors['warning_count'] === 0 && $errors['error_count'] === 0 ) )
        ) {
            return $date;
        }
    }

    try {
        return new DateTime($date_value, $timezone);
    } catch (Exception $e) {
        return false;
    }
}


/**
 * Generate the six weekly dates for a 6-week program.
 */
function amelia_cohort_get_six_week_dates($start_date) {

    $start = amelia_cohort_parse_date($start_date);

    if (!$start) {
        return array();
    }

    $dates = array();

    for ($week = 0; $week < 6; $week++) {
        $date = clone $start;
        if ($week > 0) {
            $date->modify('+' . ($week * 7) . ' days');
        }
        $dates[] = $date;
    }

    return $dates;
}


/**
 * Extract "YYYY-MM-DD" from an ACF date field.
 */
function amelia_cohort_get_date_string($date_value) {
    $date = amelia_cohort_parse_date($date_value);
    if (!$date) {
        return false;
    }
    return $date->format('Y-m-d');
}


/**
 * Extract "HH:MM" from an ACF time field.
 */
function amelia_cohort_get_time_string($time_value) {

    if (empty($time_value)) {
        return false;
    }

    $time_value = trim((string) $time_value);

    $time_formats = array(
        'H:i',    // 18:00
        'H:i:s',  // 18:00:00
        'g:i A',  // 6:00 PM
        'g:i a',  // 6:00 pm
        'h:i A',  // 06:00 PM
        'h:i a',  // 06:00 pm
        'g A',    // 6 PM
        'g a',    // 6 pm
        'H',      // 18
    );

    $parsed = false;

    foreach ($time_formats as $format) {
        $t      = DateTime::createFromFormat('!' . $format, $time_value, wp_timezone());
        $errors = DateTime::getLastErrors();
        if (
            $t instanceof DateTime &&
            ( $errors === false || ( $errors['warning_count'] === 0 && $errors['error_count'] === 0 ) )
        ) {
            $parsed = $t;
            break;
        }
    }

    if (!$parsed) {
        try {
            $parsed = new DateTime($time_value, wp_timezone());
        } catch (Exception $e) {
            return false;
        }
    }

    return $parsed->format('H:i'); // always 24h "HH:MM"
}


/**
 * Convert a local date + time string to UTC.
 *
 * Amelia stores appointment times in UTC (per its time zone docs), so the
 * local class time must be converted before comparing with the database.
 *
 * Returns array( 'date' => 'YYYY-MM-DD', 'time' => 'HH:MM' ) or false.
 */
function amelia_cohort_local_to_utc($date_string, $time_string) {

    if (!$date_string || !$time_string) {
        return false;
    }

    $local_datetime = DateTime::createFromFormat(
        'Y-m-d H:i',
        $date_string . ' ' . $time_string,
        wp_timezone()
    );

    if (!$local_datetime) {
        return false;
    }

    $utc_datetime = clone $local_datetime;
    $utc_datetime->setTimezone(new DateTimeZone('UTC'));

    return array(
        'date' => $utc_datetime->format('Y-m-d'),
        'time' => $utc_datetime->format('H:i'),
    );
}


/**
 * Explicitly look up the slot in the Amelia tables and return full details.
 *
 * How it works (no provider filter, no string matching on time):
 *   1. Read maxCapacity for the service from amelia_services.
 *   2. Convert the ACF local date/time to a real timestamp.
 *   3. Pull every non-canceled / non-rejected appointment for that service
 *      within +/- 2 days of the target (amelia_appointments).
 *   4. Match by comparing real timestamps (bookingStart read as UTC).
 *        a) exact UTC match
 *        b) exact match if the DB value was stored as site-local time
 *        c) optional: same local date (AMELIA_COHORT_DATE_FALLBACK)
 *   5. Sum "persons" of active bookings (approved / pending / no-show)
 *      for the matched appointments (amelia_customer_bookings).
 *   6. remaining = maxCapacity - booked persons.
 *
 * Returns an array with keys:
 *   ok, reason, max_capacity, booked, remaining, method,
 *   appointment_ids, target_local, target_utc
 */
function amelia_cohort_get_slot_info($service_id, $start_date, $start_time) {

    global $wpdb;

    $info = array(
        'ok'              => false,
        'reason'          => '',
        'max_capacity'    => null,
        'booked'          => 0,
        'remaining'       => null,
        'method'          => 'none',
        'appointment_ids' => array(),
        'target_local'    => '',
        'target_utc'      => '',
    );

    $service_id = absint($service_id);

    if (!$service_id) {
        $info['reason'] = 'missing service id';
        return $info;
    }

    $services_table          = $wpdb->prefix . 'amelia_services';
    $appointments_table      = $wpdb->prefix . 'amelia_appointments';
    $customer_bookings_table = $wpdb->prefix . 'amelia_customer_bookings';

    // 1. maxCapacity
    $max_capacity = $wpdb->get_var(
        $wpdb->prepare(
            "SELECT maxCapacity FROM {$services_table} WHERE id = %d LIMIT 1",
            $service_id
        )
    );

    if ($max_capacity === null || $max_capacity === '' || (int) $max_capacity <= 0) {
        $info['reason'] = 'maxCapacity not found for service';
        return $info;
    }

    $max_capacity         = (int) $max_capacity;
    $info['max_capacity'] = $max_capacity;

    // 2. Target timestamp
    $date_string = amelia_cohort_get_date_string($start_date);
    $time_string = amelia_cohort_get_time_string($start_time);

    if (!$date_string || !$time_string) {
        $info['reason'] = 'could not parse ACF date/time';
        return $info;
    }

    $utc_tz      = new DateTimeZone('UTC');
    $local_tz    = wp_timezone();
    $local_dt    = DateTime::createFromFormat('Y-m-d H:i', $date_string . ' ' . $time_string, $local_tz);

    if (!$local_dt) {
        $info['reason'] = 'could not build target datetime';
        return $info;
    }

    $target_ts            = $local_dt->getTimestamp();
    $info['target_local'] = $local_dt->format('Y-m-d H:i');
    $info['target_utc']   = gmdate('Y-m-d H:i', $target_ts);

    // 3. Candidate appointments (service only, +/- 2 days, active statuses)
    $window_start = gmdate('Y-m-d H:i:s', $target_ts - (2 * DAY_IN_SECONDS));
    $window_end   = gmdate('Y-m-d H:i:s', $target_ts + (2 * DAY_IN_SECONDS));

    $appointments = $wpdb->get_results(
        $wpdb->prepare(
            "SELECT id, bookingStart, status
             FROM {$appointments_table}
             WHERE serviceId = %d
             AND   bookingStart BETWEEN %s AND %s
             AND   status NOT IN ('canceled', 'rejected')",
            $service_id,
            $window_start,
            $window_end
        )
    );

    // 4. Match by real timestamps
    $match_utc   = array();
    $match_local = array();
    $match_day   = array();

    if (!empty($appointments)) {
        foreach ($appointments as $appt) {

            // (a) DB value treated as UTC (what Amelia documents)
            $as_utc = DateTime::createFromFormat('Y-m-d H:i:s', $appt->bookingStart, $utc_tz);
            if ($as_utc) {
                if (abs($as_utc->getTimestamp() - $target_ts) < 60) {
                    $match_utc[] = (int) $appt->id;
                }
                $as_utc_in_local = clone $as_utc;
                $as_utc_in_local->setTimezone($local_tz);
                if ($as_utc_in_local->format('Y-m-d') === $date_string) {
                    $match_day[] = (int) $appt->id;
                }
            }

            // (b) DB value treated as site-local time (safety net)
            $as_local = DateTime::createFromFormat('Y-m-d H:i:s', $appt->bookingStart, $local_tz);
            if ($as_local && abs($as_local->getTimestamp() - $target_ts) < 60) {
                $match_local[] = (int) $appt->id;
            }
        }
    }

    $matched = array();

    if (!empty($match_utc)) {
        $matched        = $match_utc;
        $info['method'] = 'exact-utc';
    } elseif (!empty($match_local)) {
        $matched        = $match_local;
        $info['method'] = 'exact-local';
    } elseif (AMELIA_COHORT_DATE_FALLBACK && !empty($match_day)) {
        $matched        = $match_day;
        $info['method'] = 'same-date-fallback';
    } else {
        $info['method'] = 'no-appointment-found';
    }

    $info['appointment_ids'] = $matched;

    // 5. Sum booked persons for matched appointments
    $booked = 0;

    if (!empty($matched)) {
        $placeholders = implode(',', array_fill(0, count($matched), '%d'));
        $sql          = "SELECT COALESCE(SUM(persons), 0)
                         FROM {$customer_bookings_table}
                         WHERE appointmentId IN ({$placeholders})
                         AND   status IN ('approved', 'pending', 'no-show')";
        $booked       = (int) $wpdb->get_var($wpdb->prepare($sql, $matched));
    }

    // 6. Remaining
    $info['booked']    = $booked;
    $info['remaining'] = max(0, $max_capacity - $booked);
    $info['ok']        = true;

    return $info;
}


/**
 * Backwards-compatible wrapper. Returns integer (spots left) or null.
 * $provider_id is accepted but no longer used.
 */
function amelia_cohort_get_remaining_slots($service_id, $provider_id, $start_date, $start_time) {
    $info = amelia_cohort_get_slot_info($service_id, $start_date, $start_time);
    return $info['ok'] ? $info['remaining'] : null;
}


/**
 * Debug shortcode (admins only).
 * Usage: [amelia_cohort_debug service_id=5 date="10/09/2026" time="6:00 pm"]
 * REMOVE from the page once confirmed working.
 */
function render_amelia_cohort_debug_shortcode($atts) {

    if (!current_user_can('manage_options')) {
        return '';
    }

    $atts = shortcode_atts(array(
        'service_id'  => 0,
        'provider_id' => 0, // ignored, kept so old shortcodes don't break
        'date'        => '',
        'time'        => '',
    ), $atts);

    global $wpdb;

    $service_id = absint($atts['service_id']);
    $raw_date   = sanitize_text_field($atts['date']);
    $raw_time   = sanitize_text_field($atts['time']);

    $info = amelia_cohort_get_slot_info($service_id, $raw_date, $raw_time);

    $appointments_table      = $wpdb->prefix . 'amelia_appointments';
    $customer_bookings_table = $wpdb->prefix . 'amelia_customer_bookings';

    $appointments = $wpdb->get_results(
        $wpdb->prepare(
            "SELECT id, bookingStart, status, providerId
             FROM {$appointments_table}
             WHERE serviceId = %d
             ORDER BY bookingStart DESC
             LIMIT 25",
            $service_id
        )
    );

    $out  = '<div style="background:#f4f4f4;border:2px solid #C1714F;padding:20px;font-family:monospace;font-size:13px;margin:20px 0;">';
    $out .= '<strong style="font-size:15px;">🔍 Amelia Cohort Debug</strong><br><br>';
    $out .= '<b>Input:</b> service_id=' . $service_id . ', date="' . esc_html($raw_date) . '", time="' . esc_html($raw_time) . '"<br>';
    $out .= '<b>Target (site time):</b> ' . esc_html($info['target_local'] ?: 'n/a') . '<br>';
    $out .= '<b>Target (UTC):</b> ' . esc_html($info['target_utc'] ?: 'n/a') . '<br>';
    $out .= '<b>WP timezone:</b> ' . esc_html(wp_timezone_string()) . '<br>';
    $out .= '<b>maxCapacity:</b> ' . esc_html($info['max_capacity'] === null ? 'NULL' : $info['max_capacity']) . '<br>';
    $out .= '<b>Match method:</b> ' . esc_html($info['method']) . '<br>';
    $out .= '<b>Matched appointment IDs:</b> ' . esc_html(empty($info['appointment_ids']) ? 'none' : implode(', ', $info['appointment_ids'])) . '<br>';
    $out .= '<b>Booked persons:</b> ' . esc_html($info['booked']) . '<br>';
    $out .= '<b>Remaining:</b> ' . ($info['ok'] ? esc_html($info['remaining']) : 'NULL (' . esc_html($info['reason']) . ')') . '<br><br>';

    $out .= '<b>Latest appointments for service ' . $service_id . ' (all statuses):</b><br>';

    if (empty($appointments)) {
        $out .= '<span style="color:red;">⚠ NO APPOINTMENTS FOUND for this service ID. Check the service ID in ACF.</span><br>';
    } else {
        foreach ($appointments as $appt) {
            $is_match = in_array((int) $appt->id, $info['appointment_ids'], true);
            $out .= '<div style="margin:6px 0;padding:6px;background:' . ($is_match ? '#d4edda' : '#fff') . ';border:1px solid #ccc;">';
            $out .= '📅 Appointment ' . (int) $appt->id . ' | bookingStart (DB): ' . esc_html($appt->bookingStart);
            $out .= ' | status: ' . esc_html($appt->status) . ' | provider: ' . (int) $appt->providerId;
            $out .= $is_match ? ' ✅ <b>MATCHED</b>' : '';
            $out .= '<br>';

            $rows = $wpdb->get_results(
                $wpdb->prepare(
                    "SELECT id, status, persons FROM {$customer_bookings_table} WHERE appointmentId = %d",
                    $appt->id
                )
            );

            if (!empty($rows)) {
                foreach ($rows as $b) {
                    $out .= '&nbsp;&nbsp;&nbsp;↳ booking ' . (int) $b->id . ' | status=' . esc_html($b->status) . ' | persons=' . (int) $b->persons . '<br>';
                }
            } else {
                $out .= '&nbsp;&nbsp;&nbsp;↳ no customer bookings<br>';
            }
            $out .= '</div>';
        }
    }

    $out .= '</div>';

    return $out;
}


/**
 * Render the [amelia_cohort_cards] shortcode.
 *
 * Admins can append ?cohort_debug=1 to the page URL to see a small
 * diagnostic line on every card (matched appointments, booked, max).
 */
function render_amelia_cohort_cards_shortcode() {

    if (!function_exists('have_rows')) {
        return '<p>ACF is not active.</p>';
    }

    global $wpdb;

    $show_debug = current_user_can('manage_options') && isset($_GET['cohort_debug']);

    $output = '
    <style>
        .cohort-card { box-sizing: border-box; }
        .cohort-card-top { display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 16px; }
        .cohort-card-left { flex: 1; min-width: 0; }
        .cohort-card-title-row { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
        .cohort-card-title-row h4 { margin: 0; font-family: "Italiana", serif; font-size: 1.5rem; color: #2C2520; }
        .cohort-card-price { background: rgba(193,113,79,0.1); color: #C1714F; padding: 4px 10px; border-radius: 20px; font-size: 0.85rem; font-weight: 600; white-space: nowrap; }
        .cohort-card-specs { display: flex; flex-wrap: wrap; gap: 12px; font-size: 0.9rem; color: #6B5B52; }
        .cohort-card-specs span { display: flex; align-items: center; gap: 6px; }
        .cohort-six-week { margin-top: 18px; padding: 14px 16px; background: rgba(193,113,79,0.06); border-left: 3px solid #C1714F; border-radius: 4px; }
        .cohort-six-week-title { margin: 0 0 8px; color: #2C2520; font-size: 0.82rem; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; }
        .cohort-six-week-dates { display: flex; flex-direction: column; gap: 5px; margin: 0; padding: 0; list-style: none; }
        .cohort-six-week-dates li { font-size: 0.85rem; color: #6B5B52; }
        .cohort-short-info { margin: 10px 0 0; font-size: 0.9rem; color: #6B5B52; line-height: 1.5; }
        .cohort-availability { display: inline-flex; align-items: center; gap: 5px; color: #6B5B52; font-weight: 600; }
        .cohort-availability::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: #C1714F; display: inline-block; }
        .cohort-availability.is-low { color: #A95F40; }
        .cohort-availability.is-full { color: #8A817B; }
        .cohort-availability.is-full::before { background: #8A817B; }
        .cohort-book-btn { display: inline-flex; align-items: center; justify-content: center; line-height: 1; padding: 12px 24px; min-height: 42px; border-radius: 4px; background: #C1714F; color: #fff; font-size: 0.8rem; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; white-space: nowrap; border: 1px solid #C1714F; cursor: pointer; transition: background 0.2s, border-color 0.2s, color 0.2s; align-self: flex-start; }
        .cohort-book-btn:hover { background: #A95F40; border-color: #A95F40; }
        .cohort-book-btn.is-full { background: transparent; color: #8A817B; border: 1px solid rgba(44,37,32,0.25); cursor: not-allowed; pointer-events: none; opacity: 0.85; }
        .cohort-book-btn.is-full:hover { background: transparent; color: #8A817B; border-color: rgba(44,37,32,0.25); }
        .cohort-book-btn.cohort-waitlist-btn { background: #fff; color: #C1714F; border: 1px solid #C1714F; }
        .cohort-book-btn.cohort-waitlist-btn:hover { background: #C1714F; border-color: #C1714F; color: #fff; }
        .cohort-waitlist-note { margin: 10px 0 0; font-size: 0.9rem; color: #6B5B52; line-height: 1.5; }
        .pbt-wl-modal[hidden] { display: none !important; }
        .pbt-wl-modal { position: fixed; inset: 0; z-index: 99999; display: flex; align-items: center; justify-content: center; padding: 16px; }
        .pbt-wl-backdrop { position: absolute; inset: 0; background: rgba(44,37,32,0.55); }
        .pbt-wl-dialog { position: relative; background: #fff; border-radius: 6px; width: 100%; max-width: 520px; max-height: calc(100vh - 32px); overflow-y: auto; padding: 28px 24px 20px; box-shadow: 0 20px 60px rgba(0,0,0,0.25); border-top: 4px solid #C1714F; }
        .pbt-wl-dialog h3 { margin: 0 0 6px; font-family: "Italiana", serif; font-size: 1.6rem; color: #2C2520; }
        .pbt-wl-class { margin: 0 0 14px; font-size: 0.9rem; color: #6B5B52; line-height: 1.5; }
        .pbt-wl-dialog .pbt-wl-close { position: absolute; top: 6px; right: 8px; width: 44px; height: 44px; min-height: 0; padding: 0 !important; border: 0 !important; background: transparent !important; font-size: 30px !important; line-height: 1; color: #6B5B52 !important; cursor: pointer; box-shadow: none !important; }
        .pbt-wl-dialog .pbt-wl-close:hover { color: #C1714F !important; }
        #pbt-wl-modal .wpforms-submit { background: #C1714F !important; border-color: #C1714F !important; color: #fff !important; letter-spacing: 0.08em; text-transform: uppercase; font-size: 0.8rem !important; font-weight: 700; padding: 12px 24px !important; border-radius: 4px !important; }
        #pbt-wl-modal .wpforms-submit:hover { background: #A95F40 !important; border-color: #A95F40 !important; }
        body.pbt-wl-open { overflow: hidden; }
        .cohort-card-instructor { display: flex; gap: 16px; margin-top: 20px; padding-top: 20px; border-top: 1px solid rgba(44,37,32,0.08); align-items: center; }
        .cohort-debug-line { margin-top: 12px; padding: 8px 10px; background: #f4f4f4; border: 1px dashed #C1714F; font-family: monospace; font-size: 12px; color: #2C2520; word-break: break-word; }
        @media (max-width: 600px) {
            .cohort-card-top { flex-direction: column; }
            .cohort-book-btn { width: 100%; }
            .cohort-card-title-row h4 { font-size: 1.25rem; }
        }
    </style>
    <div class="classes-column">';

    $has_services = false;
    $waitlist_buttons = 0;

    // Rotating accent palette so consecutive cards are visually distinct.
    $cohort_card_palette = array(
        array('accent' => '#C1714F', 'tint' => 'rgba(193,113,79,0.10)'),  // terracotta (brand)
        array('accent' => '#7C8B6C', 'tint' => 'rgba(124,139,108,0.10)'), // sage green
        array('accent' => '#B98B3E', 'tint' => 'rgba(185,139,62,0.10)'),  // warm gold
        array('accent' => '#5F7A8C', 'tint' => 'rgba(95,122,140,0.10)'),  // dusty blue
        array('accent' => '#8C6B8A', 'tint' => 'rgba(140,107,138,0.10)'), // muted plum
    );
    $cohort_card_index = 0;

    if (have_rows('amelia_services_repeater')) {

        while (have_rows('amelia_services_repeater')) {

            the_row();

            $service_id       = get_sub_field('amelia_service_id');
            $start_date       = get_sub_field('start_date');
            $start_time       = get_sub_field('start_time');
            $six_week_program = (bool) get_sub_field('six_week_program');
            $short_info       = get_sub_field('short_info');

            if (!$service_id) {
                continue;
            }

            $services_table        = $wpdb->prefix . 'amelia_services';
            $categories_table      = $wpdb->prefix . 'amelia_categories';
            $providers_to_services = $wpdb->prefix . 'amelia_providers_to_services';
            $users_table           = $wpdb->prefix . 'amelia_users';

            // Instructor/details query. ORDER BY makes the chosen instructor
            // stable (lowest provider id) instead of arbitrary.
            $service = $wpdb->get_row(
                $wpdb->prepare(
                    "SELECT
                        s.name AS service_name,
                        s.price,
                        s.duration,
                        c.name AS category_name,
                        u.id AS provider_id,
                        u.firstName AS instructor_first,
                        u.lastName AS instructor_last,
                        u.pictureFullPath AS instructor_image,
                        u.description AS instructor_bio
                    FROM {$services_table} s
                    LEFT JOIN {$categories_table} c ON s.categoryId = c.id
                    LEFT JOIN {$providers_to_services} p2s ON s.id = p2s.serviceId
                    LEFT JOIN {$users_table} u ON p2s.userId = u.id AND u.type = 'provider'
                    WHERE s.id = %d AND s.status = 'visible'
                    ORDER BY (u.id IS NULL) ASC, u.id ASC
                    LIMIT 1",
                    $service_id
                )
            );

            if (!$service) {
                continue;
            }

            $has_services = true;

            $card_color = $cohort_card_palette[$cohort_card_index % count($cohort_card_palette)];
            $cohort_card_index++;

            $service_name  = esc_html($service->service_name);
            $category_name = esc_html(!empty($service->category_name) ? $service->category_name : 'Class');
            $price         = $service->price > 0 ? 'CA$' . number_format((float) $service->price, 2) : 'Free';

            $duration_seconds   = (int) $service->duration;
            $hours              = floor($duration_seconds / 3600);
            $minutes            = floor(($duration_seconds % 3600) / 60);
            $duration_formatted = trim(($hours > 0 ? $hours . 'h ' : '') . ($minutes > 0 ? $minutes . 'min' : ''));

            $instructor_name = trim(esc_html($service->instructor_first . ' ' . $service->instructor_last));
            if (empty($instructor_name)) { $instructor_name = 'Instructor TBA'; }

            $instructor_bio = esc_html(wp_strip_all_tags($service->instructor_bio));
            if (strlen($instructor_bio) > 120) { $instructor_bio = substr($instructor_bio, 0, 117) . '...'; }

            if (!empty($service->instructor_image)) {
                $avatar_html = '<img src="' . esc_url($service->instructor_image) . '" alt="' . esc_attr($instructor_name) . '" style="width:48px;height:48px;min-width:48px;border-radius:50%;object-fit:cover;">';
            } else {
                $initial     = !empty($instructor_name) ? strtoupper(substr($instructor_name, 0, 1)) : 'I';
                $avatar_html = '<div style="width:48px;height:48px;min-width:48px;border-radius:50%;background:#C1714F;color:#fff;display:flex;align-items:center;justify-content:center;font-weight:bold;font-size:1.2rem;">' . esc_html($initial) . '</div>';
            }

            $six_week_html = '';
            if ($six_week_program) {
                $six_week_dates = amelia_cohort_get_six_week_dates($start_date);
                if (!empty($six_week_dates)) {
                    $six_week_html = '<div class="cohort-six-week" style="background:' . esc_attr($card_color['tint']) . ';border-left-color:' . esc_attr($card_color['accent']) . ';"><p class="cohort-six-week-title">6-Week Program</p><ul class="cohort-six-week-dates">';
                    foreach ($six_week_dates as $i => $d) {
                        $six_week_html .= '<li>Week ' . ($i + 1) . ': ' . esc_html($d->format('M j')) . '</li>';
                    }
                    $six_week_html .= '</ul></div>';
                }
            }

            // Short info text — shown just under the 6-week program block.
            $short_info_html = '';
            if (!empty($short_info)) {
                $short_info_html = '<p class="cohort-short-info">' . nl2br(esc_html($short_info)) . '</p>';
            }

            // Explicit database lookup for remaining spots.
            $slot_info       = amelia_cohort_get_slot_info($service_id, $start_date, $start_time);
            $remaining_slots = $slot_info['ok'] ? $slot_info['remaining'] : null;

            $service_full      = false;
            $availability_html = '';

            if ($remaining_slots !== null) {
                if ($remaining_slots <= 0) {
                    $service_full      = true;
                    $availability_html = '<span class="cohort-availability is-full">SLOT FULL</span>';
                } else {
                    $spot_word          = $remaining_slots === 1 ? 'SPOT' : 'SPOTS';
                    $availability_class = $remaining_slots <= 3 ? 'cohort-availability is-low' : 'cohort-availability';
                    $availability_html  = '<span class="' . esc_attr($availability_class) . '">' . esc_html($remaining_slots) . ' ' . esc_html($spot_word) . ' LEFT</span>';
                }
            }

            // Full class with the waiting list switched on: offer the waiting list form instead of a dead button.
            $waitlist_open = false;
            if ($service_full && amelia_cohort_waitlist_enabled($service_id)) {
                $waitlist_open = !PBT_WAITLIST_TEST_ONLY || (current_user_can('manage_options') && isset($_GET['wl_test']));
            }
            if ($waitlist_open) {
                $short_info_html .= '<p class="cohort-waitlist-note">This class is full. Join the waiting list and we will email you if a spot opens.</p>';
            }

            // Admin-only diagnostic line (?cohort_debug=1)
            $debug_html = '';
            if ($show_debug) {
                $debug_html = '<div class="cohort-debug-line">'
                    . 'service=' . (int) $service_id
                    . ' | target=' . esc_html($slot_info['target_local']) . ' (UTC ' . esc_html($slot_info['target_utc']) . ')'
                    . ' | method=' . esc_html($slot_info['method'])
                    . ' | appts=' . esc_html(empty($slot_info['appointment_ids']) ? 'none' : implode(',', $slot_info['appointment_ids']))
                    . ' | booked=' . esc_html($slot_info['booked'])
                    . ' | max=' . esc_html($slot_info['max_capacity'] === null ? 'NULL' : $slot_info['max_capacity'])
                    . ' | remaining=' . esc_html($slot_info['ok'] ? $slot_info['remaining'] : 'NULL (' . $slot_info['reason'] . ')')
                    . '</div>';
            }

            $trigger_class          = 'amelia-btn-trigger-' . absint($service_id);
            $amelia_popup_shortcode = '';
            if (!$service_full) {
                $amelia_popup_shortcode = do_shortcode('[ameliabooking trigger="' . esc_attr($trigger_class) . '" trigger_type="class" in_dialog=1 service=' . (int) $service_id . ']');
            }

            if ($waitlist_open) {
                $waitlist_buttons++;
                $waitlist_label = wp_strip_all_tags($service->service_name) . ' - starts ' . trim(wp_strip_all_tags((string) $start_date) . ' ' . wp_strip_all_tags((string) $start_time));
                $button_html = '<button type="button" class="cohort-book-btn cohort-waitlist-btn" aria-haspopup="dialog" data-pbt-waitlist="' . esc_attr($waitlist_label) . '">JOIN WAITING LIST</button>';
            } else {
                $button_html = $service_full
                    ? '<button type="button" class="cohort-book-btn is-full" disabled aria-disabled="true">SLOT FULL</button>'
                    : '<button type="button" class="cohort-book-btn ' . esc_attr($trigger_class) . '">BOOK NOW</button>';
            }

            $output .= '
            <article class="cohort-card" style="border:1px solid rgba(44,37,32,0.12);border-radius:6px;background:#fff;margin-bottom:16px;border-left:4px solid ' . esc_attr($card_color['accent']) . ';padding:24px;transition:transform 0.25s ease;">
                <div class="cohort-card-top">
                    <div class="cohort-card-left">
                        <div class="cohort-card-title-row">
                            <h4>' . $service_name . '</h4>
                            <span class="cohort-card-price" style="background:' . esc_attr($card_color['tint']) . ';color:' . esc_attr($card_color['accent']) . ';">' . $price . '</span>
                        </div>
                        <div class="cohort-card-specs">
                            <span>
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="' . esc_attr($card_color['accent']) . '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>
                                ' . $category_name . '
                            </span>
                            <span>
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="' . esc_attr($card_color['accent']) . '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>
                                Starts: ' . esc_html($start_time) . ' - ' . esc_html($start_date) . '
                            </span>
                            <span>
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="' . esc_attr($card_color['accent']) . '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>
                                ' . esc_html($duration_formatted) . '
                            </span>';

            if (!empty($availability_html)) {
                $output .= '<span>' . $availability_html . '</span>';
            }

            $output .= '
                        </div>
                        ' . $six_week_html . '
                        ' . $short_info_html . '
                        ' . $debug_html . '
                    </div>
                    ' . $button_html . '
                </div>
                <div class="cohort-card-instructor">
                    ' . $avatar_html . '
                    <div>
                        <h5 style="margin:0 0 4px;font-size:1rem;color:#2C2520;">' . $instructor_name . '</h5>
                        <p style="margin:0;font-size:0.85rem;color:#6B5B52;line-height:1.4;">' . $instructor_bio . '</p>
                    </div>
                </div>
            </article>';

            if (!$service_full && !empty($amelia_popup_shortcode)) {
                $output .= $amelia_popup_shortcode;
            }
        }
    }

    if (!$has_services) {
        $output .= '<p>No scheduled classes available right now.</p>';
    }

    $output .= '</div>';

    if ($waitlist_buttons > 0 && PBT_WAITLIST_FORM_ID) {
        $form_id  = (int) PBT_WAITLIST_FORM_ID;
        $field_id = (int) PBT_WAITLIST_CLASS_FIELD;
        $output .= '
    <div class="pbt-wl-modal" id="pbt-wl-modal" hidden>
        <div class="pbt-wl-backdrop" data-pbt-wl-close></div>
        <div class="pbt-wl-dialog" role="dialog" aria-modal="true" aria-labelledby="pbt-wl-title">
            <button type="button" class="pbt-wl-close" data-pbt-wl-close aria-label="Close">&times;</button>
            <h3 id="pbt-wl-title">Join the waiting list</h3>
            <p class="pbt-wl-class" id="pbt-wl-class"></p>
            ' . do_shortcode('[wpforms id="' . $form_id . '" title="false" description="false"]') . '
        </div>
    </div>
    <script>
    (function () {
        var modal = document.getElementById("pbt-wl-modal");
        if (!modal) { return; }
        var classText = document.getElementById("pbt-wl-class");
        var lastButton = null;
        function hiddenField() { return document.getElementById("wpforms-' . $form_id . '-field_' . $field_id . '"); }
        function openModal(label) {
            if (label) {
                classText.textContent = label;
                var f = hiddenField(); if (f) { f.value = label; }
            }
            modal.hidden = false;
            document.body.classList.add("pbt-wl-open");
            var tel = modal.querySelector("input[type=tel]");
            if (tel && !tel.value) {
                var iti = null;
                if (window.intlTelInput && window.intlTelInput.getInstance) { iti = window.intlTelInput.getInstance(tel); }
                else if (window.intlTelInputGlobals) { iti = window.intlTelInputGlobals.getInstance(tel); }
                if (!iti && window.jQuery) { iti = window.jQuery(tel).data("plugin_intlTelInput"); }
                if (iti && iti.setCountry) { try { iti.setCountry("ca"); } catch (err) {} }
            }
            var first = modal.querySelector("input:not([type=hidden])");
            if (first) { setTimeout(function () { first.focus(); }, 50); }
        }
        function closeModal() {
            modal.hidden = true;
            document.body.classList.remove("pbt-wl-open");
            if (lastButton) { lastButton.focus(); }
        }
        document.addEventListener("click", function (e) {
            var btn = e.target.closest ? e.target.closest("[data-pbt-waitlist]") : null;
            if (btn) { e.preventDefault(); lastButton = btn; openModal(btn.getAttribute("data-pbt-waitlist")); return; }
            if (e.target.closest && e.target.closest("[data-pbt-wl-close]")) { closeModal(); }
        });
        document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !modal.hidden) { closeModal(); } });
        // After a full-page (non-AJAX) submit, show the thank-you message or the errors inside the popup.
        if (modal.querySelector(".wpforms-confirmation-container, .wpforms-confirmation-container-full, .wpforms-error")) { openModal(""); }
    })();
    </script>';
    }

    return $output;
}
