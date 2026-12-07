# Printed gift cards on the live WordPress site (Dec 5 2026)

Code Snippets → **PBT Printed Gift Cards** (snippet 47, copy: `snippet-47-printed-gift-cards.php`). It is an add-on to the
**AnyBooking Gift Cards** plugin (v1.1.1) and does not change the plugin's files. Switch the snippet off and the site is
exactly as before. A database backup was taken first (UpdraftPlus, Dec 5 15:12).

## What customers see
* Gift Cards page, amounts **$50, $100, $200** only: "How would you like your gift card?" → **E-gift card** (as before) or
  **Printed gift card** (collect at the studio, 1325 Markham Road, Unit 14). Other amounts ($75, $150, custom) don't show the choice.
* Printed: they only enter their own name and email; checkout shows "Delivery: Printed card - collect at the studio".
* After payment: no code is created or emailed. They get "Your gift card is ready to collect" (address, order number,
  both emails and the phone number). The thank-you page says "Your gift card: Printed card - ready to collect at the studio".

## For Tolu: Gift Cards → Printed Cards (administrators only)
1. **Create printed cards:** choose $50 / $100 / $200 and how many → **Create cards** → **Print these cards**.
2. **Print:** A4, *Actual size / 100%* (not "Fit to page"), margins *None*, *Background graphics* on. Cut on the dashed lines
   into 4 cards (each half of A5). Keep printed cards somewhere safe: they work straight away.
3. **Waiting for pickup:** online orders for printed cards. When the buyer collects, optionally pick which card you gave,
   then **Mark collected** (the order becomes Completed).
4. **Stock:** how many cards of each amount are in stock / handed out / used / cancelled. Tick cards to **Print selected**
   (reprint) or **Cancel selected** (a lost card: it stops working at once).
5. **Settings:** "Cards must be activated at handover (scan the QR code)" — **off** (cards work as soon as they are created).
   If switched on: new cards start inactive; at handover scan the card's QR code with your phone while signed in as an
   administrator and tap **Activate and hand over**; if someone tries an inactive card, potterybytolu@gmail.com gets an email
   with a one-tap link. (Customers who scan the QR code just land on the Classes page.)

## How it works (technical)
* Printed cards are rows in the plugin's table `pbt_gift_cards` with `send_type = printed`, codes `PBT-GIFT-XXXXXX`,
  no expiry, all services/events/packages; the plugin's own Amelia sync makes them Amelia coupons (checked: $50/$100/$200
  deduction, accepted by Amelia's coupon check; cancelled → hidden). Inactive = status `inactive`; cancelled = `disabled`.
* A printed order line gets `_pbt_gift_card_delivery = printed` plus `_pbt_generated_gift_card_code = PRINTED-CARD` and
  `_pbt_gift_card_email_sent = yes`, so the plugin never generates or emails an online code for it (also guarded on completion).
* Handover/collection is recorded on the card (recipient = buyer or "Walk-in, paid cash/card", order id) and in option `pbt_pgc_log`.
* Tested end to end before switching on (admin-only test mode, test cards and a no-payment test order, all deleted after);
  then checked as a visitor on desktop and phone up to the payment step (no payment made).

## Gift cards never expire (Dec 5 2026, owner's decision)
* The plugin setting Gift Cards → Settings → **Default Expiry (Days) was already 0** (never). Checked in Amelia: all 9 active
  online cards ($1,345) have **no** expiry. Only the Amelia package reward codes have one (Jan 29 2027, their own setting) — unchanged.
* The admin list showed today's date under "Expires" for cards with no expiry (`date_i18n(strtotime(null))` = now). Fixed in the
  plugin file `includes/class-pbt-gc-list-table.php` (one line, via the Plugin File Editor; it now shows **Never**). Copy of the
  file before: `anybooking-class-pbt-gc-list-table-before-2026-12-05.php`. **Port this line to the plugin's own source**, or a
  plugin update will bring the old line back.
* Purchase page: "Expires after 1 year" → **"Never expires"** (snippet 47, `do_shortcode_tag` filter; the plugin template is unchanged).
* The "Send to Someone Else / Send to Myself" buttons overlapped their text because a site-wide button style sets
  `line-height: 0`; fixed with CSS in snippet 47 scoped to `.pbt-gc-tab` on the gift card page.

## On the new site (Dec 7 2026)

The same feature is built into the new site (Finance → **Printed gift cards**, owner only), and the 36 cards printed
here on Dec 5 were copied over with the same codes, amounts and status — their QR codes (`/?pbt_card=CODE`) keep working
after the switch: a signed-in owner lands on that card in the admin, everyone else on the Classes page.
- Settings → **Gift cards**: the amounts offered online, the custom amount range, which amounts can be printed
  ($50/$100/$200 by default) and the activation switch (off by default; when on, new printed cards only work once
  activated in the admin).
- The card's wording (title, "never expires" line, contact lines…) and the checkout wording are edited in the visual
  editor: Website → Pages → **Printed gift card design**. The amount, QR code and code are filled in automatically.
