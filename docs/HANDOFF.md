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

## Progress
- [x] Project scaffolded: Workers + Hono (server-rendered JSX), D1 schema (`migrations/0001_init.sql`), R2 media route,
      seed built from the exports (live items only; Amelia's seven "Tolu" employees merged into one staff member).
- [x] Homepage built from editable D1 content — **waiting for owner approval** before building other pages.
- [x] Booking shortcuts + admin sign-in: replaces the "Book 6 Weeks Class below / Book now" boxes the owner uses for ads.
      Each shortcut has text, button, target page, optional date window, order, show/hide, and an ad link `/go/<name>`
      that opens the homepage with that shortcut first (counts ad visits and Book taps; keeps utm/fbclid).
- [x] Preview deployed to the client's Cloudflare account: https://potterybytolu-preview.potterybytolu.workers.dev
      (D1 `potterybytolu-preview`, R2 `potterybytolu-media` with all media, noindex). Production D1 not created yet.
      Note: this cloud environment's proxy replaces the Authorization header on api.cloudflare.com, which breaks the
      Workers *assets* upload (it uses its own JWT) — so static files are bundled into the Worker instead.
- [ ] Durable Objects (seat holds) and Cron (reminders, reward-code expiry) — added with the booking engine.

## Next steps
1. ~~Scaffold the project~~ (done).
2. Homepage design → owner approval (in review).
3. Public pages, booking engine, Square, admin, emails, calendar, gift cards.
4. Launch plan: freeze old bookings, migrate customers/future bookings/gift card and package balances, switch DNS
   (DNS is at Hostinger), keep WordPress as backup for a few weeks.

## Open items
- Open studio windows: pop-ups say Practice 2nd session within 7 days and Create trim within 4 days, but the decided
  rules are 9 and 7 days. Confirm which is right.
- Customer-facing email: Amelia shows potterybytolu@gmail.com, the site shows tolu@potterybytolu.com.
- Gift cards: `/gift-cards/` says "Expires after 1 year"; the refund policy and the decided rule say purchased cards never expire.
  New homepage says "Never expires" — confirm.
- Tolu's timeline conflicts: About page says throwing since 2011, "20 years of practice", studio opened 2019; staff bio says
  since 2005; site says Est. 2021. Homepage avoids numbers except "Est. 2021" — confirm the facts before the About page.
- Studio hours on the Contact page (Mon–Fri 6–9 pm, Sat 10–7, drop-in 5–6 pm) don't match the booking hours in Amelia
  (open studio from 10–11 am Mon/Tue/Thu/Fri, drop-in Mon & Fri 4:30–6 pm, kids Sat noon). Homepage shows the Contact-page hours.
- Social media links: no URLs in the export; the footer hides them until they're entered in Settings.
- Birthday sessions (from the live pop-up): Sat 2 pm, Sat 6 pm, Sun 2 pm — seeded that way.
- Next 6-week start dates are unknown; the preview uses sample dates (Jan 11–15, 2027).
- Two "Wheel Throwing – Thursday (Intermediate)" services (#19, #25): ask owner whether to merge.
- "Wheel Throwing Beginner" page books service #2 (Tuesday *Intermediate*) — likely a mix-up; confirm.
