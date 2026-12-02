// Keep at most 10 saved revisions per page/post (added Dec 2 2026).
// Without a limit the home page collected 742 revisions and WordPress ran out of memory loading them on every save,
// so Elementor could not save it ("critical error"). Old revisions beyond 10 were deleted the same day (backup taken first).
add_filter('wp_revisions_to_keep', function ($num, $post) {
    return 10;
}, 10, 2);
