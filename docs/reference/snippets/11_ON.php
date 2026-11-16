// Booking Shortcode button for Amelia Package
function pbt_custom_session_modal_shortcode($atts) {
    // 1. Process attributes
    $atts = shortcode_atts(array(
        'morning_id' => '',
        'evening_id' => '',
        'button_text' => 'Book Now →',
    ), $atts);

    $morning_id = intval($atts['morning_id']);
    $evening_id = intval($atts['evening_id']);
    $button_text = sanitize_text_field($atts['button_text']);

    if (empty($morning_id) && empty($evening_id)) {
        return '';
    }

    // 2. Generate unique IDs to prevent conflicts
    $unique_id = wp_rand(1000, 9999);
    $modal_id = 'pbt-modal-' . $unique_id;
    $morning_trigger = 'trigger-morning-' . $unique_id;
    $evening_trigger = 'trigger-evening-' . $unique_id;

    // 3. Start Output Buffering
    ob_start();
    ?>
    
    <!-- 1. THE MAIN "BOOK NOW" BUTTON ON YOUR PAGE -->
    <a href="#" class="pbt-primary-btn" onclick="document.getElementById('<?php echo $modal_id; ?>').style.display='flex'; return false;">
        <?php echo esc_html($button_text); ?>
    </a>

    <!-- 2. THE CUSTOM POPUP MODAL -->
    <div id="<?php echo $modal_id; ?>" class="pbt-custom-modal-overlay" style="display: none;">
        
        <!-- Dark Background Overlay -->
        <div class="pbt-modal-bg" onclick="document.getElementById('<?php echo $modal_id; ?>').style.display='none';"></div>
        
        <!-- The White Box -->
        <div class="pbt-modal-content">
            
            <!-- Close Button (X) -->
            <button class="pbt-close-btn" onclick="document.getElementById('<?php echo $modal_id; ?>').style.display='none';">&times;</button>
            
            <h3 class="pbt-modal-heading">Choose Your Session</h3>
            
            <div class="pbt-modal-buttons">
                
                <!-- MORNING BUTTON -->
                <?php if (!empty($morning_id)): ?>
                    <a href="#" id="<?php echo $morning_trigger; ?>" class="pbt-session-btn" onclick="document.getElementById('<?php echo $modal_id; ?>').style.display='none';">
                        Morning Session
                    </a>
                    <div style="display:none;">
                        <?php echo do_shortcode('[ameliacatalogbooking package="' . $morning_id . '" trigger="' . $morning_trigger . '" trigger_type="id" in_dialog="1"]'); ?>
                    </div>
                <?php endif; ?>

                <!-- EVENING BUTTON -->
                <?php if (!empty($evening_id)): ?>
                    <a href="#" id="<?php echo $evening_trigger; ?>" class="pbt-session-btn" onclick="document.getElementById('<?php echo $modal_id; ?>').style.display='none';">
                        Evening Session
                    </a>
                    <div style="display:none;">
                        <?php echo do_shortcode('[ameliacatalogbooking package="' . $evening_id . '" trigger="' . $evening_trigger . '" trigger_type="id" in_dialog="1"]'); ?>
                    </div>
                <?php endif; ?>

            </div>
        </div>
    </div>

    <!-- 3. JAVASCRIPT: Moves the modal OUT of Elementor -->
    <script>
    document.addEventListener("DOMContentLoaded", function() {
        var modal = document.getElementById("<?php echo $modal_id; ?>");
        if (modal) {
            document.body.appendChild(modal); 
        }
    });
    </script>

    <!-- 4. CUSTOM CSS -->
    <style>
        .pbt-primary-btn {
            display: inline-flex; align-items: center; justify-content: center;
            padding: 0 34px; font-size: 13px; font-weight: 600; letter-spacing: 1px;
            text-transform: uppercase; text-decoration: none !important; height: 45px;
            border-radius: 4px; background-color: #C1714F; color: #ffffff !important;
            transition: all 0.3s ease;
        }
        .pbt-primary-btn:hover {
            background-color: #A85A3A; transform: translateY(-2px); color: #ffffff !important;
        }

        .pbt-custom-modal-overlay {
            position: fixed; top: 0; left: 0; right: 0; bottom: 0;
            z-index: 999999; align-items: center; justify-content: center;
        }

        .pbt-modal-bg {
            position: absolute; top: 0; left: 0; right: 0; bottom: 0;
            background: rgba(0, 0, 0, 0.75); cursor: pointer;
        }

        .pbt-modal-content {
            position: relative; 
            width: 90%; 
            max-width: 500px; /* INCREASED WIDTH FROM 360px TO 500px */
            background: #ffffff; padding: 35px 30px; border-radius: 12px;
            box-shadow: 0 15px 40px rgba(0,0,0,0.25); text-align: center; z-index: 10;
        }

        .pbt-close-btn {
            position: absolute; top: 15px; right: 15px;
            background: #f0f0f0; border: none; width: 32px; height: 32px;
            border-radius: 50%; font-size: 20px; line-height: 1; color: #333;
            cursor: pointer; display: flex; align-items: center; justify-content: center;
            transition: 0.2s;
        }
        .pbt-close-btn:hover { background: #e0e0e0; }

        .pbt-modal-heading {
            margin: 0 0 25px 0; font-size: 22px; color: #333; font-family: inherit;
        }

        .pbt-session-btn {
            display: block; width: 100%; 
            padding: 15px 20px; /* Thinner padding */
            margin-bottom: 14px;
            background-color: #C1714F; color: #ffffff !important;
            text-decoration: none !important; font-size: 16px; font-weight: 500;
            line-height: 1.2 !important; /* LOCKED LINE HEIGHT SO THE THEME CANNOT STRETCH IT */
            border-radius: 6px; transition: all 0.2s ease; box-sizing: border-box;
            font-family: inherit;
        }
        .pbt-session-btn:last-child { margin-bottom: 0; }
        
        .pbt-session-btn:hover {
            background-color: #A85A3A !important; color: #ffffff !important; 
            transform: translateY(-2px); box-shadow: 0 6px 15px rgba(193, 113, 79, 0.3);
        }
    </style>

    <?php
    return ob_get_clean();
}

add_shortcode('pbt_choose_session', 'pbt_custom_session_modal_shortcode');
