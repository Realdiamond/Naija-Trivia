-- Clears site content (catalogue, pages, media rows, sample bookings) so seed.sql can be re-applied.
-- Keeps: admin users/sessions/setup links, login attempts, booking shortcuts, messages, audit log.
PRAGMA defer_foreign_keys = true; -- rows point at each other (orders ↔ gift cards ↔ bookings); check links only at the end
UPDATE shortcuts SET image_id = NULL;
DELETE FROM outbox;
DELETE FROM webhook_events;
DELETE FROM rate_limits;
DELETE FROM login_attempts;
DELETE FROM coupons;
DELETE FROM gift_card_ledger;
DELETE FROM gift_cards;
DELETE FROM bookings;
DELETE FROM customer_packages;
DELETE FROM payments;
DELETE FROM orders;
DELETE FROM customers;
DELETE FROM event_occurrences;
DELETE FROM cohorts;
DELETE FROM availability;
DELETE FROM availability_exceptions;
DELETE FROM service_staff;
DELETE FROM email_templates;
DELETE FROM events;
DELETE FROM packages;
DELETE FROM services;
UPDATE admin_users SET staff_id = NULL;
DELETE FROM staff;
DELETE FROM page_sections;
DELETE FROM pages;
DELETE FROM marquee_items;
DELETE FROM portfolio_items;
DELETE FROM settings;
DELETE FROM media;
