-- Security (December 2026), from the "5 signs your app has been hacked" checklist (docs/SECURITY-5-SIGNS.md):
--  sign 1  sign-ins record the device; 2-step login (authenticator app + backup codes); alerts on new devices and lock-outs
--  sign 2  owners can read the activity log; sensitive changes email the owners
--  sign 3  errors, slow pages and the scheduled job are counted, shown on the dashboard and emailed when something is wrong
--  sign 4  every signed-in device is listed and can be signed out; unused sessions expire after 3 days

-- what kind of device tried to sign in ("Chrome on Android"; never the full browser string) and how it ended
ALTER TABLE login_attempts ADD COLUMN device TEXT;
ALTER TABLE login_attempts ADD COLUMN result TEXT CHECK (result IS NULL OR result IN ('ok','wrong_password','locked','code_needed','wrong_code'));

-- signed-in devices: `sid` is a short public id used by the "Sign out" buttons (the token itself is never stored)
ALTER TABLE admin_sessions ADD COLUMN sid TEXT;
ALTER TABLE admin_sessions ADD COLUMN device TEXT;
ALTER TABLE admin_sessions ADD COLUMN ip TEXT;
ALTER TABLE admin_sessions ADD COLUMN last_seen_at TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS admin_sessions_sid ON admin_sessions(sid);

-- 2-step login. The authenticator secret is encrypted (same key as the other stored secrets) and tied to the user.
-- totp_on_at NULL with a secret = set-up started but not confirmed yet.
ALTER TABLE admin_users ADD COLUMN totp_sealed TEXT CHECK (totp_sealed IS NULL OR totp_sealed LIKE 'v1.%');
ALTER TABLE admin_users ADD COLUMN totp_on_at TEXT;
ALTER TABLE admin_users ADD COLUMN totp_last_step INTEGER;        -- each code works only once
ALTER TABLE admin_users ADD COLUMN backup_codes TEXT CHECK (backup_codes IS NULL OR json_valid(backup_codes)); -- SHA-256 of unused codes

-- devices that have signed in before (a random cookie, stored hashed). A sign-in from any other device emails the person.
CREATE TABLE IF NOT EXISTS admin_devices (
  user_id       INTEGER NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  device_hash   TEXT NOT NULL,
  label         TEXT NOT NULL,
  first_seen_at TEXT NOT NULL,
  last_seen_at  TEXT NOT NULL,
  PRIMARY KEY (user_id, device_hash)
);

-- password accepted, waiting for the 2-step code (10 minutes, 5 tries)
CREATE TABLE IF NOT EXISTS login_challenges (
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  attempt_id INTEGER,
  tries      INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL
);

-- problems per hour: unhandled errors and slow pages (paths only, never personal data)
CREATE TABLE IF NOT EXISTS site_health (
  hour        TEXT NOT NULL,                       -- 2026-12-08T17 (UTC)
  kind        TEXT NOT NULL CHECK (kind IN ('error','slow')),
  n           INTEGER NOT NULL DEFAULT 0,
  last_path   TEXT,
  last_detail TEXT,
  last_at     TEXT,
  PRIMARY KEY (hour, kind)
);

-- small facts the site keeps about itself: when the scheduled job last ran, when an alert was last sent
CREATE TABLE IF NOT EXISTS site_state (
  name       TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS audit_log_created ON audit_log(created_at);
CREATE INDEX IF NOT EXISTS login_attempts_created ON login_attempts(created_at);
