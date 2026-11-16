-- Checkout: seat holds, payment locking, webhook de-duplication, rate limits.

-- What is being bought (one order = one item for now), and checkout state.
ALTER TABLE orders ADD COLUMN kind TEXT CHECK (kind IN ('cohort','event','service','package','gift_card','waitlist'));
ALTER TABLE orders ADD COLUMN description TEXT NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN item TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(item));
ALTER TABLE orders ADD COLUMN seats INTEGER NOT NULL DEFAULT 1 CHECK (seats > 0);
ALTER TABLE orders ADD COLUMN deposit_percent INTEGER NOT NULL DEFAULT 0 CHECK (deposit_percent BETWEEN 0 AND 100);
ALTER TABLE orders ADD COLUMN coupon_id INTEGER REFERENCES coupons(id);
ALTER TABLE orders ADD COLUMN gift_card_id INTEGER REFERENCES gift_cards(id);
ALTER TABLE orders ADD COLUMN gift_applied_cents INTEGER NOT NULL DEFAULT 0 CHECK (gift_applied_cents >= 0);
ALTER TABLE orders ADD COLUMN hold_expires_at TEXT;
-- Only one payment attempt may run at a time per order (double-click / two tabs).
ALTER TABLE orders ADD COLUMN pay_lock_until TEXT;
ALTER TABLE orders ADD COLUMN pay_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN paid_at TEXT;
CREATE INDEX orders_status_hold ON orders(status, hold_expires_at);

-- Held seats count against capacity only until they expire.
ALTER TABLE bookings ADD COLUMN hold_expires_at TEXT;
CREATE INDEX bookings_held ON bookings(status, hold_expires_at) WHERE status = 'held';
CREATE INDEX bookings_slot ON bookings(service_id, date, start_time);

-- A payment is recorded once per Square payment id (payments.provider_ref is already UNIQUE).
-- Each Square webhook event is processed once.
CREATE TABLE webhook_events (
  id          TEXT PRIMARY KEY,
  type        TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

CREATE TABLE rate_limits (
  key    TEXT NOT NULL,
  window INTEGER NOT NULL,
  count  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (key, window)
);

-- A purchased gift card is created once per order.
CREATE UNIQUE INDEX gift_cards_order_once ON gift_cards(order_id) WHERE kind = 'purchased';
-- A package is created once per order.
CREATE UNIQUE INDEX customer_packages_order_once ON customer_packages(order_id) WHERE order_id IS NOT NULL;
