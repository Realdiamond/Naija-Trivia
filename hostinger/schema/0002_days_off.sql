-- MariaDB twin of migrations/0023_days_off.sql (Cloudflare D1).
-- Days off: the whole studio, one employee, or one service. One day or a date range, all day or certain hours,
-- once or repeating (every year / month / week), plus ready-made holidays whose date is worked out each year.
-- Customers only see the day or time as not available; the reason (`name`) is for staff only.
CREATE TABLE IF NOT EXISTS `days_off` (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  scope VARCHAR(16) NOT NULL DEFAULT 'studio' CHECK (scope IN ('studio','staff','service')),
  staff_id BIGINT,
  service_id BIGINT,
  name TEXT NOT NULL DEFAULT '',
  repeats VARCHAR(16) NOT NULL DEFAULT 'none' CHECK (repeats IN ('none','yearly','monthly','weekly','holiday')),
  start_date VARCHAR(32) NOT NULL,
  end_date VARCHAR(32) NOT NULL,
  until_date VARCHAR(32),
  start_time VARCHAR(8),
  end_time VARCHAR(8),
  holiday VARCHAR(64) UNIQUE,
  enabled BIGINT NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  created_by BIGINT,
  created_at TEXT NOT NULL DEFAULT (DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%dT%H:%i:%sZ')),
  CHECK (end_date >= start_date),
  CHECK ((start_time IS NULL AND end_time IS NULL) OR (start_time IS NOT NULL AND end_time IS NOT NULL AND end_time > start_time)),
  CHECK (scope <> 'staff' OR staff_id IS NOT NULL),
  CHECK (scope <> 'service' OR service_id IS NOT NULL),
  CHECK (repeats <> 'holiday' OR holiday IS NOT NULL),
  FOREIGN KEY (`staff_id`) REFERENCES `staff`(`id`) ON DELETE CASCADE,
  FOREIGN KEY (`service_id`) REFERENCES `services`(`id`) ON DELETE CASCADE,
  FOREIGN KEY (`created_by`) REFERENCES `admin_users`(`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;
CREATE INDEX IF NOT EXISTS `days_off_staff` ON `days_off` (`staff_id`);
CREATE INDEX IF NOT EXISTS `days_off_service` ON `days_off` (`service_id`);

-- Closed days made on the old "Closed days" page become one-off days off.
INSERT INTO `days_off` (scope, service_id, name, start_date, end_date)
  SELECT CASE WHEN service_id IS NULL THEN 'studio' ELSE 'service' END, service_id, note, date, date FROM `availability_exceptions` WHERE closed = 1;
DELETE FROM `availability_exceptions` WHERE closed = 1;

-- Ready-made holidays (Canada and Manitoba). All switched off until the owner switches them on.
INSERT IGNORE INTO `days_off` (scope, name, repeats, start_date, end_date, holiday, enabled) VALUES
  ('studio', 'New Year''s Day', 'holiday', '2026-01-01', '2026-01-01', 'new_year', 0),
  ('studio', 'Louis Riel Day', 'holiday', '2026-01-01', '2026-01-01', 'louis_riel', 0),
  ('studio', 'Good Friday', 'holiday', '2026-01-01', '2026-01-01', 'good_friday', 0),
  ('studio', 'Easter Sunday', 'holiday', '2026-01-01', '2026-01-01', 'easter_sunday', 0),
  ('studio', 'Easter Monday', 'holiday', '2026-01-01', '2026-01-01', 'easter_monday', 0),
  ('studio', 'Mother''s Day', 'holiday', '2026-01-01', '2026-01-01', 'mothers_day', 0),
  ('studio', 'Victoria Day', 'holiday', '2026-01-01', '2026-01-01', 'victoria_day', 0),
  ('studio', 'Father''s Day', 'holiday', '2026-01-01', '2026-01-01', 'fathers_day', 0),
  ('studio', 'Canada Day', 'holiday', '2026-01-01', '2026-01-01', 'canada_day', 0),
  ('studio', 'Terry Fox Day (Civic Holiday)', 'holiday', '2026-01-01', '2026-01-01', 'civic_holiday', 0),
  ('studio', 'Labour Day', 'holiday', '2026-01-01', '2026-01-01', 'labour_day', 0),
  ('studio', 'National Day for Truth and Reconciliation', 'holiday', '2026-01-01', '2026-01-01', 'truth_reconciliation', 0),
  ('studio', 'Thanksgiving', 'holiday', '2026-01-01', '2026-01-01', 'thanksgiving', 0),
  ('studio', 'Halloween', 'holiday', '2026-01-01', '2026-01-01', 'halloween', 0),
  ('studio', 'Remembrance Day', 'holiday', '2026-01-01', '2026-01-01', 'remembrance_day', 0),
  ('studio', 'Christmas Eve', 'holiday', '2026-01-01', '2026-01-01', 'christmas_eve', 0),
  ('studio', 'Christmas Day', 'holiday', '2026-01-01', '2026-01-01', 'christmas_day', 0),
  ('studio', 'Boxing Day', 'holiday', '2026-01-01', '2026-01-01', 'boxing_day', 0),
  ('studio', 'New Year''s Eve', 'holiday', '2026-01-01', '2026-01-01', 'new_years_eve', 0);

-- Employees may add and change their own days off (the owner can switch this off in Settings → Days off).
INSERT IGNORE INTO `settings` (`key`, value) VALUES ('days_off', '{"staff_can_manage":true}');
