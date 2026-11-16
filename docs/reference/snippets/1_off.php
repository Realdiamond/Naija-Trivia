// Make upload filenames lowercase
add_filter( 'sanitize_file_name', 'mb_strtolower' );