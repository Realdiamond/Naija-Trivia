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

## Not changed (to decide later)
* Online gift cards still get a 365-day expiry and the Gift Cards page says "Expires after 1 year", while the thank-you
  page says "Gift cards never expire" and the owner says they never expire.
* The plugin's "Send to Someone Else / Send to Myself" buttons overlap their own text (existing styling).
