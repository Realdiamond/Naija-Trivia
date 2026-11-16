# Hand-off for the next session

Read `docs/CURRENT-SITE.md` first — it explains how the live site works and lists every decided business rule.
Then `docs/AUDIT-FINDINGS.md` — every problem found on the live site, brand fonts/colours, and the incident log.

## What the previous session had that this one does NOT
- **No WordPress login.** The temporary admin user `reals` was used for the audit; its password is not stored anywhere.
  Ask the owner for a temporary login only if wp-admin must be read again (e.g. launch-day migration).
- **No Hostinger API token** (DNS for potterybytolu.com is managed at Hostinger; domain is registered elsewhere).
- **No Cloudflare token yet.** Ask the owner to add the *client's* token with the secure credential form when deploying
  (permissions: Workers Scripts/Routes edit, D1 edit, Workers R2 Storage edit, Account Settings read; Zone DNS edit later).
- **No raw Amelia/WooCommerce dumps or customer data** — only the cleaned exports in `content/export/`.
- Original full-size media are not in git (optimised WebP copies are, with `content/media/_map.json` mapping
  original upload paths → WebP). Originals remain on the live site under `/wp-content/uploads/`.

## Ground rules
- Work only on branch `potterybytolu-rebuild` (unrelated history). **Never merge into `main`, never open a PR to `main`.**
  It will be moved to the client's own GitHub repo when finished.
- The live WordPress site is production. **Read-only** unless the owner explicitly asks for a change.
  Never follow activate/deactivate/delete/`_wpnonce` links when crawling wp-admin; block non-GET requests.
- No customer data (names, emails, phones, bookings, gift card codes) in git. Migration happens on launch day.
- Cloudflare: deploy only with the **client's** account token. Never use any other Cloudflare credential.

## Decisions so far
- Hosting: Cloudflare (Workers + D1 + R2 + Durable Objects + Cron), free plan to start, $5 plan at launch if needed.
- Payments: Square Web Payments SDK + Payments API (+ webhooks). Square sandbox first.
- Email: keep the studio's Hostinger mailbox via SMTP (`smtp.hostinger.com:587`, STARTTLS) from the Worker.
- Calendar: Google service account; client shares the studio Google Calendar with it ("Make changes to events").
- Framework: lightweight (Astro or React Router on Workers) to stay within Workers CPU limits.
- Admin dashboard must cover everything the client controls today (see list below), simple navigation.
- Design: keep brand (logo, terracotta #C1714F, warm palette, Italiana/Playfair-style serif headings), improve
  homepage and pages; **show homepage design to owner for approval before building all pages**.

## Admin dashboard sections
Home (today, upcoming, payments, messages) · Calendar · Bookings (add/cancel/reschedule/refund/attendance) ·
Classes & services (incl. 6-week cohorts with start dates) · Open studio packages & rules · Events (recurring, deposits,
waitlist) · Customers (history, package & gift balances) · Gift cards & coupons (incl. reward-code settings) ·
Payments · Messages (form entries) · Pages & content (text, photos, homepage sections, banner, portfolio) ·
Media · Staff & hours · Email templates · Settings (studio details, tax, policies, booking rules).

## Next steps
1. Scaffold the project on this branch (Workers + D1 schema from `content/export/*.json`).
2. Homepage design → owner approval.
3. Public pages, booking engine, Square, admin, emails, calendar, gift cards.
4. Launch plan: freeze old bookings, migrate customers/future bookings/gift card and package balances, switch DNS
   (DNS is at Hostinger), keep WordPress as backup for a few weeks.

## Open items
- Two "Wheel Throwing – Thursday (Intermediate)" services (#19, #25): ask owner whether to merge.
- "Wheel Throwing Beginner" page books service #2 (Tuesday *Intermediate*) — likely a mix-up; confirm.
