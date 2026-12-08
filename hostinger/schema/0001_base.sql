-- Pottery by Tolu — database for the Hostinger version (MariaDB 10.6+).
-- Same tables, columns and rules as the Cloudflare D1 database after migrations/0001…0022.
-- Generated from the D1 schema, then checked by hand (see docs/HOSTINGER.md).
-- Texts compare exactly like SQLite (utf8mb4_nopad_bin); columns that were COLLATE NOCASE use a case-insensitive collation.
SET FOREIGN_KEY_CHECKS = 0;

CREATE TABLE IF NOT EXISTS `admin_devices` (
  user_id BIGINT NOT NULL,
  device_hash VARCHAR(64) NOT NULL,
  label TEXT NOT NULL,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  PRIMARY KEY (user_id, device_hash),
  FOREIGN KEY (`user_id`) REFERENCES `admin_users`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `admin_sessions` (
  token_hash VARCHAR(64) PRIMARY KEY,
  user_id BIGINT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%dT%H:%i:%sZ')),
  sid VARCHAR(32),
  device TEXT,
  ip TEXT,
  last_seen_at TEXT,
  confirmed_until TEXT,
  FOREIGN KEY (`user_id`) REFERENCES `admin_users`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `admin_setup_tokens` (
  token_hash VARCHAR(64) PRIMARY KEY,
  email TEXT COLLATE utf8mb4_general_nopad_ci NOT NULL,
  name TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  role TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner','staff'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `admin_users` (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(254) COLLATE utf8mb4_general_nopad_ci NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner','staff')),
  staff_id BIGINT,
  created_at TEXT NOT NULL DEFAULT (DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%dT%H:%i:%sZ')),
  totp_sealed TEXT CHECK (totp_sealed IS NULL OR totp_sealed LIKE 'v1.%'),
  totp_on_at TEXT,
  totp_last_step BIGINT,
  backup_codes TEXT CHECK (backup_codes IS NULL OR JSON_VALID(backup_codes)),
  FOREIGN KEY (`staff_id`) REFERENCES `staff`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `audit_log` (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  entity VARCHAR(64) NOT NULL,
  entity_id VARCHAR(191),
  detail TEXT NOT NULL DEFAULT '{}' CHECK (JSON_VALID(detail)),
  created_at VARCHAR(32) NOT NULL DEFAULT (DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%dT%H:%i:%sZ'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `availability` (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  service_id BIGINT NOT NULL,
  staff_id BIGINT,
  weekday BIGINT NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  CHECK (end_time > start_time),
  FOREIGN KEY (`service_id`) REFERENCES `services`(`id`) ON DELETE CASCADE,
  FOREIGN KEY (`staff_id`) REFERENCES `staff`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `availability_exceptions` (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  date VARCHAR(32) NOT NULL,
  service_id BIGINT,
  staff_id BIGINT,
  closed BIGINT NOT NULL DEFAULT 0 CHECK (closed IN (0,1)),
  start_time TEXT,
  end_time TEXT,
  note TEXT NOT NULL DEFAULT '',
  FOREIGN KEY (`service_id`) REFERENCES `services`(`id`) ON DELETE CASCADE,
  FOREIGN KEY (`staff_id`) REFERENCES `staff`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `bookings` (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  public_id VARCHAR(64) NOT NULL UNIQUE,
  customer_id BIGINT NOT NULL,
  order_id BIGINT,
  service_id BIGINT,
  cohort_id BIGINT,
  event_occurrence_id BIGINT,
  customer_package_id BIGINT,
  staff_id BIGINT,
  date VARCHAR(32) NOT NULL,
  start_time VARCHAR(16) NOT NULL,
  end_time TEXT NOT NULL,
  seats BIGINT NOT NULL DEFAULT 1 CHECK (seats > 0),
  status VARCHAR(20) NOT NULL DEFAULT 'confirmed' CHECK (status IN ('held','confirmed','cancelled','waitlist','no_show','attended')),
  notes TEXT NOT NULL DEFAULT '',
  gcal_event_id TEXT,
  created_at TEXT NOT NULL DEFAULT (DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%dT%H:%i:%sZ')),
  cancelled_at TEXT,
  hold_expires_at VARCHAR(32),
  waitlist_notified_at TEXT,
  imported BIGINT NOT NULL DEFAULT 0 CHECK (imported IN (0,1)),
  CHECK (service_id IS NOT NULL OR cohort_id IS NOT NULL OR event_occurrence_id IS NOT NULL),
  FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`),
  FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`),
  FOREIGN KEY (`service_id`) REFERENCES `services`(`id`),
  FOREIGN KEY (`cohort_id`) REFERENCES `cohorts`(`id`),
  FOREIGN KEY (`event_occurrence_id`) REFERENCES `event_occurrences`(`id`),
  FOREIGN KEY (`customer_package_id`) REFERENCES `customer_packages`(`id`),
  FOREIGN KEY (`staff_id`) REFERENCES `staff`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `calendar_busy` (
  connection_id BIGINT NOT NULL,
  start_utc VARCHAR(40) NOT NULL,
  end_utc TEXT NOT NULL,
  FOREIGN KEY (`connection_id`) REFERENCES `calendar_connections`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `calendar_connections` (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  owner VARCHAR(100) NOT NULL UNIQUE,
  staff_id BIGINT,
  google_email TEXT NOT NULL,
  refresh_token_enc TEXT NOT NULL,
  calendar_id TEXT NOT NULL DEFAULT 'primary',
  calendar_name TEXT NOT NULL DEFAULT '',
  block_busy BIGINT NOT NULL DEFAULT 0 CHECK (block_busy IN (0,1)),
  status TEXT NOT NULL DEFAULT 'ok' CHECK (status IN ('ok','broken','pending')),
  last_error TEXT,
  busy_synced_at TEXT,
  connected_at TEXT NOT NULL DEFAULT (DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%dT%H:%i:%sZ')),
  connected_by TEXT,
  FOREIGN KEY (`staff_id`) REFERENCES `staff`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `calendar_events` (
  booking_id BIGINT NOT NULL,
  connection_id BIGINT NOT NULL,
  event_id TEXT NOT NULL,
  PRIMARY KEY (booking_id, connection_id),
  FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE CASCADE,
  FOREIGN KEY (`connection_id`) REFERENCES `calendar_connections`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `calendar_links` (
  token_hash VARCHAR(64) PRIMARY KEY,
  staff_id BIGINT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_by TEXT,
  FOREIGN KEY (`staff_id`) REFERENCES `staff`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `cohorts` (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  service_id BIGINT NOT NULL,
  start_date VARCHAR(32) NOT NULL,
  start_time VARCHAR(16) NOT NULL,
  weeks BIGINT NOT NULL DEFAULT 6 CHECK (weeks BETWEEN 1 AND 52),
  capacity BIGINT NOT NULL CHECK (capacity > 0),
  staff_id BIGINT,
  short_info TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed','cancelled')),
  UNIQUE (service_id, start_date, start_time),
  FOREIGN KEY (`service_id`) REFERENCES `services`(`id`),
  FOREIGN KEY (`staff_id`) REFERENCES `staff`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `coupons` (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(64) COLLATE utf8mb4_general_nopad_ci NOT NULL UNIQUE,
  percent_off BIGINT CHECK (percent_off BETWEEN 1 AND 100),
  amount_off_cents BIGINT CHECK (amount_off_cents > 0),
  max_uses BIGINT,
  used BIGINT NOT NULL DEFAULT 0,
  starts_at TEXT,
  expires_at TEXT,
  active BIGINT NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  CHECK ((percent_off IS NULL) <> (amount_off_cents IS NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `customer_packages` (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  customer_id BIGINT NOT NULL,
  package_id BIGINT NOT NULL,
  order_id BIGINT,
  sessions_total BIGINT NOT NULL,
  first_session_date TEXT,
  expires_at TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','used','expired','cancelled')),
  created_at TEXT NOT NULL DEFAULT (DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%dT%H:%i:%sZ')),
  FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`),
  FOREIGN KEY (`package_id`) REFERENCES `packages`(`id`),
  FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `customers` (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name TEXT NOT NULL,
  email VARCHAR(254) COLLATE utf8mb4_general_nopad_ci NOT NULL UNIQUE,
  phone TEXT,
  notes TEXT NOT NULL DEFAULT '',
  square_customer_id TEXT,
  created_at TEXT NOT NULL DEFAULT (DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%dT%H:%i:%sZ'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `email_templates` (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `trigger` VARCHAR(64) NOT NULL,
  audience TEXT NOT NULL CHECK (audience IN ('customer','staff')),
  name TEXT NOT NULL,
  subject TEXT NOT NULL,
  html TEXT NOT NULL,
  service_ids TEXT NOT NULL DEFAULT '[]' CHECK (JSON_VALID(service_ids)),
  send_time TEXT,
  send_after_minutes BIGINT,
  enabled BIGINT NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  legacy_amelia_id BIGINT UNIQUE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `event_occurrences` (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  event_id BIGINT NOT NULL,
  date VARCHAR(32) NOT NULL,
  start_time VARCHAR(16) NOT NULL,
  capacity BIGINT NOT NULL CHECK (capacity > 0),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed','cancelled')),
  UNIQUE (event_id, date, start_time),
  FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `events` (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  slug VARCHAR(191) NOT NULL UNIQUE,
  name TEXT NOT NULL,
  family TEXT NOT NULL DEFAULT '',
  price_cents BIGINT NOT NULL CHECK (price_cents >= 0),
  price_unit TEXT NOT NULL DEFAULT 'person' CHECK (price_unit IN ('person','booking')),
  deposit_percent BIGINT NOT NULL DEFAULT 0 CHECK (deposit_percent BETWEEN 0 AND 100),
  capacity BIGINT NOT NULL CHECK (capacity > 0),
  duration_minutes BIGINT NOT NULL DEFAULT 150,
  recurrence TEXT CHECK (recurrence IN ('weekly','monthly')),
  recurrence_weekday BIGINT CHECK (recurrence_weekday BETWEEN 0 AND 6),
  recurrence_time TEXT,
  waitlist BIGINT NOT NULL DEFAULT 1 CHECK (waitlist IN (0,1)),
  staff_id BIGINT,
  description TEXT NOT NULL DEFAULT '',
  page_slug TEXT,
  image_id BIGINT,
  live BIGINT NOT NULL DEFAULT 1 CHECK (live IN (0,1)),
  legacy_amelia_id BIGINT UNIQUE,
  FOREIGN KEY (`staff_id`) REFERENCES `staff`(`id`),
  FOREIGN KEY (`image_id`) REFERENCES `media`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `gift_card_ledger` (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  gift_card_id BIGINT NOT NULL,
  order_id BIGINT,
  delta_cents BIGINT NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%dT%H:%i:%sZ')),
  FOREIGN KEY (`gift_card_id`) REFERENCES `gift_cards`(`id`),
  FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `gift_cards` (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(64) COLLATE utf8mb4_general_nopad_ci NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('purchased','reward','manual')),
  initial_cents BIGINT NOT NULL DEFAULT 0,
  balance_cents BIGINT NOT NULL DEFAULT 0 CHECK (balance_cents >= 0),
  reward_time_of_day TEXT CHECK (reward_time_of_day IN ('morning','evening')),
  reward_source_booking_id BIGINT,
  purchaser_customer_id BIGINT,
  recipient_name TEXT,
  recipient_email TEXT,
  message TEXT,
  deliver_on TEXT,
  order_id BIGINT,
  expires_at TEXT,
  status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active','used','expired','void')),
  created_at TEXT NOT NULL DEFAULT (DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%dT%H:%i:%sZ')),
  printed BIGINT NOT NULL DEFAULT 0 CHECK (printed IN (0,1)),
  needs_activation BIGINT NOT NULL DEFAULT 0 CHECK (needs_activation IN (0,1)),
  printed_at TEXT,
  handed_at TEXT,
  handed_to TEXT,
  legacy_ref TEXT,
  -- SQLite had: UNIQUE INDEX gift_cards_order_once ON gift_cards(order_id) WHERE kind = 'purchased'
  -- (one bought gift card per order). MariaDB has no partial indexes, so the same rule uses a computed column:
  purchased_order_id BIGINT AS (CASE WHEN kind = 'purchased' THEN order_id END) VIRTUAL,
  UNIQUE KEY gift_cards_order_once (purchased_order_id),
  FOREIGN KEY (`reward_source_booking_id`) REFERENCES `bookings`(`id`),
  FOREIGN KEY (`purchaser_customer_id`) REFERENCES `customers`(`id`),
  FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `login_attempts` (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(254) COLLATE utf8mb4_general_nopad_ci NOT NULL,
  ok BIGINT NOT NULL CHECK (ok IN (0,1)),
  created_at VARCHAR(32) NOT NULL DEFAULT (DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%dT%H:%i:%sZ')),
  ip TEXT,
  device TEXT,
  result TEXT CHECK (result IS NULL OR result IN ('ok','wrong_password','locked','code_needed','wrong_code'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `login_challenges` (
  token_hash VARCHAR(64) PRIMARY KEY,
  user_id BIGINT NOT NULL,
  attempt_id BIGINT,
  tries BIGINT NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,
  FOREIGN KEY (`user_id`) REFERENCES `admin_users`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `marquee_items` (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  text TEXT NOT NULL,
  href TEXT,
  sort BIGINT NOT NULL DEFAULT 0,
  visible BIGINT NOT NULL DEFAULT 1 CHECK (visible IN (0,1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `media` (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  r2_key VARCHAR(512) NOT NULL UNIQUE,
  alt TEXT NOT NULL DEFAULT '',
  width BIGINT,
  height BIGINT,
  bytes BIGINT,
  content_type TEXT NOT NULL DEFAULT 'image/webp',
  created_at TEXT NOT NULL DEFAULT (DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%dT%H:%i:%sZ')),
  thumb_key TEXT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `messages` (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  form TEXT NOT NULL CHECK (form IN ('contact','feedback','glaze_lab','mentorship')),
  name TEXT,
  email TEXT,
  phone TEXT,
  body TEXT NOT NULL DEFAULT '',
  read_at TEXT,
  created_at VARCHAR(32) NOT NULL DEFAULT (DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%dT%H:%i:%sZ'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `oauth_states` (
  state_hash VARCHAR(64) PRIMARY KEY,
  nonce_hash TEXT NOT NULL,
  owner TEXT NOT NULL,
  actor TEXT NOT NULL,
  link_hash TEXT,
  verifier TEXT NOT NULL,
  expires_at TEXT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `orders` (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  public_id VARCHAR(64) NOT NULL UNIQUE,
  customer_id BIGINT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','part_paid','refunded','part_refunded','cancelled','expired')),
  subtotal_cents BIGINT NOT NULL DEFAULT 0,
  discount_cents BIGINT NOT NULL DEFAULT 0,
  tax_cents BIGINT NOT NULL DEFAULT 0,
  total_cents BIGINT NOT NULL DEFAULT 0,
  due_now_cents BIGINT NOT NULL DEFAULT 0,
  paid_cents BIGINT NOT NULL DEFAULT 0,
  refunded_cents BIGINT NOT NULL DEFAULT 0,
  idempotency_key VARCHAR(191) NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%dT%H:%i:%sZ')),
  kind TEXT CHECK (kind IN ('cohort','event','service','package','gift_card','waitlist')),
  description TEXT NOT NULL DEFAULT '',
  item TEXT NOT NULL DEFAULT '{}' CHECK (JSON_VALID(item)),
  seats BIGINT NOT NULL DEFAULT 1 CHECK (seats > 0),
  deposit_percent BIGINT NOT NULL DEFAULT 0 CHECK (deposit_percent BETWEEN 0 AND 100),
  coupon_id BIGINT,
  gift_card_id BIGINT,
  gift_applied_cents BIGINT NOT NULL DEFAULT 0 CHECK (gift_applied_cents >= 0),
  hold_expires_at VARCHAR(32),
  pay_lock_until TEXT,
  pay_attempts BIGINT NOT NULL DEFAULT 0,
  paid_at TEXT,
  code_redeemed BIGINT NOT NULL DEFAULT 0 CHECK (code_redeemed IN (0,1)),
  collected_at TEXT,
  collected_card_id BIGINT,
  FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`),
  FOREIGN KEY (`coupon_id`) REFERENCES `coupons`(`id`),
  FOREIGN KEY (`gift_card_id`) REFERENCES `gift_cards`(`id`),
  FOREIGN KEY (`collected_card_id`) REFERENCES `gift_cards`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `outbox` (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('email','gcal_upsert','gcal_delete')),
  dedupe_key VARCHAR(255) NOT NULL UNIQUE,
  payload TEXT NOT NULL CHECK (JSON_VALID(payload)),
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed')),
  attempts BIGINT NOT NULL DEFAULT 0,
  next_attempt_at VARCHAR(32) NOT NULL DEFAULT (DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%dT%H:%i:%sZ')),
  last_error TEXT,
  created_at TEXT NOT NULL DEFAULT (DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%dT%H:%i:%sZ')),
  sent_info TEXT CHECK (sent_info IS NULL OR JSON_VALID(sent_info)),
  sent_at TEXT,
  resent_from BIGINT,
  requested_by TEXT,
  lease_until TEXT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `packages` (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  slug VARCHAR(191) NOT NULL UNIQUE,
  name TEXT NOT NULL,
  line TEXT NOT NULL CHECK (line IN ('practice','create','access')),
  time_of_day TEXT NOT NULL CHECK (time_of_day IN ('morning','evening')),
  hours BIGINT NOT NULL CHECK (hours > 0),
  sessions BIGINT NOT NULL CHECK (sessions > 0),
  session_service_id BIGINT NOT NULL,
  price_cents BIGINT NOT NULL CHECK (price_cents >= 0),
  sessions_within_days BIGINT,
  expires_after_days BIGINT,
  shelf_days_after_last BIGINT,
  description TEXT NOT NULL DEFAULT '',
  live BIGINT NOT NULL DEFAULT 1 CHECK (live IN (0,1)),
  sort BIGINT NOT NULL DEFAULT 0,
  legacy_amelia_id BIGINT UNIQUE,
  FOREIGN KEY (`session_service_id`) REFERENCES `services`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `page_drafts` (
  page_slug VARCHAR(191) PRIMARY KEY,
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%dT%H:%i:%sZ')),
  updated_by TEXT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `page_sections` (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  page_slug VARCHAR(191) NOT NULL,
  `key` VARCHAR(191) NOT NULL,
  kind TEXT NOT NULL,
  sort BIGINT NOT NULL DEFAULT 0,
  visible BIGINT NOT NULL DEFAULT 1 CHECK (visible IN (0,1)),
  data TEXT NOT NULL DEFAULT '{}' CHECK (JSON_VALID(data)),
  UNIQUE (page_slug, `key`),
  FOREIGN KEY (`page_slug`) REFERENCES `pages`(`slug`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `pages` (
  slug VARCHAR(191) PRIMARY KEY,
  title TEXT NOT NULL,
  meta_description TEXT NOT NULL DEFAULT '',
  published BIGINT NOT NULL DEFAULT 1 CHECK (published IN (0,1)),
  updated_at TEXT NOT NULL DEFAULT (DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%dT%H:%i:%sZ'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `payments` (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  order_id BIGINT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'square' CHECK (provider IN ('square','gift_card','cash','other')),
  provider_ref VARCHAR(191) UNIQUE,
  amount_cents BIGINT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','completed','failed','refunded','part_refunded')),
  refunded_cents BIGINT NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%dT%H:%i:%sZ')),
  FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `portfolio_items` (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  media_id BIGINT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  sort BIGINT NOT NULL DEFAULT 0,
  featured BIGINT NOT NULL DEFAULT 0 CHECK (featured IN (0,1)),
  visible BIGINT NOT NULL DEFAULT 1 CHECK (visible IN (0,1)),
  FOREIGN KEY (`media_id`) REFERENCES `media`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `rate_limits` (
  `key` VARCHAR(191) NOT NULL,
  `window` BIGINT NOT NULL,
  count BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (`key`, `window`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `service_staff` (
  service_id BIGINT NOT NULL,
  staff_id BIGINT NOT NULL,
  PRIMARY KEY (service_id, staff_id),
  FOREIGN KEY (`service_id`) REFERENCES `services`(`id`) ON DELETE CASCADE,
  FOREIGN KEY (`staff_id`) REFERENCES `staff`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `services` (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  slug VARCHAR(191) NOT NULL UNIQUE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('six_week','class','drop_in','private','open_studio_session','pass')),
  category TEXT NOT NULL DEFAULT '',
  level TEXT NOT NULL DEFAULT '',
  price_cents BIGINT NOT NULL CHECK (price_cents >= 0),
  deposit_percent BIGINT NOT NULL DEFAULT 0 CHECK (deposit_percent BETWEEN 0 AND 100),
  duration_minutes BIGINT NOT NULL CHECK (duration_minutes > 0),
  capacity BIGINT NOT NULL CHECK (capacity > 0),
  description TEXT NOT NULL DEFAULT '',
  page_slug TEXT,
  image_id BIGINT,
  live BIGINT NOT NULL DEFAULT 1 CHECK (live IN (0,1)),
  sort BIGINT NOT NULL DEFAULT 0,
  legacy_amelia_id BIGINT UNIQUE,
  FOREIGN KEY (`image_id`) REFERENCES `media`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `settings` (
  `key` VARCHAR(191) PRIMARY KEY,
  value TEXT NOT NULL CHECK (JSON_VALID(value)),
  updated_at TEXT NOT NULL DEFAULT (DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%dT%H:%i:%sZ'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `shortcuts` (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  slug VARCHAR(191) COLLATE utf8mb4_general_nopad_ci NOT NULL UNIQUE CHECK (CAST(slug AS BINARY) REGEXP '^[a-z0-9][a-z0-9-]*$' AND CHAR_LENGTH(slug) BETWEEN 2 AND 40),
  heading TEXT NOT NULL CHECK (CHAR_LENGTH(heading) BETWEEN 1 AND 80),
  detail TEXT NOT NULL DEFAULT '' CHECK (CHAR_LENGTH(detail) <= 140),
  button_label TEXT NOT NULL DEFAULT 'Book now' CHECK (CHAR_LENGTH(button_label) BETWEEN 1 AND 30),
  target_url TEXT NOT NULL CHECK (LEFT(target_url, 1) = '/' OR LEFT(target_url, 8) = 'https://'),
  image_id BIGINT,
  starts_on TEXT,
  ends_on TEXT,
  sort BIGINT NOT NULL DEFAULT 0,
  visible BIGINT NOT NULL DEFAULT 1 CHECK (visible IN (0,1)),
  ad_visits BIGINT NOT NULL DEFAULT 0,
  book_clicks BIGINT NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%dT%H:%i:%sZ')),
  updated_at TEXT NOT NULL DEFAULT (DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%dT%H:%i:%sZ')),
  CHECK (starts_on IS NULL OR ends_on IS NULL OR ends_on >= starts_on),
  FOREIGN KEY (`image_id`) REFERENCES `media`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `site_health` (
  hour VARCHAR(16) NOT NULL,
  kind VARCHAR(32) NOT NULL CHECK (kind IN ('error','slow')),
  n BIGINT NOT NULL DEFAULT 0,
  last_path TEXT,
  last_detail TEXT,
  last_at TEXT,
  PRIMARY KEY (hour, kind)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `site_secrets` (
  name VARCHAR(191) PRIMARY KEY CHECK (name IN ('SMTP_USER', 'SMTP_PASSWORD')),
  sealed TEXT NOT NULL CHECK (sealed LIKE 'v1.%'),
  updated_at TEXT NOT NULL DEFAULT (DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%dT%H:%i:%sZ')),
  updated_by TEXT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `site_state` (
  name VARCHAR(191) PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `staff` (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT,
  bio TEXT NOT NULL DEFAULT '',
  photo_id BIGINT,
  active BIGINT NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  legacy_amelia_ids TEXT NOT NULL DEFAULT '[]' CHECK (JSON_VALID(legacy_amelia_ids)),
  FOREIGN KEY (`photo_id`) REFERENCES `media`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS `webhook_events` (
  id VARCHAR(191) PRIMARY KEY,
  type TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT (DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%dT%H:%i:%sZ'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE INDEX IF NOT EXISTS `admin_sessions_user` ON `admin_sessions` (`user_id`);
CREATE UNIQUE INDEX IF NOT EXISTS `admin_sessions_sid` ON `admin_sessions` (`sid`);
CREATE INDEX IF NOT EXISTS `audit_log_entity` ON `audit_log` (`entity`, `entity_id`);
CREATE INDEX IF NOT EXISTS `audit_log_created` ON `audit_log` (`created_at`);
CREATE INDEX IF NOT EXISTS `availability_service` ON `availability` (`service_id`, `weekday`);
CREATE INDEX IF NOT EXISTS `availability_exceptions_date` ON `availability_exceptions` (`date`);
CREATE INDEX IF NOT EXISTS `bookings_customer` ON `bookings` (`customer_id`);
CREATE INDEX IF NOT EXISTS `bookings_date` ON `bookings` (`date`, `start_time`);
CREATE INDEX IF NOT EXISTS `bookings_cohort` ON `bookings` (`cohort_id`);  -- SQLite: WHERE cohort_id IS NOT NULL
CREATE INDEX IF NOT EXISTS `bookings_occurrence` ON `bookings` (`event_occurrence_id`);  -- SQLite: WHERE event_occurrence_id IS NOT NULL
CREATE INDEX IF NOT EXISTS `bookings_package` ON `bookings` (`customer_package_id`);  -- SQLite: WHERE customer_package_id IS NOT NULL
CREATE INDEX IF NOT EXISTS `bookings_order` ON `bookings` (`order_id`);
CREATE INDEX IF NOT EXISTS `bookings_held` ON `bookings` (`status`, `hold_expires_at`);  -- SQLite: WHERE status = 'held'
CREATE INDEX IF NOT EXISTS `bookings_slot` ON `bookings` (`service_id`, `date`, `start_time`);
CREATE INDEX IF NOT EXISTS `bookings_waitlist` ON `bookings` (`cohort_id`);  -- SQLite: WHERE status = 'waitlist'
CREATE INDEX IF NOT EXISTS `calendar_busy_conn` ON `calendar_busy` (`connection_id`, `start_utc`);
CREATE INDEX IF NOT EXISTS `cohorts_start` ON `cohorts` (`start_date`);
CREATE INDEX IF NOT EXISTS `customer_packages_customer` ON `customer_packages` (`customer_id`);
CREATE UNIQUE INDEX IF NOT EXISTS `customer_packages_order_once` ON `customer_packages` (`order_id`);  -- SQLite: WHERE order_id IS NOT NULL
CREATE INDEX IF NOT EXISTS `email_templates_trigger` ON `email_templates` (`trigger`);
CREATE INDEX IF NOT EXISTS `event_occurrences_date` ON `event_occurrences` (`date`);
CREATE INDEX IF NOT EXISTS `gift_card_ledger_card` ON `gift_card_ledger` (`gift_card_id`);
CREATE INDEX IF NOT EXISTS `gift_cards_purchaser` ON `gift_cards` (`purchaser_customer_id`);
-- was: CREATE UNIQUE INDEX gift_cards_order_once ON gift_cards(order_id) WHERE kind = 'purchased'  (MariaDB has no partial indexes: see the generated column in gift_cards)
CREATE INDEX IF NOT EXISTS `gift_cards_printed` ON `gift_cards` (`printed`, `status`, `initial_cents`);
CREATE INDEX IF NOT EXISTS `login_attempts_email` ON `login_attempts` (`email`, `created_at`);
CREATE INDEX IF NOT EXISTS `login_attempts_created` ON `login_attempts` (`created_at`);
CREATE INDEX IF NOT EXISTS `messages_created` ON `messages` (`created_at`);
CREATE INDEX IF NOT EXISTS `orders_customer` ON `orders` (`customer_id`);
CREATE INDEX IF NOT EXISTS `orders_status_hold` ON `orders` (`status`, `hold_expires_at`);
CREATE INDEX IF NOT EXISTS `outbox_due` ON `outbox` (`status`, `next_attempt_at`);
CREATE INDEX IF NOT EXISTS `payments_order` ON `payments` (`order_id`);
CREATE INDEX IF NOT EXISTS `portfolio_items_media` ON `portfolio_items` (`media_id`);
CREATE INDEX IF NOT EXISTS `service_staff_staff` ON `service_staff` (`staff_id`);
CREATE INDEX IF NOT EXISTS `shortcuts_sort` ON `shortcuts` (`visible`, `sort`);

SET FOREIGN_KEY_CHECKS = 1;
