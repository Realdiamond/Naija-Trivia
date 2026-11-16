// Events page Shortcode for booking button
/**
 * Dynamic Amelia event booking
 * Repeater: event_sessions
 * Subfields: session_label, session_event_id
 * Button class in Elementor: book-event-trigger
 */

/* -----------------------------
 * 1) SHORTCODE
 * ----------------------------- */
add_shortcode('dynamic_event_booking', function () {
    $post_id = get_the_ID();

    if (!$post_id || !function_exists('have_rows')) {
        return '';
    }

    if (!have_rows('event_sessions', $post_id)) {
        return '';
    }

    $sessions = [];

    while (have_rows('event_sessions', $post_id)) {
        the_row();

        $label = get_sub_field('session_label');
        $id    = get_sub_field('session_event_id');

        if (!empty($id)) {
            $sessions[] = [
                'label' => $label ? $label : 'Book Session',
                'id'    => (int) $id,
            ];
        }
    }

    $uid = 'deb_' . $post_id;

    ob_start();
    ?>
    <div class="deb-wrapper"
         id="<?php echo esc_attr($uid); ?>"
         data-sessions="<?php echo esc_attr(wp_json_encode($sessions)); ?>">

        <?php foreach ($sessions as $index => $session): ?>
            <?php
            echo do_shortcode(sprintf(
                '[ameliaeventslistbooking event=%d recurring=1 trigger="%s-trigger-%d" trigger_type="id" in_dialog=1]',
                (int) $session['id'],
                $uid,
                (int) $index
            ));
            ?>

            <button
                type="button"
                id="<?php echo esc_attr($uid); ?>-trigger-<?php echo (int) $index; ?>"
                style="display:none !important;">
            </button>
        <?php endforeach; ?>
    </div>
    <?php
    return ob_get_clean();
});


/* -----------------------------
 * 2) PRINT JS IN FOOTER
 * ----------------------------- */
add_action('wp_footer', function () {
    if (!is_singular()) {
        return;
    }
    ?>
    <script>
    (function () {
      function getWrapper() {
        return document.querySelector('.deb-wrapper');
      }

      function parseSessions(wrapper) {
        if (!wrapper) return [];
        try {
          return JSON.parse(wrapper.getAttribute('data-sessions') || '[]');
        } catch (e) {
          return [];
        }
      }

      function closeModal(modal) {
        if (!modal) return;
        modal.classList.remove('open');
        modal.setAttribute('aria-hidden', 'true');
        document.documentElement.classList.remove('deb-modal-open');
        document.body.classList.remove('deb-modal-open');
      }

      function openModal(modal) {
        if (!modal) return;
        modal.classList.add('open');
        modal.setAttribute('aria-hidden', 'false');
        document.documentElement.classList.add('deb-modal-open');
        document.body.classList.add('deb-modal-open');
      }

      function openSessionModal(uid, sessions) {
        let modal = document.getElementById(uid + '-modal');

        if (!modal) {
          modal = document.createElement('div');
          modal.id = uid + '-modal';
          modal.className = 'deb-modal';
          modal.setAttribute('aria-hidden', 'true');

          let html = `
            <div class="deb-backdrop" data-deb-close="1"></div>
            <div class="deb-dialog" role="dialog" aria-modal="true" aria-label="Choose a session">
              <button type="button" class="deb-close" data-deb-close="1" aria-label="Close modal">&times;</button>
              <h3 class="deb-title">Choose a session</h3>
              <div class="deb-list">
          `;

          sessions.forEach((s, i) => {
            html += `<button type="button" class="deb-session" data-session-index="${i}">${s.label}</button>`;
          });

          html += `
                <div class="deb-contact-option">
                  <p class="deb-contact-text">Prefer other days? Contact us to discuss events and activities for your preferred day.</p>
                  <a href="https://potterybytolu.com/contact/" class="deb-contact-btn">Contact us</a>
                </div>
              </div>
            </div>
          `;

          modal.innerHTML = html;
          document.body.appendChild(modal);

          modal.addEventListener('click', function (e) {
            if (e.target.closest('[data-deb-close]')) {
              closeModal(modal);
              return;
            }

            const sessionBtn = e.target.closest('.deb-session');
            if (sessionBtn) {
              const index = sessionBtn.getAttribute('data-session-index');
              closeModal(modal);

              const ameliaTrigger = document.getElementById(uid + '-trigger-' + index);
              if (ameliaTrigger) {
                ameliaTrigger.click();
              } else {
                console.warn('Amelia trigger not found:', uid + '-trigger-' + index);
              }
            }
          });

          document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape' && modal.classList.contains('open')) {
              closeModal(modal);
            }
          });
        }

        openModal(modal);
      }

      document.addEventListener('click', function (e) {
        const bookingBtn = e.target.closest('.book-event-trigger');
        if (!bookingBtn) return;

        const wrapper = getWrapper();
        if (!wrapper) {
          console.warn('deb-wrapper not found');
          return;
        }

        const sessions = parseSessions(wrapper);
        if (!sessions.length) {
          window.location.href = '/contact/';
          return;
        }

        e.preventDefault();

        if (sessions.length === 1) {
          const trigger = document.getElementById(wrapper.id + '-trigger-0');
          if (trigger) {
            trigger.click();
          } else {
            console.warn('Single session trigger not found:', wrapper.id + '-trigger-0');
          }
          return;
        }

        openSessionModal(wrapper.id, sessions);
      });
    })();
    </script>
    <?php
}, 99);


/* -----------------------------
 * 3) PRINT CSS IN HEAD
 * ----------------------------- */
add_action('wp_head', function () {
    if (!is_singular()) {
        return;
    }
    ?>
    <style>
      .deb-modal {
        position: fixed;
        inset: 0;
        display: none;
        z-index: 99999;
      }

      .deb-modal.open {
        display: flex;
        align-items: center;
        justify-content: center;
      }

      .deb-backdrop {
        position: absolute;
        inset: 0;
        background: rgba(0,0,0,0.6);
      }

      .deb-dialog {
        position: relative;
        width: min(92vw, 520px);
        background: #fff;
        padding: 36px 28px;
        border-radius: 18px;
        z-index: 2;
        font-family: "Times New Roman", Times, serif !important;
        box-shadow: 0 18px 40px rgba(0,0,0,0.18);
      }

      .deb-title,
      .deb-dialog h3 {
        margin: 0 0 24px;
        font-size: 24px;
        text-align: center;
        font-family: "Times New Roman", Times, serif !important;
        line-height: 1.2;
      }

      .deb-close {
        position: absolute;
        top: 12px;
        right: 18px;
        width: 44px;
        height: 44px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 26px;
        line-height: 1;
        border: none;
        border-radius: 8px;
        background: #c0744f;
        color: #fff;
        cursor: pointer;
        font-family: "Times New Roman", Times, serif !important;
      }

      .deb-list {
        display: grid;
        gap: 18px;
        margin-top: 10px;
      }

      .deb-session {
        min-height: 68px;
        padding: 14px 24px;
        font-size: 1.2rem;
        line-height: 1.35;
        font-weight: 500;
        letter-spacing: 0.2px;
        border: none;
        background: #c0744f;
        color: #fff;
        border-radius: 8px;
        display: flex;
        align-items: center;
        justify-content: center;
        text-align: center;
        cursor: pointer;
        font-family: "Times New Roman", Times, serif !important;
        transition: transform 0.2s ease, box-shadow 0.2s ease;
      }

      .deb-session:hover {
        transform: translateY(-2px);
        box-shadow: 0 6px 18px rgba(0,0,0,0.15);
      }

      .deb-contact-option {
        margin-top: 40px;
        text-align: center;
      }

      .deb-contact-text {
        margin: 0 0 10px;
        font-size: 18px;
        line-height: 1.4;
        color: #222;
        font-family: "Times New Roman", Times, serif !important;
      }

      .deb-contact-btn {
//         min-height: 68px;
        padding: 14px 24px;
        font-size: 1.2rem;
        line-height: 1.35 !important;
        font-weight: 500;
        letter-spacing: 0.2px;
        border: none;
        background: #c0744f;
        color: #fff !important;
        border-radius: 8px;
        display: flex;
        align-items: center;
        justify-content: center;
        text-align: center;
        text-decoration: none !important;
        cursor: pointer;
        font-family: "Times New Roman", Times, serif !important;
        transition: transform 0.2s ease, box-shadow 0.2s ease;
      }

      .deb-contact-btn:hover {
        transform: translateY(-2px);
        box-shadow: 0 6px 18px rgba(0,0,0,0.15);
        color: #fff !important;
      }

      html.deb-modal-open,
      body.deb-modal-open {
        overflow: hidden;
      }
    </style>
    <?php
}, 99);