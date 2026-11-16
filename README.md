# Pottery by Tolu — website rebuild

Custom website, booking system and admin dashboard for Pottery by Tolu Studios (Winnipeg), replacing the WordPress + Amelia + WooCommerce site at potterybytolu.com.

> This branch is intentionally unrelated to this repository's `main`. It must never be merged. It will be moved to the client's own GitHub repository when finished.

## Planned stack
- Cloudflare Workers (site + API), D1 (database), R2 (media), Durable Objects (seat locking), Cron Triggers (reminders, expiries)
- Square Web Payments SDK + Payments API (card payments, refunds, webhooks)
- Email via the studio's existing Hostinger SMTP mailbox
- Google Calendar sync via a service account

## Status
Phase 0 — content, media and configuration export from the current site.
