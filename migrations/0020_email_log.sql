-- Email log and resend (Dec 2026): like Amelia's and LatePoint's notification log.
-- Only new columns and one new table: existing rows and CHECK rules stay exactly as they were.

-- What was actually sent: [{ "to": "...", "subject": "..." }] (empty list = nothing needed sending), and when.
ALTER TABLE outbox ADD COLUMN sent_info TEXT CHECK (sent_info IS NULL OR json_valid(sent_info));
ALTER TABLE outbox ADD COLUMN sent_at TEXT;
-- A "Resend" makes a new row pointing at the one it copies, so the history stays complete.
ALTER TABLE outbox ADD COLUMN resent_from INTEGER;
-- Who pressed Resend / Try again (admin email), shown in the log.
ALTER TABLE outbox ADD COLUMN requested_by TEXT;
-- Work lock, kept apart from next_attempt_at so "Send now" can never make two runs send the same email.
ALTER TABLE outbox ADD COLUMN lease_until TEXT;

-- The website's mailbox login when it is set in the admin (Settings → Connections) instead of in Cloudflare.
-- Values are encrypted (AES-GCM with the Worker secret GOOGLE_TOKEN_KEY) and are never shown again.
CREATE TABLE IF NOT EXISTS site_secrets (
  name       TEXT PRIMARY KEY CHECK (name IN ('SMTP_USER', 'SMTP_PASSWORD')),
  sealed     TEXT NOT NULL CHECK (sealed LIKE 'v1.%'),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  updated_by TEXT NOT NULL
);
