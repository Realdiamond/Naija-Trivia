# Pottery by Tolu on Hostinger

The same website as the Cloudflare version, running on the studio's own Hostinger plan (Single Web Hosting, paid to 2030)
as a **Node.js app** with a **MariaDB (MySQL) database**. Branch: `potterybytolu-hostinger`. The Cloudflare version
(branch `potterybytolu-rebuild`) keeps working; both are built from the same site code in `src/`.

Status (9 December 2026): built and fully tested on a copy of Hostinger's setup (Node 22 + MariaDB 10.11). **Not installed
on Hostinger yet.** The items marked ☐ in "Before installing" must be checked in hPanel first.

## How it works

| On Cloudflare | On Hostinger | Code |
|---|---|---|
| Worker runs `src/index.tsx` | Node.js server runs the same `src/index.tsx` | `hostinger/src/server.ts` |
| D1 database (SQLite) | MariaDB database; each query is translated when first used | `hostinger/src/d1.ts`, `hostinger/src/sql.ts` |
| R2 photo storage | A photo folder on disk, **outside** `public_html` and outside the app folder | `hostinger/src/bucket.ts` |
| Email through Cloudflare sockets | Email through Node (same Hostinger mailbox, STARTTLS, certificates checked) | `hostinger/src/sockets.ts` |
| Scheduled job every 5 minutes | hPanel cron job calls `/__cron` every 5 minutes; also runs by itself while the site has visitors | `server.ts` |
| Code only changes by deploy | Site checks its own files every 5 minutes and emails the owners about changes | `hostinger/src/integrity.ts` |

The build turns all of it into **one file**, `hostinger/dist/server.mjs` (about 3 MB, readable), plus a `package.json`
with no dependencies. Nothing needs to be installed on Hostinger.

What the site does is identical: the same pages (checked byte for byte), bookings, payments, gift cards, admin,
emails, Google Calendar, 2-step login.

## Before installing (check in hPanel, with the owner)

- ☐ **Node.js apps on Single Web Hosting.** Hostinger's docs say every Web Hosting plan can host Node.js apps, and that
  *each app counts as one website toward the plan's website limit*. Single allows 1 website, and WordPress uses it today.
  So on Single the Node app most likely **replaces** WordPress on `potterybytolu.com` on launch day, and there is no second
  slot for a trial run on a test address. Check in hPanel → Websites → Add website → Node.js what it offers.
- ☐ Node.js version offered (18, 20, 22 or 24; the site needs **20 or newer**, 22 recommended).
- ☐ MariaDB version (hPanel → Databases; needs **10.6 or newer**). The server checks this at start and refuses older ones.
- ☐ hPanel → Advanced → **Cron Jobs** is available (it is on Single plans).
- ☐ Back up WordPress (UpdraftPlus + hPanel backup) before anything changes. Keep it restorable for 3–4 weeks.

## Settings (hPanel → the Node.js app → Environment variables)

Values are stored encrypted by Hostinger and readable only by the app. **Never put them in a file inside the app or in git.**

| Setting | Example / how to make it | Needed |
|---|---|---|
| `SITE_URL` | `https://potterybytolu.com` | yes |
| `DB_HOST` | `localhost` (as shown in hPanel → Databases) | yes |
| `DB_NAME`, `DB_USER`, `DB_PASSWORD` | a **new** database made for this site in hPanel → Databases (never the WordPress one) | yes |
| `MEDIA_DIR` | `/home/<account>/pbt-media` (outside `public_html` and outside `domains/…/hbuilds`, which is replaced on every deploy) | yes |
| `CRON_SECRET` | 48 random characters (e.g. a password manager's generator) | yes |
| `TRUST_PROXY_HOPS` | `1` (Hostinger's proxy is the one hop in front) | yes |
| `ENVIRONMENT` | `production` | yes |
| `SQUARE_ENV`, `SQUARE_APP_ID`, `SQUARE_LOCATION_ID`, `SQUARE_ACCESS_TOKEN`, `SQUARE_WEBHOOK_SIGNATURE_KEY` | as on Cloudflare (`docs/GO-LIVE.md`) | for payments |
| `SMTP_USER`, `SMTP_PASSWORD` | the studio mailbox (or set the password in the admin: Settings → Connections) | for email |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_TOKEN_KEY`, `GCAL_ID`, `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET`, `PUBLIC_URL`, `TIMEZONE` | as on Cloudflare | as on Cloudflare |
| `PBT_ENV_FILE` | optional: `/home/<account>/pbt-private/site.env`, a file of `KEY=value` lines for values too long for the form (the Google service-account key). It must be `chmod 600`, or the site ignores it. | optional |
| `WATCH_DIRS` | optional: `/home/<account>/domains/potterybytolu.com/public_html` to be told about new code files there | optional |
| `HOST` | leave empty (`127.0.0.1`). Only if the app does not answer at all after installing, set `0.0.0.0`. | no |
| `DB_CONNECTIONS` | default 5 | no |

`PORT` is set by Hostinger. Saving settings restarts the app.

## Building

```sh
npm ci                     # the site's own packages (once)
cd hostinger && npm ci     # the Hostinger build tools (once)
npm run build              # → hostinger/dist/server.mjs and dist/package.json
```

## Installing (launch day, with the owner)

1. hPanel → Databases → create database + user (strong password). Note the three values.
2. Create the photo folder: File Manager → home folder → new folder `pbt-media` (permissions 700).
3. hPanel → Websites → add the **Node.js** app for the domain → *Upload archive*: a zip of `hostinger/dist/`
   (`server.mjs` + `package.json`). Framework: Other. Build command: empty. Entry file: `server.mjs`. Node 22.
4. Environment variables: the table above.
5. Start. The log shows `{"event":"migration_applied","name":"0001_base"}` (and each later file, e.g. `0002_days_off`) then `{"event":"listening",…}`:
   the tables are created on first start.
6. Copy the data from Cloudflare (from the developer's computer, which has the Cloudflare login and can reach the
   database through hPanel → Databases → Remote MySQL, switched on for that one address and off again afterwards):
   ```sh
   DB_HOST=<remote host> DB_USER=… DB_PASSWORD=… DB_NAME=… node hostinger/scripts/copy-d1.mjs --remote
   MEDIA_DIR=<local folder> DB_HOST=… DB_USER=… DB_PASSWORD=… DB_NAME=… node hostinger/scripts/copy-r2.mjs --remote
   ```
   then upload the photo folder's contents into `pbt-media` (File Manager → upload zip → extract).
   `copy-d1.mjs` lists any row MariaDB refused; it must say **All rows copied**.
7. hPanel → Advanced → Cron Jobs → every 5 minutes (`*/5 * * * *`), command:
   ```sh
   curl -s -m 60 -X POST -H "Authorization: Bearer <CRON_SECRET>" https://potterybytolu.com/__cron >/dev/null
   ```
8. hPanel → Security → **Force HTTPS** on.
9. Square: change the webhook address only if the domain changes (it does not: `https://potterybytolu.com/api/square/webhook`).
   Apple Pay: once potterybytolu.com shows this site, the owner follows `docs/APPLE-PAY-SETUP.md` (Production). The
   file is served by the Node app itself; open `https://potterybytolu.com/.well-known/apple-developer-merchantid-domain-association`
   after uploading it. It must show the long line of text, not a Hostinger page.
10. Check: home page, a booking through to the checkout page (Apple Pay / Google Pay / card), admin sign-in with 2-step, Settings → Connections → Send test
    email, the dashboard's health panel. Then the Cloudflare copy can be stopped (or kept as the fallback).

Way back: restore WordPress from the backup (hPanel → Backups), or point the domain at the Cloudflare copy.

## Updating the site later

Build, zip `hostinger/dist/`, upload as a new deployment in hPanel (Hostinger keeps the last builds and can roll back).
On start the server applies any new database changes and records a new list of its files.

**Rule for every new database change:** each new file in `migrations/` (Cloudflare) needs a MariaDB twin in
`hostinger/schema/` added to the list in `hostinger/src/migrate.ts`, with a test run of
`cd hostinger && PBT_TEST_DB=… npm test` (it checks every query in the site against the MariaDB schema).

## Tests

| What | Command | Result 8 Dec 2026 |
|---|---|---|
| Translator, adapter, photo folder, settings file, and **every query in the site** checked by MariaDB (453) | `cd hostinger && PBT_TEST_DB=mysql://user:pass@127.0.0.1/scratch_db npm test` | 31/31 |
| Type check | `cd hostinger && npm run typecheck` | clean |
| All browser tests of the site, run against the Hostinger server (`npm run build`, start it with `PBT_DEV=1 ENVIRONMENT=development`, then `BASE=http://localhost:8788 SQL_CMD="node hostinger/.test-build/sql-cli.mjs" node tests/e2e/<suite>.cjs`) | see `tests/e2e/` | all pass: home 14, class dates 4, printed gift cards 36, visual editor 29, email log 32, Google Calendar 30, security 70, cancelling (codes, free sessions, calendar, email) 17, same-moment bookings (8, 10 and 16 people for 7 places; class, event, drop-in, Open Studio) 85, days off (studio / employee / service, hours, weekly, holidays, staff rights) 42, booking calendar and packages (month calendar, both 4-hour sessions, Access days, all-or-nothing, odd dates) 31, checkout (live total, codes, card / declined / double tap, held spots, Apple Pay file, payment locks and limits) 63 |
| Attacks on the Node server in production settings (other host names, plain http, fake visitor address, job secret, oversized and chunked bodies, `../` photo paths, error details) | `node tests/e2e/hostinger-server.cjs` | 32/32 |

Security notes for this version: `docs/SECURITY-5-SIGNS.md`, section 6.

## Limits to know

- Hostinger stops an idle app and starts it on the next visit (a few seconds' delay for the first visitor). The cron
  job every 5 minutes keeps it awake and keeps reminders and emails on time.
- The database is shared hosting MariaDB: fine for the studio's traffic. Writes happen one at a time (as on Cloudflare).
- Photos must stay in `MEDIA_DIR`; the app folder is replaced on every deployment.
