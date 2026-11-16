// Pottery Services Full
add_action('wp_footer', 'custom_amelia_full_class_checker');

function custom_amelia_full_class_checker() {

    global $wpdb;

    // Amelia DB tables
    $appointments_table = $wpdb->prefix . 'amelia_appointments';
    $bookings_table     = $wpdb->prefix . 'amelia_customer_bookings';

    // Service IDs
    $services = [
        1 => 'beginner-full',
        2 => 'experience-full'
    ];

    $full_classes = [];

    foreach ($services as $service_id => $class_name) {

        // Get latest appointment for this service
        $appointment = $wpdb->get_row("
            SELECT id, bookingsLimit
            FROM $appointments_table
            WHERE serviceId = $service_id
            AND status = 'approved'
            ORDER BY bookingStart DESC
            LIMIT 1
        ");

        if (!$appointment) {
            continue;
        }

        // Count approved bookings
        $booked = $wpdb->get_var("
            SELECT COUNT(*)
            FROM $bookings_table
            WHERE appointmentId = {$appointment->id}
            AND status = 'approved'
        ");

        // Check if full
        if ($booked >= $appointment->bookingsLimit) {
            $full_classes[] = $class_name;
        }
    }

    ?>
    
    <script id="n8ab7j">
    document.addEventListener('DOMContentLoaded', function() {

        const fullClasses = <?php echo json_encode($full_classes); ?>;

        fullClasses.forEach(function(className) {

            document.querySelectorAll('.' + className).forEach(function(el) {
                el.style.display = 'block';
            });

        });

    });
    </script>

    <?php
}