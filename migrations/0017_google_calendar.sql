-- "Connect Google Calendar" (sign in with Google) for the studio and for each instructor.

-- One row per connected Google account. owner = 'studio' or 'staff:<staff id>'.
-- The long-lived Google token is stored encrypted (AES-GCM; the key is a Worker secret, never in the database).
CREATE TABLE IF NOT EXISTS calendar_connections (
  id                INTEGER PRIMARY KEY,
  owner             TEXT NOT NULL UNIQUE,
  staff_id          INTEGER REFERENCES staff(id) ON DELETE CASCADE,
  google_email      TEXT NOT NULL,
  refresh_token_enc TEXT NOT NULL,
  calendar_id       TEXT NOT NULL DEFAULT 'primary',
  calendar_name     TEXT NOT NULL DEFAULT '',
  block_busy        INTEGER NOT NULL DEFAULT 0 CHECK (block_busy IN (0,1)),
  -- pending = connected through an instructor's link and waiting for the owner to approve it
  status            TEXT NOT NULL DEFAULT 'ok' CHECK (status IN ('ok','broken','pending')),
  last_error        TEXT,
  busy_synced_at    TEXT,
  connected_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  connected_by      TEXT
);

-- Which Google event belongs to which booking, per connected calendar.
CREATE TABLE IF NOT EXISTS calendar_events (
  booking_id    INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  connection_id INTEGER NOT NULL REFERENCES calendar_connections(id) ON DELETE CASCADE,
  event_id      TEXT NOT NULL,
  PRIMARY KEY (booking_id, connection_id)
);

-- Times a connected person is busy in their own calendar (start/end only, no titles), refreshed by the timer.
-- Bookable times that overlap are not offered. Events this website created are never counted.
CREATE TABLE IF NOT EXISTS calendar_busy (
  connection_id INTEGER NOT NULL REFERENCES calendar_connections(id) ON DELETE CASCADE,
  start_utc     TEXT NOT NULL,
  end_utc       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS calendar_busy_conn ON calendar_busy(connection_id, start_utc);

-- A sign-in that is in progress (10 minutes, one use). Only hashes are stored.
CREATE TABLE IF NOT EXISTS oauth_states (
  state_hash TEXT PRIMARY KEY,
  nonce_hash TEXT NOT NULL,
  owner      TEXT NOT NULL,
  actor      TEXT NOT NULL,
  link_hash  TEXT,
  verifier   TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

-- One-time links the owner sends to an instructor so they can connect their own calendar without an admin login.
CREATE TABLE IF NOT EXISTS calendar_links (
  token_hash TEXT PRIMARY KEY,
  staff_id   INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  used_at    TEXT,
  created_by TEXT
);
