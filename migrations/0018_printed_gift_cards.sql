-- Printed gift cards (Dec 2026) — the same feature the old site got on its "Printed Cards" admin page:
-- the owner prints cards (A6, four on an A4 sheet), buyers can choose "printed card, collect at the studio"
-- for some amounts, and an optional activation step (off by default) keeps unsold cards from working.
-- Only new columns: existing rows and CHECK rules stay exactly as they were.

ALTER TABLE gift_cards ADD COLUMN printed INTEGER NOT NULL DEFAULT 0 CHECK (printed IN (0,1));
-- 1 = printed card that only works after the owner taps "Activate" (Settings → Gift cards → activation switch)
ALTER TABLE gift_cards ADD COLUMN needs_activation INTEGER NOT NULL DEFAULT 0 CHECK (needs_activation IN (0,1));
ALTER TABLE gift_cards ADD COLUMN printed_at TEXT;
ALTER TABLE gift_cards ADD COLUMN handed_at TEXT;
ALTER TABLE gift_cards ADD COLUMN handed_to TEXT;
-- where a card came from on the old website (for cards brought over at launch)
ALTER TABLE gift_cards ADD COLUMN legacy_ref TEXT;
CREATE INDEX IF NOT EXISTS gift_cards_printed ON gift_cards(printed, status, initial_cents);

-- "Printed card — collect at the studio" orders: when it was collected and which card was given.
ALTER TABLE orders ADD COLUMN collected_at TEXT;
ALTER TABLE orders ADD COLUMN collected_card_id INTEGER REFERENCES gift_cards(id);

-- Gift card settings the owner can change (Settings → Gift cards).
UPDATE settings SET value = json_set(value,
    '$.printed_enabled', json('true'),
    '$.printed_amounts', json('[50,100,200]'),
    '$.require_activation', json('false'))
 WHERE key = 'gift_cards' AND json_extract(value, '$.printed_amounts') IS NULL;
INSERT INTO settings (key, value) SELECT 'gift_cards', '{"amounts":[50,75,100,150,200],"custom_min":25,"custom_max":1000,"purchased_expire":false,"code_prefix":"PBT-GIFT-","printed_enabled":true,"printed_amounts":[50,100,200],"require_activation":false}'
 WHERE NOT EXISTS (SELECT 1 FROM settings WHERE key = 'gift_cards');

-- Email to the buyer of a printed card (editable under Notifications → Email texts).
INSERT INTO email_templates (trigger, audience, name, subject, html)
SELECT 'gift_card.pickup_ready', 'customer', 'Printed gift card — ready to collect', 'Your gift card is ready to collect',
  '<p>Hi %customer_first_name%,</p><p>Thank you for buying a <strong>%gift_card_amount% printed gift card</strong>. It is ready, and you can collect it at the studio:</p><p style="background:#faf5ef;border-radius:6px;padding:12px 14px">%location_address%<br>Order %order_number%</p><p>Please bring this email or your order number when you come.</p><p>Questions? tolu@potterybytolu.com · potterybytolu@gmail.com · %company_phone%</p>'
 WHERE NOT EXISTS (SELECT 1 FROM email_templates WHERE trigger = 'gift_card.pickup_ready' AND audience = 'customer');
INSERT INTO email_templates (trigger, audience, name, subject, html)
SELECT 'gift_card.pickup_ready', 'staff', 'Printed gift card sold — to collect', 'Printed gift card sold: %gift_card_amount% (%customer_full_name%)',
  '<p><strong>%customer_full_name%</strong> (%customer_email%) bought a <strong>%gift_card_amount% printed gift card</strong> to collect at the studio.</p><p>Order %order_number%. When they come, open <a href="%printed_cards_link%">Printed gift cards</a>, find the order under “To collect” and tap “Give card”.</p>'
 WHERE NOT EXISTS (SELECT 1 FROM email_templates WHERE trigger = 'gift_card.pickup_ready' AND audience = 'staff');

-- The printed card's words, editable in the visual editor (Website → Pages & text → Printed gift card design).
-- The amount, the code and the QR code are filled in per card and cannot be changed there.
INSERT INTO pages (slug, title, meta_description, published)
SELECT 'gift-card-design', 'Printed gift card design', 'The words on the printed gift card and the gift card checkout choice.', 1
 WHERE NOT EXISTS (SELECT 1 FROM pages WHERE slug = 'gift-card-design');
INSERT INTO page_sections (page_slug, key, kind, sort, visible, data)
SELECT 'gift-card-design', 'card', 'gift_card_design', 0, 1, json('{"brand":"Pottery by Tolu","place":"Studio · Winnipeg","kicker":"A gift for you","title":"Gift Card","never":"never expires","desc":"For pottery classes, workshops and studio time.","code_label":"Gift card code","use_text":"To use it, book at potterybytolu.com and enter this code at checkout.","contact_title":"Any issue with your card? Contact us:","lines":["tolu@potterybytolu.com · potterybytolu@gmail.com","+1 (204) 506 0437","1325 Markham Road, Unit 14, Winnipeg, MB"]}')
 WHERE NOT EXISTS (SELECT 1 FROM page_sections WHERE page_slug = 'gift-card-design' AND key = 'card');
INSERT INTO page_sections (page_slug, key, kind, sort, visible, data)
SELECT 'gift-card-design', 'checkout', 'gift_card_checkout', 1, 1, json('{"heading":"How would you like your gift card?","email_title":"E-gift card","email_text":"Sent by email to you or the person you are gifting, on the date you choose.","printed_title":"Printed gift card","printed_text":"A printed card to collect at the studio: 1325 Markham Road, Unit 14, Winnipeg.","printed_note":"Printed cards come in these amounts. Any other amount is sent as an e-gift card.","ready_title":"Your printed gift card is ready to collect","ready_text":"Collect it at the studio: 1325 Markham Road, Unit 14, Winnipeg. Please bring your order number or the email we just sent you."}')
 WHERE NOT EXISTS (SELECT 1 FROM page_sections WHERE page_slug = 'gift-card-design' AND key = 'checkout');
