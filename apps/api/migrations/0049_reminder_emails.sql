-- Welcome and reminder emails, and the nudges that bring players back (the owner's ask of 10 Nov
-- 2026; OK'd mock-up). A player who signs in with Google (a verified address) or an email code
-- has their address kept here, for these emails only; sign-in codes still go to the address the
-- player types. Players switch reminder emails off in Settings or with the link in every email.
ALTER TABLE users
  ADD COLUMN email             citext CHECK (char_length(email) <= 254),
  ADD COLUMN email_reminders   boolean NOT NULL DEFAULT true,
  -- Set when an account is made with an address; cleared when the welcome goes (or can't).
  ADD COLUMN welcome_due_at    timestamptz,
  -- The last welcome or reminder email: at most one a week.
  ADD COLUMN reminder_email_at timestamptz,
  -- The last "we miss you" nudge (push and/or email): one per time away.
  ADD COLUMN comeback_at       timestamptz;

-- Players who already signed in with an email code have their address.
UPDATE users u SET email = lower(i.subject)
  FROM auth_identities i
 WHERE i.user_id = u.id AND i.provider = 'email' AND u.email IS NULL AND u.deleted_at IS NULL;

-- The worker looks for players away for a few days, and for welcomes waiting.
CREATE INDEX users_last_seen ON users (last_seen_at) WHERE deleted_at IS NULL;
CREATE INDEX users_welcome_due ON users (welcome_due_at) WHERE welcome_due_at IS NOT NULL;
