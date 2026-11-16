-- Booking shortcuts ("Book 6 Weeks Class below / Book now") shown at the top of the homepage.
-- The owner edits them in the admin dashboard; each one has an ad link /go/<slug>.

CREATE TABLE shortcuts (
  id           INTEGER PRIMARY KEY,
  slug         TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (slug GLOB '[a-z0-9]*' AND slug NOT GLOB '*[^a-z0-9-]*' AND length(slug) BETWEEN 2 AND 40),
  heading      TEXT NOT NULL CHECK (length(heading) BETWEEN 1 AND 80),
  detail       TEXT NOT NULL DEFAULT '' CHECK (length(detail) <= 140),
  button_label TEXT NOT NULL DEFAULT 'Book now' CHECK (length(button_label) BETWEEN 1 AND 30),
  -- where the Book button goes: a path on this site (/classes/hand-building) or a full https:// URL
  target_url   TEXT NOT NULL CHECK (target_url GLOB '/*' OR target_url GLOB 'https://*'),
  image_id     INTEGER REFERENCES media(id),
  -- optional date window (studio-local YYYY-MM-DD, inclusive); NULL = no limit
  starts_on    TEXT,
  ends_on      TEXT,
  sort         INTEGER NOT NULL DEFAULT 0,
  visible      INTEGER NOT NULL DEFAULT 1 CHECK (visible IN (0,1)),
  ad_visits    INTEGER NOT NULL DEFAULT 0,
  book_clicks  INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  updated_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  CHECK (starts_on IS NULL OR ends_on IS NULL OR ends_on >= starts_on)
);
CREATE INDEX shortcuts_sort ON shortcuts(visible, sort);

-- One-time link that lets the owner choose a password the first time (no password is ever sent by email/chat).
CREATE TABLE admin_setup_tokens (
  token_hash TEXT PRIMARY KEY,
  email      TEXT NOT NULL COLLATE NOCASE,
  name       TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at    TEXT
);

CREATE TABLE login_attempts (
  id         INTEGER PRIMARY KEY,
  email      TEXT NOT NULL COLLATE NOCASE,
  ok         INTEGER NOT NULL CHECK (ok IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX login_attempts_email ON login_attempts(email, created_at);

-- The two shortcuts from the current site.
INSERT INTO shortcuts (slug, heading, detail, button_label, target_url, sort) VALUES
  ('6-week-class', 'Book a 6-week wheel throwing class', 'Beginner and intermediate classes, one session a week', 'Book now', '/classes/wheel-throwing', 0),
  ('hand-building', 'Book a hand building class', 'No wheel needed — all levels welcome', 'Book now', '/classes/hand-building', 1);
