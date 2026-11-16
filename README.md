# Pottery by Tolu — website rebuild

Custom website, booking system and admin dashboard for Pottery by Tolu Studios (Winnipeg), replacing the WordPress + Amelia + WooCommerce site at potterybytolu.com.

> This branch is intentionally unrelated to this repository's `main`. It must never be merged. It will be moved to the client's own GitHub repository when finished.

## Planned stack
- Cloudflare Workers (site + API), D1 (database), R2 (media), Durable Objects (seat locking), Cron Triggers (reminders, expiries)
- Square Web Payments SDK + Payments API (card payments, refunds, webhooks)
- Email via the studio's existing Hostinger SMTP mailbox
- Google Calendar sync via a service account

## Status
Phase 1 — project set up; new homepage built and waiting for the owner's approval. Other pages are placeholders.

## Run it locally
```bash
npm install
npm run setup      # copy fonts, create the local D1 database, seed it, load media into local R2
npm run dev        # http://localhost:8787
npm test           # unit tests
```
`seed/preview-sample.sql` adds sample 6-week start dates and fake bookings so the homepage can be reviewed.
It is for local preview only and must never be run against the production database.

## Layout
- `src/index.tsx` — Worker routes (Hono). `src/views/` — server-rendered pages. `src/db/` — D1 queries.
- `migrations/` — D1 schema. `scripts/build-seed.mjs` turns `content/export/*.json` into `seed/seed.sql`.
- `public/` — static assets (styles, brand logo, self-hosted fonts). Media is served from R2 at `/media/<path>`.
- Homepage text, images and sections live in D1 (`page_sections`, `settings`, `marquee_items`) so the admin dashboard can edit them.
