-- "Type your password again" for risky admin actions (managing admin users, 2-step login, exports, imports).
-- A sign-in with the password counts for 15 minutes; after that the password is asked again.
ALTER TABLE admin_sessions ADD COLUMN confirmed_until TEXT;
