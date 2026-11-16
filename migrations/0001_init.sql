-- Pottery by Tolu — initial schema.
-- Money is stored in integer cents (CAD). Prices are before GST; tax is added on top.
-- Class/cohort/event times are stored as studio-local wall-clock time ("YYYY-MM-DD", "HH:MM")
-- in settings.timezone (America/Winnipeg); audit timestamps are UTC ISO-8601.

PRAGMA foreign_keys = ON;

-- ---------------------------------------------------------------- settings & content
CREATE TABLE settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL CHECK (json_valid(value)),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

CREATE TABLE media (
  id          INTEGER PRIMARY KEY,
  r2_key      TEXT NOT NULL UNIQUE,
  alt         TEXT NOT NULL DEFAULT '',
  width       INTEGER,
  height      INTEGER,
  bytes       INTEGER,
  content_type TEXT NOT NULL DEFAULT 'image/webp',
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

CREATE TABLE pages (
  slug             TEXT PRIMARY KEY,
  title            TEXT NOT NULL,
  meta_description TEXT NOT NULL DEFAULT '',
  published        INTEGER NOT NULL DEFAULT 1 CHECK (published IN (0,1)),
  updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

-- Editable blocks on a page (homepage hero, cards, banner...). `data` shape depends on `kind`.
CREATE TABLE page_sections (
  id        INTEGER PRIMARY KEY,
  page_slug TEXT NOT NULL REFERENCES pages(slug) ON DELETE CASCADE,
  key       TEXT NOT NULL,
  kind      TEXT NOT NULL,
  sort      INTEGER NOT NULL DEFAULT 0,
  visible   INTEGER NOT NULL DEFAULT 1 CHECK (visible IN (0,1)),
  data      TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(data)),
  UNIQUE (page_slug, key)
);

CREATE TABLE marquee_items (
  id      INTEGER PRIMARY KEY,
  text    TEXT NOT NULL,
  href    TEXT,
  sort    INTEGER NOT NULL DEFAULT 0,
  visible INTEGER NOT NULL DEFAULT 1 CHECK (visible IN (0,1))
);

CREATE TABLE portfolio_items (
  id       INTEGER PRIMARY KEY,
  media_id INTEGER NOT NULL REFERENCES media(id),
  title    TEXT NOT NULL DEFAULT '',
  sort     INTEGER NOT NULL DEFAULT 0,
  featured INTEGER NOT NULL DEFAULT 0 CHECK (featured IN (0,1)),
  visible  INTEGER NOT NULL DEFAULT 1 CHECK (visible IN (0,1))
);
CREATE INDEX portfolio_items_media ON portfolio_items(media_id);

-- ---------------------------------------------------------------- people
CREATE TABLE staff (
  id            INTEGER PRIMARY KEY,
  name          TEXT NOT NULL,
  email         TEXT,
  bio           TEXT NOT NULL DEFAULT '',
  photo_id      INTEGER REFERENCES media(id),
  active        INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  legacy_amelia_ids TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(legacy_amelia_ids))
);

CREATE TABLE customers (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL,
  email      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  phone      TEXT,
  notes      TEXT NOT NULL DEFAULT '',
  square_customer_id TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

CREATE TABLE admin_users (
  id            INTEGER PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name          TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner','staff')),
  staff_id      INTEGER REFERENCES staff(id),
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

CREATE TABLE admin_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX admin_sessions_user ON admin_sessions(user_id);

-- ---------------------------------------------------------------- catalogue
-- kind: six_week (cohort-based), class (dated class with a start date), drop_in, private,
--       open_studio_session ($0 slot used by packages), pass
CREATE TABLE services (
  id               INTEGER PRIMARY KEY,
  slug             TEXT NOT NULL UNIQUE,
  name             TEXT NOT NULL,
  kind             TEXT NOT NULL CHECK (kind IN ('six_week','class','drop_in','private','open_studio_session','pass')),
  category         TEXT NOT NULL DEFAULT '',
  level            TEXT NOT NULL DEFAULT '',
  price_cents      INTEGER NOT NULL CHECK (price_cents >= 0),
  deposit_percent  INTEGER NOT NULL DEFAULT 0 CHECK (deposit_percent BETWEEN 0 AND 100),
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0),
  capacity         INTEGER NOT NULL CHECK (capacity > 0),
  description      TEXT NOT NULL DEFAULT '',
  page_slug        TEXT,
  image_id         INTEGER REFERENCES media(id),
  live             INTEGER NOT NULL DEFAULT 1 CHECK (live IN (0,1)),
  sort             INTEGER NOT NULL DEFAULT 0,
  legacy_amelia_id INTEGER UNIQUE
);

CREATE TABLE service_staff (
  service_id INTEGER NOT NULL REFERENCES services(id) ON DELETE CASCADE,
  staff_id   INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  PRIMARY KEY (service_id, staff_id)
);
CREATE INDEX service_staff_staff ON service_staff(staff_id);

-- Weekly bookable windows (open studio, drop-in, private classes...). weekday: 0=Sun..6=Sat
CREATE TABLE availability (
  id         INTEGER PRIMARY KEY,
  service_id INTEGER NOT NULL REFERENCES services(id) ON DELETE CASCADE,
  staff_id   INTEGER REFERENCES staff(id),
  weekday    INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  start_time TEXT NOT NULL,
  end_time   TEXT NOT NULL,
  CHECK (end_time > start_time)
);
CREATE INDEX availability_service ON availability(service_id, weekday);

-- One-off extra windows or closures. service_id NULL + closed=1 closes the whole studio that day.
CREATE TABLE availability_exceptions (
  id         INTEGER PRIMARY KEY,
  date       TEXT NOT NULL,
  service_id INTEGER REFERENCES services(id) ON DELETE CASCADE,
  staff_id   INTEGER REFERENCES staff(id),
  closed     INTEGER NOT NULL DEFAULT 0 CHECK (closed IN (0,1)),
  start_time TEXT,
  end_time   TEXT,
  note       TEXT NOT NULL DEFAULT ''
);
CREATE INDEX availability_exceptions_date ON availability_exceptions(date);

-- A 6-week (or dated) class run: weeks are start_date + 7*n days.
CREATE TABLE cohorts (
  id          INTEGER PRIMARY KEY,
  service_id  INTEGER NOT NULL REFERENCES services(id),
  start_date  TEXT NOT NULL,
  start_time  TEXT NOT NULL,
  weeks       INTEGER NOT NULL DEFAULT 6 CHECK (weeks BETWEEN 1 AND 52),
  capacity    INTEGER NOT NULL CHECK (capacity > 0),
  staff_id    INTEGER REFERENCES staff(id),
  short_info  TEXT NOT NULL DEFAULT '',
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed','cancelled')),
  UNIQUE (service_id, start_date, start_time)
);
CREATE INDEX cohorts_start ON cohorts(start_date);

-- Open studio packages. line: practice (work not kept), create (keep work), access (4h days), pass.
CREATE TABLE packages (
  id                       INTEGER PRIMARY KEY,
  slug                     TEXT NOT NULL UNIQUE,
  name                     TEXT NOT NULL,
  line                     TEXT NOT NULL CHECK (line IN ('practice','create','access')),
  time_of_day              TEXT NOT NULL CHECK (time_of_day IN ('morning','evening')),
  hours                    INTEGER NOT NULL CHECK (hours > 0),
  sessions                 INTEGER NOT NULL CHECK (sessions > 0),
  session_service_id       INTEGER NOT NULL REFERENCES services(id),
  price_cents              INTEGER NOT NULL CHECK (price_cents >= 0),
  -- all sessions must be used within N days of the first one (NULL = no window)
  sessions_within_days     INTEGER,
  -- unused sessions expire N days after purchase (NULL = never)
  expires_after_days       INTEGER,
  shelf_days_after_last    INTEGER,
  description              TEXT NOT NULL DEFAULT '',
  live                     INTEGER NOT NULL DEFAULT 1 CHECK (live IN (0,1)),
  sort                     INTEGER NOT NULL DEFAULT 0,
  legacy_amelia_id         INTEGER UNIQUE
);

-- Events (birthday parties, workshops). Occurrences are generated from the recurrence or added by hand.
CREATE TABLE events (
  id               INTEGER PRIMARY KEY,
  slug             TEXT NOT NULL UNIQUE,
  name             TEXT NOT NULL,
  family           TEXT NOT NULL DEFAULT '',
  price_cents      INTEGER NOT NULL CHECK (price_cents >= 0),
  price_unit       TEXT NOT NULL DEFAULT 'person' CHECK (price_unit IN ('person','booking')),
  deposit_percent  INTEGER NOT NULL DEFAULT 0 CHECK (deposit_percent BETWEEN 0 AND 100),
  capacity         INTEGER NOT NULL CHECK (capacity > 0),
  duration_minutes INTEGER NOT NULL DEFAULT 150,
  recurrence       TEXT CHECK (recurrence IN ('weekly','monthly')),
  recurrence_weekday INTEGER CHECK (recurrence_weekday BETWEEN 0 AND 6),
  recurrence_time  TEXT,
  waitlist         INTEGER NOT NULL DEFAULT 1 CHECK (waitlist IN (0,1)),
  staff_id         INTEGER REFERENCES staff(id),
  description      TEXT NOT NULL DEFAULT '',
  page_slug        TEXT,
  image_id         INTEGER REFERENCES media(id),
  live             INTEGER NOT NULL DEFAULT 1 CHECK (live IN (0,1)),
  legacy_amelia_id INTEGER UNIQUE
);

CREATE TABLE event_occurrences (
  id         INTEGER PRIMARY KEY,
  event_id   INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  date       TEXT NOT NULL,
  start_time TEXT NOT NULL,
  capacity   INTEGER NOT NULL CHECK (capacity > 0),
  status     TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed','cancelled')),
  UNIQUE (event_id, date, start_time)
);
CREATE INDEX event_occurrences_date ON event_occurrences(date);

-- ---------------------------------------------------------------- money
CREATE TABLE orders (
  id               INTEGER PRIMARY KEY,
  public_id        TEXT NOT NULL UNIQUE,
  customer_id      INTEGER NOT NULL REFERENCES customers(id),
  status           TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','part_paid','refunded','part_refunded','cancelled','expired')),
  subtotal_cents   INTEGER NOT NULL DEFAULT 0,
  discount_cents   INTEGER NOT NULL DEFAULT 0,
  tax_cents        INTEGER NOT NULL DEFAULT 0,
  total_cents      INTEGER NOT NULL DEFAULT 0,
  due_now_cents    INTEGER NOT NULL DEFAULT 0,
  paid_cents       INTEGER NOT NULL DEFAULT 0,
  refunded_cents   INTEGER NOT NULL DEFAULT 0,
  idempotency_key  TEXT NOT NULL UNIQUE,
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX orders_customer ON orders(customer_id);

CREATE TABLE payments (
  id                INTEGER PRIMARY KEY,
  order_id          INTEGER NOT NULL REFERENCES orders(id),
  provider          TEXT NOT NULL DEFAULT 'square' CHECK (provider IN ('square','gift_card','cash','other')),
  provider_ref      TEXT UNIQUE,
  amount_cents      INTEGER NOT NULL,
  status            TEXT NOT NULL CHECK (status IN ('pending','completed','failed','refunded','part_refunded')),
  refunded_cents    INTEGER NOT NULL DEFAULT 0,
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX payments_order ON payments(order_id);

-- ---------------------------------------------------------------- bookings
CREATE TABLE customer_packages (
  id             INTEGER PRIMARY KEY,
  customer_id    INTEGER NOT NULL REFERENCES customers(id),
  package_id     INTEGER NOT NULL REFERENCES packages(id),
  order_id       INTEGER REFERENCES orders(id),
  sessions_total INTEGER NOT NULL,
  first_session_date TEXT,
  expires_at     TEXT,
  status         TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','used','expired','cancelled')),
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX customer_packages_customer ON customer_packages(customer_id);

CREATE TABLE bookings (
  id                  INTEGER PRIMARY KEY,
  public_id           TEXT NOT NULL UNIQUE,
  customer_id         INTEGER NOT NULL REFERENCES customers(id),
  order_id            INTEGER REFERENCES orders(id),
  service_id          INTEGER REFERENCES services(id),
  cohort_id           INTEGER REFERENCES cohorts(id),
  event_occurrence_id INTEGER REFERENCES event_occurrences(id),
  customer_package_id INTEGER REFERENCES customer_packages(id),
  staff_id            INTEGER REFERENCES staff(id),
  date                TEXT NOT NULL,
  start_time          TEXT NOT NULL,
  end_time            TEXT NOT NULL,
  seats               INTEGER NOT NULL DEFAULT 1 CHECK (seats > 0),
  status              TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('held','confirmed','cancelled','waitlist','no_show','attended')),
  notes               TEXT NOT NULL DEFAULT '',
  gcal_event_id       TEXT,
  created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  cancelled_at        TEXT,
  -- every booking points at something bookable
  CHECK (service_id IS NOT NULL OR cohort_id IS NOT NULL OR event_occurrence_id IS NOT NULL)
);
CREATE INDEX bookings_customer ON bookings(customer_id);
CREATE INDEX bookings_date ON bookings(date, start_time);
CREATE INDEX bookings_cohort ON bookings(cohort_id) WHERE cohort_id IS NOT NULL;
CREATE INDEX bookings_occurrence ON bookings(event_occurrence_id) WHERE event_occurrence_id IS NOT NULL;
CREATE INDEX bookings_package ON bookings(customer_package_id) WHERE customer_package_id IS NOT NULL;
CREATE INDEX bookings_order ON bookings(order_id);

-- ---------------------------------------------------------------- gift cards & coupons
-- kind: purchased (never expires, taxed=no) or reward (free open-studio code from a 6-week class)
CREATE TABLE gift_cards (
  id                INTEGER PRIMARY KEY,
  code              TEXT NOT NULL UNIQUE COLLATE NOCASE,
  kind              TEXT NOT NULL CHECK (kind IN ('purchased','reward','manual')),
  initial_cents     INTEGER NOT NULL DEFAULT 0,
  balance_cents     INTEGER NOT NULL DEFAULT 0 CHECK (balance_cents >= 0),
  -- reward codes: which package they unlock (morning/evening practice)
  reward_time_of_day TEXT CHECK (reward_time_of_day IN ('morning','evening')),
  reward_source_booking_id INTEGER REFERENCES bookings(id),
  purchaser_customer_id INTEGER REFERENCES customers(id),
  recipient_name    TEXT,
  recipient_email   TEXT,
  message           TEXT,
  deliver_on        TEXT,
  order_id          INTEGER REFERENCES orders(id),
  expires_at        TEXT,
  status            TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','used','expired','void')),
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX gift_cards_purchaser ON gift_cards(purchaser_customer_id);

CREATE TABLE gift_card_ledger (
  id           INTEGER PRIMARY KEY,
  gift_card_id INTEGER NOT NULL REFERENCES gift_cards(id),
  order_id     INTEGER REFERENCES orders(id),
  delta_cents  INTEGER NOT NULL,
  reason       TEXT NOT NULL,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX gift_card_ledger_card ON gift_card_ledger(gift_card_id);

CREATE TABLE coupons (
  id            INTEGER PRIMARY KEY,
  code          TEXT NOT NULL UNIQUE COLLATE NOCASE,
  percent_off   INTEGER CHECK (percent_off BETWEEN 1 AND 100),
  amount_off_cents INTEGER CHECK (amount_off_cents > 0),
  max_uses      INTEGER,
  used          INTEGER NOT NULL DEFAULT 0,
  starts_at     TEXT,
  expires_at    TEXT,
  active        INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  CHECK ((percent_off IS NULL) <> (amount_off_cents IS NULL))
);

-- ---------------------------------------------------------------- messages, email, jobs
CREATE TABLE messages (
  id         INTEGER PRIMARY KEY,
  form       TEXT NOT NULL CHECK (form IN ('contact','feedback','glaze_lab','mentorship')),
  name       TEXT,
  email      TEXT,
  phone      TEXT,
  body       TEXT NOT NULL DEFAULT '',
  read_at    TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX messages_created ON messages(created_at);

CREATE TABLE email_templates (
  id          INTEGER PRIMARY KEY,
  trigger     TEXT NOT NULL,
  audience    TEXT NOT NULL CHECK (audience IN ('customer','staff')),
  name        TEXT NOT NULL,
  subject     TEXT NOT NULL,
  html        TEXT NOT NULL,
  -- empty = applies to everything for this trigger; otherwise only these services
  service_ids TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(service_ids)),
  send_time   TEXT,
  send_after_minutes INTEGER,
  enabled     INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  legacy_amelia_id INTEGER UNIQUE
);
CREATE INDEX email_templates_trigger ON email_templates(trigger);

-- Outbox: emails and calendar sync are queued in the same transaction as the booking,
-- then delivered by the worker/cron with retries. dedupe_key prevents double sends.
CREATE TABLE outbox (
  id              INTEGER PRIMARY KEY,
  kind            TEXT NOT NULL CHECK (kind IN ('email','gcal_upsert','gcal_delete')),
  dedupe_key      TEXT NOT NULL UNIQUE,
  payload         TEXT NOT NULL CHECK (json_valid(payload)),
  status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed')),
  attempts        INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  last_error      TEXT,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX outbox_due ON outbox(status, next_attempt_at);

CREATE TABLE audit_log (
  id         INTEGER PRIMARY KEY,
  actor      TEXT NOT NULL,
  action     TEXT NOT NULL,
  entity     TEXT NOT NULL,
  entity_id  TEXT,
  detail     TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(detail)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX audit_log_entity ON audit_log(entity, entity_id);
