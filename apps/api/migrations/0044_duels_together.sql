-- Both players of a duel play at the same time (the owner's ask of 8 Nov 2026): a round opens
-- once its category is picked, and each player has 24 hours for it from when they could start.
-- 'playing' replaces the turn-by-turn steps (0045 moves the duels in them). Each round keeps
-- when it opened, each duel when seat B was taken and each player's own deadline (for the
-- reminders, 6 h and 1 h before; both players may have one at the same time).
ALTER TYPE duel_state ADD VALUE IF NOT EXISTS 'playing' AFTER 'created';

ALTER TABLE duel_rounds ADD COLUMN opened_at timestamptz;
ALTER TABLE duels
  ADD COLUMN b_joined_at timestamptz,
  ADD COLUMN deadline_a timestamptz,
  ADD COLUMN deadline_b timestamptz;

-- Duels already under way: their picked rounds count as opened now (a fresh 24 hours), and a
-- seated B as having joined when the duel was made.
UPDATE duel_rounds r SET opened_at = now()
  FROM duels d
 WHERE d.id = r.duel_id AND r.category_id IS NOT NULL AND r.round_no <= 3
   AND d.state IN ('created', 'wait_b_r1r2', 'wait_a_r2r3', 'wait_b_r3');
UPDATE duels SET b_joined_at = created_at WHERE player_b IS NOT NULL;

ALTER TABLE duel_reminders DROP CONSTRAINT duel_reminders_pkey;
ALTER TABLE duel_reminders ADD PRIMARY KEY (duel_id, turn_deadline, stage, user_id);
ALTER TABLE duel_reminders DROP CONSTRAINT IF EXISTS duel_reminders_stage_check;
ALTER TABLE duel_reminders ADD CONSTRAINT duel_reminders_stage_check
  CHECK (stage IN ('24h', '4h', '6h', '1h'));
