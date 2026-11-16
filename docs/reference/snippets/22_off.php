// code on frontend
/**
 * PBT Gift Card Purchase Form
 * Product ID: 4116
 *
 * Delivery date has been removed completely.
 * Supports homepage amount flow:
 * /gift-cards/?amount=50
 */

function pbt_gift_card_product_id() {
    return 4116;
}

function pbt_gift_card_brand_name() {
    return 'Potterybytolu Studios';
}

/**
 * Get valid amount from URL query.
 */
function pbt_gift_card_get_url_amount() {
    $amount = isset($_GET['amount']) ? round((float) $_GET['amount'], 2) : 0;

    if ($amount < 25 || $amount > 1000) {
        return 0;
    }

    return $amount;
}

/**
 * Format amount for display.
 */
function pbt_gift_card_format_amount($amount) {
    $amount = round((float) $amount, 2);

    if (floor($amount) == $amount) {
        return '$' . number_format($amount, 0);
    }

    return '$' . number_format($amount, 2);
}

/**
 * Shortcode: [pbt_gift_card_checkout]
 */
add_shortcode('pbt_gift_card_checkout', function () {
    if (function_exists('wp_enqueue_script')) {
        wp_enqueue_script('wc-checkout');
        wp_enqueue_script('wc-country-select');
        wp_enqueue_script('wc-address-i18n');
    }

    $brand = pbt_gift_card_brand_name();

    /**
     * Homepage flow:
     * If /gift-cards/?amount=50 exists, preselect that amount
     * and skip the amount selection step.
     */
    $url_amount = pbt_gift_card_get_url_amount();
    $initial_amount = $url_amount > 0 ? $url_amount : 50;
    $initial_amount_text = pbt_gift_card_format_amount($initial_amount);
    $skip_amount_step = $url_amount > 0;

    ob_start();
    ?>

    <section
        id="pbt-gift-card-section"
        class="pbt-gc-wrap"
        data-initial-amount="<?php echo esc_attr($initial_amount); ?>"
        data-skip-amount-step="<?php echo $skip_amount_step ? 'yes' : 'no'; ?>"
    >
        <div class="pbt-gc-grid">

            <div class="pbt-gc-left">
                <div class="pbt-gc-card">
                    <div class="pbt-gc-card-top">
                        <span class="pbt-gc-chip"></span>
                        <span class="pbt-gc-brand"><?php echo esc_html($brand); ?></span>
                    </div>
                    <div class="pbt-gc-card-bottom">
                        <div id="pbtGcCardValue" class="pbt-gc-card-value">
                            <?php echo esc_html($initial_amount_text); ?>
                        </div>
                        <div class="pbt-gc-card-sub">Experience Gift Card</div>
                    </div>
                </div>

                <div class="pbt-gc-trust">
                    <div>✦<br><span>Expires after 1 year</span></div>
                    <div>◈<br><span>Any class or workshop</span></div>
                    <div>⬡<br><span>Instant delivery</span></div>
                </div>
            </div>

            <div class="pbt-gc-right">

                <!-- STEP 1: AMOUNT -->
                <div
                    id="pbtGcAmountStep"
                    class="pbt-gc-step-panel <?php echo $skip_amount_step ? '' : 'visible'; ?>"
                >
                    <div class="pbt-gc-label">Choose Amount</div>
                    <h2 class="pbt-gc-title">Select a <em>Gift Value</em></h2>
                    <p class="pbt-gc-sub">
                        Pick a preset amount or enter a custom value. Gift cards can be used toward any experience at <?php echo esc_html($brand); ?>.
                    </p>

                    <div class="pbt-gc-amounts">
                        <button type="button" class="pbt-gc-amt <?php echo (float) $initial_amount === 50.0 ? 'active' : ''; ?>" data-amount="50">$50</button>
                        <button type="button" class="pbt-gc-amt <?php echo (float) $initial_amount === 75.0 ? 'active' : ''; ?>" data-amount="75">$75</button>
                        <button type="button" class="pbt-gc-amt <?php echo (float) $initial_amount === 100.0 ? 'active' : ''; ?>" data-amount="100">$100</button>
                        <button type="button" class="pbt-gc-amt <?php echo (float) $initial_amount === 150.0 ? 'active' : ''; ?>" data-amount="150">$150</button>
                        <button type="button" class="pbt-gc-amt <?php echo (float) $initial_amount === 200.0 ? 'active' : ''; ?>" data-amount="200">$200</button>
                        <button type="button" class="pbt-gc-amt pbt-gc-custom-btn <?php echo !in_array((float) $initial_amount, [50.0, 75.0, 100.0, 150.0, 200.0], true) ? 'active' : ''; ?>">
                            Custom $
                        </button>
                    </div>

                    <div id="pbtGcCustomWrap" class="pbt-gc-custom-wrap">
                        <input
                            type="number"
                            id="pbtGcCustomInput"
                            placeholder="Enter custom amount"
                            min="25"
                            max="1000"
                            value="<?php echo !in_array((float) $initial_amount, [50.0, 75.0, 100.0, 150.0, 200.0], true) ? esc_attr($initial_amount) : ''; ?>"
                        >
                        <button type="button" id="pbtGcCustomApply">Apply</button>
                    </div>
                </div>

                <!-- STEP 2: WHO + DETAILS -->
                <div
                    id="pbtGcWhoStep"
                    class="pbt-gc-step-panel <?php echo $skip_amount_step ? 'visible' : ''; ?>"
                >
                    <div class="pbt-gc-simple-heading">
                        <h2>
                            <span id="pbtGcSelectedTitle"><?php echo esc_html($initial_amount_text); ?></span> Gift Card
                        </h2>
                        <p>For use at <?php echo esc_html($brand); ?></p>
                    </div>

                    <div id="pbtGcWhoWrap" class="pbt-gc-who-wrap visible">
                        <div class="pbt-gc-tabs">
                            <button type="button" class="pbt-gc-tab" data-tab="other">
                                🎁 <span><strong>Send to Someone Else</strong><small>Enter their details</small></span>
                            </button>
                            <button type="button" class="pbt-gc-tab" data-tab="self">
                                👤 <span><strong>Send to Myself</strong><small>I'll use it myself</small></span>
                            </button>
                        </div>
                    </div>
                </div>

                <!-- STEP 3: DETAILS FORM -->
                <form id="pbtGiftCardForm" class="pbt-gc-form">
                    <input type="hidden" name="amount" id="pbtGcAmount" value="<?php echo esc_attr($initial_amount); ?>">
                    <input type="hidden" name="send_type" id="pbtGcSendType" value="">

                    <div id="pbtGcOtherFields" class="pbt-gc-fields">
                        <div class="pbt-gc-label">Recipient Details</div>

                        <div class="pbt-gc-row">
                            <div>
                                <label>Recipient Name</label>
                                <input type="text" id="pbtRecipientName" name="recipient_name" placeholder="Who is this gift for?">
                            </div>
                            <div>
                                <label>Recipient Email</label>
                                <input type="email" id="pbtRecipientEmail" name="recipient_email" placeholder="their@email.com">
                            </div>
                        </div>

                        <div class="pbt-gc-label">Your Details</div>

                        <div class="pbt-gc-row">
                            <div>
                                <label>Your Name</label>
                                <input type="text" id="pbtSenderName" name="sender_name" placeholder="Your name">
                            </div>
                            <div>
                                <label>Your Email</label>
                                <input type="email" id="pbtSenderEmail" name="sender_email" placeholder="your@email.com">
                            </div>
                        </div>

                        <label>Personal Message <span>(optional)</span></label>
                        <textarea id="pbtGiftMessage" name="gift_message" placeholder="Write a personal note to include with the gift card..."></textarea>
                    </div>

                    <div id="pbtGcSelfFields" class="pbt-gc-fields">
                        <div class="pbt-gc-label">Your Details</div>

                        <div class="pbt-gc-row">
                            <div>
                                <label>Your Name</label>
                                <input type="text" id="pbtSelfName" name="self_name" placeholder="Your name">
                            </div>
                            <div>
                                <label>Your Email</label>
                                <input type="email" id="pbtSelfEmail" name="self_email" placeholder="your@email.com">
                            </div>
                        </div>
                    </div>

                    <div id="pbtGcSummary" class="pbt-gc-summary">
                        <div>
                            <span>Gift Card Value</span>
                            <strong id="pbtGcSummaryValue"><?php echo esc_html($initial_amount_text); ?>.00</strong>
                        </div>
                        <div>
                            <span>Total</span>
                            <strong id="pbtGcSummaryTotal"><?php echo esc_html($initial_amount_text); ?>.00</strong>
                        </div>
                    </div>

                    <button type="submit" id="pbtGcPayBtn" class="pbt-gc-pay-btn">
                        Pay Now →
                    </button>

                    <p id="pbtGcNotice" class="pbt-gc-notice"></p>
                </form>

                <!-- STEP 4: CHECKOUT - IMPORTANT: OUTSIDE FORM -->
                <div id="pbtGcInlineCheckout" class="pbt-gc-inline-checkout">
                    <?php echo do_shortcode('[woocommerce_checkout]'); ?>
                </div>

            </div>
        </div>
    </section>

    <?php
    return ob_get_clean();
});