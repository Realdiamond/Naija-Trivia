// Experience shortcode for switching gradient at hero sections
function pbt_experience_color_vars_shortcode() {
    if ( ! function_exists('get_field') ) {
        return '';
    }

    // Get ACF values
    $hero_start = get_field('hero_start');
    $hero_mid   = get_field('hero_mid');
    $hero_end   = get_field('hero_end');

    // Your fallback colors
    $fallback_start = '#1f1815';
    $fallback_mid   = '#4c3428';
    $fallback_end   = '#7e4c35';

    // If ANY is missing → use full fallback
    if ( empty($hero_start) || empty($hero_mid) || empty($hero_end) ) {
        $hero_start = $fallback_start;
        $hero_mid   = $fallback_mid;
        $hero_end   = $fallback_end;
    }

    return '<style>
        body{
            --hero-start:' . esc_attr($hero_start) . ';
            --hero-mid:' . esc_attr($hero_mid) . ';
            --hero-end:' . esc_attr($hero_end) . ';
            --clay:' . esc_attr($hero_end) . ';
            --terracotta:' . esc_attr($hero_mid) . ';
        }
    </style>';
}
add_shortcode('experience_color_vars', 'pbt_experience_color_vars_shortcode');