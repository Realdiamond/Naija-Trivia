# Pottery by Tolu — website rebuild

Custom website, booking system and admin dashboard for Pottery by Tolu Studios (Winnipeg), replacing the WordPress + Amelia + WooCommerce site at potterybytolu.com.

> This branch is intentionally unrelated to this repository's `main`. It must never be merged. It will be moved to the client's own GitHub repository when finished.

## Planned stack
- Cloudflare Workers (site + API), D1 (database), R2 (media), Durable Objects (seat locking), Cron Triggers (reminders, expiries)
- Square Web Payments SDK + Payments API (card payments, refunds, webhooks)
- Email via the studio's existing Hostinger SMTP mailbox
- Google Calendar sync via a service account

## Status
Phase 2 — homepage approved; all public pages built. Next: booking engine + Square, then the admin dashboard sections.

## Run it locally
```bash
npm install
npm run setup      # create the local D1 database, seed it, load media into local R2
npm run dev        # http://localhost:8787
npm test           # unit tests
npm run db:reseed  # rebuild content from content/export without touching admin users, shortcuts or messages
```
`seed/preview-sample.sql` adds sample 6-week start dates and fake bookings so the homepage can be reviewed.
It is for local preview only and must never be run against the production database.

## Preview site (client's Cloudflare account)
https://potterybytolu-preview.potterybytolu.workers.dev — hidden from search engines, uses sample start dates.
```bash
npx wrangler d1 migrations apply DB --remote --env preview
npm run deploy:preview
node scripts/admin-invite.mjs --email <email> --name <name> --site <preview url> --env preview --remote   # one-time password link
```
Stylesheets, fonts and the logo are bundled into the Worker (`src/static.ts`) rather than uploaded as Workers assets.

## Admin
`/admin` — sign in with email and password. New users get a one-time set-up link (7 days) from `scripts/admin-invite.mjs`.
Ready now: **Booking shortcuts** (the "Book now" boxes at the top of the homepage, with an ad link `/go/<name>` each).

## Layout
- `src/index.tsx` — Worker routes (Hono). `src/views/` — server-rendered pages. `src/db/` — D1 queries.
- `migrations/` — D1 schema. `scripts/build-seed.mjs` turns `content/export/*.json` into `seed/seed.sql`.
- `public/` — static assets (styles, brand logo, self-hosted fonts). Media is served from R2 at `/media/<path>`.
- Homepage text, images and sections live in D1 (`page_sections`, `settings`, `marquee_items`) so the admin dashboard can edit them.
