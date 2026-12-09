-- 1. Each order keeps the name and phone typed for it. A returning customer who books for a friend, or under a new
--    name, keeps one customer record (found by email), while the guest list and the emails use the name on that order.
--    The customer's saved details change only when the studio chooses ("Also booked as …" on the customer's page).
ALTER TABLE orders ADD COLUMN contact_name TEXT;
ALTER TABLE orders ADD COLUMN contact_first TEXT;
ALTER TABLE orders ADD COLUMN contact_phone TEXT;
-- orders made before this kept the typed details inside `item`
UPDATE orders SET contact_name = json_extract(item, '$.contact.name'), contact_phone = NULLIF(json_extract(item, '$.contact.phone'), '')
 WHERE contact_name IS NULL AND json_valid(item) AND json_extract(item, '$.contact.name') IS NOT NULL;

-- 2. The site log: what happened on the website, from the server and from customers' phones and computers
--    (a card box that did not load, a declined card, a page error, an email that failed, ...). Searchable by email or
--    order code so a customer's call can be traced. Never card numbers or passwords. Kept 90 days.
CREATE TABLE site_log (
  id         INTEGER PRIMARY KEY,
  at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  level      TEXT NOT NULL CHECK (level IN ('info','warn','error')),
  source     TEXT NOT NULL CHECK (source IN ('server','browser')),
  area       TEXT NOT NULL,
  event      TEXT NOT NULL,
  message    TEXT NOT NULL DEFAULT '',
  order_code TEXT,
  email      TEXT,
  path       TEXT,
  device     TEXT,
  detail     TEXT
);
CREATE INDEX site_log_at ON site_log (at);
CREATE INDEX site_log_email ON site_log (email);
CREATE INDEX site_log_order ON site_log (order_code);
