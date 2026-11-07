-- The question robot (the owner's ask of 7 Nov 2026): a daily routine researches questions for
-- every category and sends them to the Question bank, and can do nothing else. It signs in with
-- a robot key an owner makes on the console. The key opens only /robot/bank/* (read the bank's
-- questions, add drafts "to check"); nothing it adds reaches the game until staff approve it and
-- an editor adds it to the game. The key is shown once; only its hash is kept.
CREATE TABLE robot_keys (
  id            text PRIMARY KEY,
  name          text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 60),
  key_hash      text NOT NULL UNIQUE CHECK (key_hash ~ '^[0-9a-f]{64}$'),   -- sha256 of the key
  prefix        text NOT NULL CHECK (char_length(prefix) <= 12),           -- its first characters, to tell keys apart
  created_by    text NOT NULL REFERENCES admin_users(id),
  created_at    timestamptz NOT NULL,
  last_used_at  timestamptz,
  revoked_at    timestamptz,
  revoked_by    text REFERENCES admin_users(id)
);

-- Which key wrote a bank question (null: it came from the question-bank branch). Robot rows have
-- source_file 'robot', so the branch's sync never compares or removes them.
ALTER TABLE bank_questions ADD COLUMN robot_key_id text REFERENCES robot_keys(id);
CREATE INDEX bank_questions_robot_idx ON bank_questions (robot_key_id, first_seen_at) WHERE robot_key_id IS NOT NULL;

-- Staff hear when the robot adds questions, like the other alerts (switchable per person).
ALTER TABLE staff_alerts DROP CONSTRAINT staff_alerts_kind_check;
ALTER TABLE staff_alerts ADD CONSTRAINT staff_alerts_kind_check CHECK (kind IN (
  'problem', 'signup', 'player_report', 'question_report', 'support',
  'payment_opened', 'payment_started', 'payment_cancelled', 'payment_paid', 'bank_robot'));
