-- Staff hear about more (the owner's ask of 7 Nov 2026): every report on a player or a question,
-- every message to support, and every payment someone backs out of, with the reason they gave.
-- Each kind can be switched off per person in the Staff tab's settings, like the others.
ALTER TABLE staff_alerts DROP CONSTRAINT staff_alerts_kind_check;
ALTER TABLE staff_alerts ADD CONSTRAINT staff_alerts_kind_check CHECK (kind IN (
  'problem', 'signup', 'player_report', 'question_report', 'support',
  'payment_opened', 'payment_started', 'payment_cancelled', 'payment_paid'));

-- Why someone stopped paying, when the shop asked and they answered (or the store said the
-- payment failed). Staff see the reasons on the console's Commerce page. Kept 13 months
-- (jobs/retention.ts), deleted with the account (compliance/erase.ts).
CREATE TABLE payment_backouts (
  id          bigserial PRIMARY KEY,
  user_id     text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sku         text CHECK (char_length(sku) <= 40),
  reason      text NOT NULL CHECK (reason IN ('too_expensive', 'no_card', 'payment_failed', 'just_looking', 'other')),
  note        text CHECK (char_length(note) <= 300),
  created_at  timestamptz NOT NULL
);
CREATE INDEX payment_backouts_created ON payment_backouts (created_at DESC);
CREATE INDEX payment_backouts_user ON payment_backouts (user_id);
