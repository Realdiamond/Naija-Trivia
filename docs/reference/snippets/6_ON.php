// Classes page Shortcode for booking button
/**
 * Amelia booking popup by category first, then service fallback
 *
 * ACF fields on the current post/page:
 * amelia_category_id
 * amelia_service_id
 *
 * Elementor button class:
 * book-service-trigger
 *
 * Shortcode:
 * [dynamic_service_category_booking]
 */

add_shortcode('dynamic_service_category_booking', function () {
    $post_id = get_the_ID();

    if (!$post_id) {
        return '';
    }

    $category_id = get_field('amelia_category_id', $post_id);
    $service_id  = get_field('amelia_service_id', $post_id);

    $category_id = !empty($category_id) ? (int) $category_id : 0;
    $service_id  = !empty($service_id) ? (int) $service_id : 0;

    if (!$category_id && !$service_id) {
        return '';
    }

    ob_start();

    if ($category_id) {
        echo do_shortcode(sprintf(
            '[ameliastepbooking category=%d trigger="book-service-trigger-%d" trigger_type="class" in_dialog=1 layout=2]',
            $category_id,
            $post_id
        ));
    } else {
        echo do_shortcode(sprintf(
            '[ameliastepbooking service=%d trigger="book-service-trigger-%d" trigger_type="class" in_dialog=1 layout=2]',
            $service_id,
            $post_id
        ));
    }
    ?>
    <script>
      document.addEventListener('DOMContentLoaded', function () {
        document.querySelectorAll('.book-service-trigger').forEach(function (btn) {
          btn.classList.add('book-service-trigger-<?php echo (int) $post_id; ?>');
        });
      });
    </script>
    <?php

    return ob_get_clean();
});