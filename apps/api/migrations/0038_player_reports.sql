-- Players reporting players (doc 10 §1: report and block; the owner's ask of 7 Nov 2026). A
-- report says why (a rude name, cheating, bullying, something else), where it was made and,
-- optionally, a note. One open report per reporter and player: reporting again updates it.
-- Moderators work through them on the console's Player reports page and close all of a player's
-- open reports at once, as acted on or as nothing in it. The reported player is never told who.
-- Closed reports are kept a year (jobs/retention.ts); a deleted account takes the reports about
-- it, and its own reports lose their link to it (compliance/erase.ts).
CREATE TABLE player_reports (
  id           bigserial PRIMARY KEY,
  reported_id  text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reporter_id  text REFERENCES users(id) ON DELETE SET NULL,
  reason       text NOT NULL CHECK (reason IN ('username', 'cheating', 'harassment', 'other')),
  note         text CHECK (char_length(note) <= 300),
  place        text NOT NULL CHECK (place IN ('profile', 'duel', 'friends')),
  -- The duel it was made from, so a moderator can look at the game.
  ref          text CHECK (char_length(ref) <= 64),
  created_at   timestamptz NOT NULL,
  status       text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'actioned', 'dismissed')),
  review_note  text CHECK (char_length(review_note) <= 500),
  reviewed_by  text REFERENCES admin_users(id) ON DELETE SET NULL,
  reviewed_at  timestamptz,
  CHECK ((status = 'open') = (reviewed_at IS NULL)),
  CHECK (reporter_id IS NULL OR reporter_id <> reported_id)
);
CREATE UNIQUE INDEX player_reports_open_pair ON player_reports (reporter_id, reported_id) WHERE status = 'open';
CREATE INDEX player_reports_open ON player_reports (reported_id) WHERE status = 'open';
CREATE INDEX player_reports_reported ON player_reports (reported_id, created_at DESC);
CREATE INDEX player_reports_reviewed ON player_reports (reviewed_at) WHERE status <> 'open';
