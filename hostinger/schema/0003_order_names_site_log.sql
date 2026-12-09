-- MariaDB twin of migrations/0024_order_names_site_log.sql (Cloudflare D1).
-- 1. Each order keeps the name and phone typed for it (the same email can book under another name; the saved
--    customer is not overwritten). Older orders get them from the details saved with the order.
ALTER TABLE `orders` ADD COLUMN IF NOT EXISTS contact_name TEXT;
ALTER TABLE `orders` ADD COLUMN IF NOT EXISTS contact_first TEXT;
ALTER TABLE `orders` ADD COLUMN IF NOT EXISTS contact_phone TEXT;
UPDATE `orders`
   SET contact_name = JSON_UNQUOTE(JSON_EXTRACT(item, '$.contact.name')),
       contact_phone = NULLIF(JSON_UNQUOTE(JSON_EXTRACT(item, '$.contact.phone')), '')
 WHERE contact_name IS NULL AND JSON_VALID(item) AND JSON_EXTRACT(item, '$.contact.name') IS NOT NULL;

-- 2. The site log: problems on the server and in the customer's browser, kept 90 days (Admin → Site log).
CREATE TABLE IF NOT EXISTS `site_log` (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  at VARCHAR(32) NOT NULL DEFAULT (DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%dT%H:%i:%sZ')),
  level VARCHAR(8) NOT NULL CHECK (level IN ('info','warn','error')),
  source VARCHAR(8) NOT NULL CHECK (source IN ('server','browser')),
  area VARCHAR(32) NOT NULL,
  event VARCHAR(64) NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  order_code VARCHAR(64),
  email VARCHAR(255),
  path VARCHAR(255),
  device VARCHAR(64),
  detail TEXT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;
CREATE INDEX IF NOT EXISTS `site_log_at` ON `site_log` (`at`);
CREATE INDEX IF NOT EXISTS `site_log_email` ON `site_log` (`email`);
CREATE INDEX IF NOT EXISTS `site_log_order` ON `site_log` (`order_code`);
