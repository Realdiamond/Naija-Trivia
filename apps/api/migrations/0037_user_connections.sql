-- Where players connect from (the owner's ask of 6 Nov 2026): each IP address a player's app or
-- browser used, with its country and, for Nigerian addresses, the state (DB-IP Lite, looked up
-- on our server; src/geo/ipLocation.ts). Written when a session starts or is renewed. Staff see it
-- on the player's Devices tab. Kept 180 days after the address was last used (jobs/retention.ts)
-- and deleted with the account (compliance/erase.ts).
CREATE TABLE user_connections (
  user_id       text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ip            inet NOT NULL,
  country       char(2) CHECK (country ~ '^[A-Z]{2}$'),
  state         char(2) CHECK (state ~ '^[A-Z]{2}$'),
  first_seen_at timestamptz NOT NULL,
  last_seen_at  timestamptz NOT NULL CHECK (last_seen_at >= first_seen_at),
  times         integer NOT NULL DEFAULT 1 CHECK (times > 0),
  PRIMARY KEY (user_id, ip)
);

-- Other players on the same address (several accounts, one person), and the retention job.
CREATE INDEX user_connections_ip ON user_connections (ip, last_seen_at);
CREATE INDEX user_connections_last_seen ON user_connections (last_seen_at);
