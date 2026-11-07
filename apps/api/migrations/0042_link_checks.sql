-- Source links that don't open (the owner's ask of 7 Nov 2026). The worker checks each bank
-- question's source link(s) about once a week; the Question bank page marks the broken ones and
-- can show only those. The question robot's links are checked before they are taken.
ALTER TABLE bank_questions
  ADD COLUMN link_status     text CHECK (link_status IN ('ok', 'broken', 'unsure')),
  ADD COLUMN link_detail     text CHECK (char_length(link_detail) <= 200),
  ADD COLUMN link_checked_at timestamptz;
CREATE INDEX bank_questions_link_check_idx ON bank_questions (link_checked_at NULLS FIRST)
  WHERE removed_at IS NULL;
