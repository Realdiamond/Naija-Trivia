// Register shortcode for ACF Repeater
/* Chips repeater shortcode */
function pbt_experience_chips_shortcode($atts) {
    if ( ! function_exists('have_rows') ) {
        return '';
    }

    $atts = shortcode_atts(array(
        'chip' => ''
    ), $atts);

    $target_chip = trim($atts['chip']);

    if ( ! have_rows('list_item') ) {
        return '';
    }

    $output = '';

    if ( empty($target_chip) ) {
        $output .= '<div class="panel-chips">';
    }

    $index = 1;

    while ( have_rows('list_item') ) {
        the_row();

        // Always get the value for THIS row only
        $chip_text = get_sub_field('chip_text');
        $chip_text = is_string($chip_text) ? trim($chip_text) : '';

        // Specific chip requested
        if ( ! empty($target_chip) ) {

            if ( (int) $target_chip === $index ) {

                return sprintf(
                    '<span class="chip chip-%d">%s</span>',
                    $index,
                    esc_html($chip_text)
                );
            }

        } else {

            // Output every position, even if empty
            $output .= sprintf(
                '<span class="chip chip-%d">%s</span>',
                $index,
                esc_html($chip_text)
            );
        }

        $index++;
    }

    if ( empty($target_chip) ) {
        $output .= '</div>';
        return $output;
    }

    return '';
}

add_shortcode('experience_chips', 'pbt_experience_chips_shortcode');


/* Services inclusion repeater shortcode */
function pbt_services_inclusion_shortcode() {
    if ( ! function_exists('have_rows') ) {
        return '';
    }

    if ( have_rows('services_inclusion') ) {
        $output = '<ul class="feature-list">';

        while ( have_rows('services_inclusion') ) {
            the_row();
            $item_text = get_sub_field('item_text');

            if ( ! empty($item_text) ) {
                $output .= '<li>' . esc_html($item_text) . '</li>';
            }
        }

        $output .= '</ul>';
        return $output;
    }

    return '';
}
add_shortcode('services_inclusion_list', 'pbt_services_inclusion_shortcode');