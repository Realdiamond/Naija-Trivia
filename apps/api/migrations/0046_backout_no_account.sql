-- "What stopped you?" asks after every way of backing out of paying (the owner's ask of 8 Nov
-- 2026), including the "sign in to buy" question, so a guest can say they don't want an account.
ALTER TABLE payment_backouts DROP CONSTRAINT IF EXISTS payment_backouts_reason_check;
ALTER TABLE payment_backouts ADD CONSTRAINT payment_backouts_reason_check
  CHECK (reason IN ('too_expensive', 'no_card', 'payment_failed', 'just_looking', 'no_account', 'other'));
