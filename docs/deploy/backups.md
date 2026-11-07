# Database backups

Every night at 02:47 Lagos time the **Back up the database** workflow
(`.github/workflows/backup.yml`) copies the game's database, encrypts the copy, proves it can be
restored, and keeps it in Cloudflare R2 for 30 days (the owner's ask of 7 Nov 2026). GitHub emails
the owner if a night fails.

| | |
|---|---|
| What | The whole game database (`pg_dump`, custom format): accounts, questions, the bank, duels, coins, everything. And the settings of the game and the console on Heroku (their secret keys), as `sheyyousabi-settings-YYYY-MM-DD.json.gpg` |
| Not in it | The code: GitHub is its home, and Heroku only runs a copy. Redis: live party rooms, rate limits and staff logins, all temporary |
| Where | Cloudflare R2, bucket `sheyyousabi-backups`, Western Europe, `daily/sheyyousabi-YYYY-MM-DD.dump.gpg` |
| Encrypted | AES-256 with `BACKUP_PASSPHRASE` (gpg). Without the passphrase nobody can open a copy |
| Checked | Each copy is decrypted and restored into a throwaway Postgres; it counts only if the main tables come back whole |
| Kept | 30 days, then deleted, so a deleted account is gone from the backups within 30 days too (doc 10 §3.1) |

## Setting it up (once)

1. **Cloudflare R2**: R2 Object Storage → **Create bucket** `sheyyousabi-backups`, location
   Western Europe. Cloudflare may ask for a card to switch R2 on; the copies stay well inside the
   free 10 GB.
2. **R2 → Manage API tokens → Create API token**: Object Read & Write, for that bucket only. Note
   the Access Key ID, the Secret Access Key and the Account ID.
3. **A passphrase**: five or more random words, kept in the owner's password manager. Losing it
   means losing every backup.
4. **GitHub → the repository → Settings → Secrets and variables → Actions → New repository secret**:
   `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `BACKUP_PASSPHRASE`. Never in chat or
   in the repository. (`HEROKU_API_KEY` is already there.)
5. **Actions → Back up the database → Run workflow** once to check. The run's summary shows the
   restore check and the copy it saved. Scheduled runs only run from `main`.

## Restoring

Only when the database is lost or damaged, and with the owner's go-ahead: a restore replaces what
is there.

1. Download the copy from R2 (Cloudflare → R2 → `sheyyousabi-backups` → `daily/` → the date →
   Download).
2. Decrypt it on a computer with gpg and Postgres tools of the database's version:
   `gpg --decrypt --output backup.dump sheyyousabi-YYYY-MM-DD.dump.gpg` (it asks for the passphrase).
3. Put the game in maintenance (LiveOps status banner), then restore into the Heroku database:
   `pg_restore --clean --if-exists --no-owner --no-acl --dbname "$DATABASE_URL" backup.dump`
   (`DATABASE_URL` from `heroku config:get DATABASE_URL --app sheyyousabi-staging`).
4. Restart the app (`heroku ps:restart --app sheyyousabi-staging`), check `/health`, play a duel,
   take the banner down. Delete `backup.dump` from the computer.

Anything that happened after the copy was made (that night, 02:47) is lost; say so to players if it
matters.

## Rebuilding everything (Heroku gone, or the apps deleted)

The code is on GitHub, the data and the settings are in R2: nothing else is needed.

1. Download the newest `sheyyousabi-YYYY-MM-DD.dump.gpg` and `sheyyousabi-settings-YYYY-MM-DD.json.gpg`
   from R2 and decrypt both with the passphrase (`gpg --decrypt --output …`).
2. Create the game app (`heroku create <name> --region eu`) and put back its settings from the
   settings file, **except** `DATABASE_URL` and `REDIS_URL` (and other add-on addresses), which the
   new add-ons bring. Keeping the old `JWT_PRIVATE_KEY`/`JWT_PUBLIC_KEY` keeps every player signed
   in; `VAPID_PRIVATE_KEY` keeps web notifications working.
3. Run **Set up and deploy Heroku app** (kind game, the new app's name). It adds the database and
   Redis, keeps the keys you put back, and deploys from GitHub.
4. Restore the database copy into the new database (step 3 of Restoring above), then do the same
   for the console (kind admin) with its settings.
5. Point the domain's DNS at the new app (the setup prints the records) and check `/health`.

On another host the steps are the same in spirit: a Postgres 16+ database, a Redis, the settings
file as environment variables, and the code from GitHub.
