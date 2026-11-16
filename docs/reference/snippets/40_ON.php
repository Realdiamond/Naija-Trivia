// Amelia Employee shortcode
function get_amelia_instructors_by_acf() {
    global $wpdb;

    // 1. Get the ACF fields from the current WordPress page/post
    $service_id = get_field('amelia_service_id');
    $category_id = get_field('amelia_category_id');

    // 2. Define Amelia's database tables
    $users_table = $wpdb->prefix . 'amelia_users';
    $prov_to_serv_table = $wpdb->prefix . 'amelia_providers_to_services';
    $services_table = $wpdb->prefix . 'amelia_services';

    $employees = array();

    // 3. Logic to query employees
    if ( !empty($service_id) ) {
        $query = $wpdb->prepare("
            SELECT u.* 
            FROM $users_table u
            INNER JOIN $prov_to_serv_table ps ON u.id = ps.userId
            WHERE ps.serviceId = %d AND u.type = 'provider'
        ", $service_id);
        $employees = $wpdb->get_results($query);

    } elseif ( !empty($category_id) ) {
        $query = $wpdb->prepare("
            SELECT DISTINCT u.* 
            FROM $users_table u
            INNER JOIN $prov_to_serv_table ps ON u.id = ps.userId
            INNER JOIN $services_table s ON ps.serviceId = s.id
            WHERE s.categoryId = %d AND u.type = 'provider'
        ", $category_id);
        $employees = $wpdb->get_results($query);
    }

    if ( empty($employees) ) {
        return '';
    }

    ob_start();
    
    echo '<div class="amelia-instructor-list">';
    
    foreach ( $employees as $emp ) {
        $name    = esc_html($emp->firstName . ' ' . $emp->lastName);
        $bio     = wp_kses_post($emp->description);
        $picture = !empty($emp->pictureFullPath) ? esc_url($emp->pictureFullPath) : 'https://via.placeholder.com/150';

        // 🎯 IDs of employees whose names should NOT be shown
        $hidden_name_ids = array(1, 5, 6, 29); 
        
        ?>
        <div class="instructor-row" style="margin-bottom: 10px; clear: both; overflow: hidden;">
            
            <!-- Floated Image -->
            <img src="<?php echo $picture; ?>" alt="<?php echo $name; ?>" style="float: left; width: 140px; height: 140px; border-radius: 50%; object-fit: cover; margin: 0 25px 3px 0;">
            
            <!-- Check if this employee's ID is NOT in the hidden list before showing the name -->
            <?php if ( !in_array( (int)$emp->id, $hidden_name_ids, true ) ): ?>
                <h3 style="margin: 0 0 10px 0; font-size: 24px; color: #333; padding-top: 5px;"><?php echo $name; ?></h3>
            <?php endif; ?>
            
            <!-- Bio (Will just move up gracefully if there is no name above it) -->
            <?php if (!empty($bio)): ?>
                <div style="font-size: 16px; color: #444; line-height: 1.6;">
                    <?php echo $bio; ?>
                </div>
            <?php endif; ?>

            <!-- The dynamically generated Book Now Button -->
            <div style="clear: both; padding-top: 20px;">
                <?php echo do_shortcode('[ameliabooking trigger=popup employee=' . $emp->id . ']'); ?>
            </div>
            
        </div>
        <?php
    }
    
    echo '</div>';
    
    return ob_get_clean();
}

add_shortcode('display_acf_amelia_instructors', 'get_amelia_instructors_by_acf');
