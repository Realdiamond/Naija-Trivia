# Hand-off for the next session

Read `docs/CURRENT-SITE.md` first — it explains how the live site works and lists every decided business rule.
Then `docs/AUDIT-FINDINGS.md` — every problem found on the live site, brand fonts/colours, and the incident log.

## Two versions of the new site
- **Cloudflare** (branch `potterybytolu-rebuild`): Workers + D1 + R2, deployed to preview and production workers.dev.
- **Hostinger** (branch `potterybytolu-hostinger`): the same `src/` code on Node.js + MariaDB + a photo folder, for the
  studio's own Single Web Hosting plan. Everything about it is in `docs/HOSTINGER.md`. Not installed yet.
  Changes to the site code must be made on `potterybytolu-rebuild` and brought into this branch, so the two stay the same.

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
- [x] Homepage approved by the owner (Nov 16).
- [x] All public pages built from `content/pages/` text (stored in D1 `pages`/`page_sections`, editable later):
      Classes + 8 class pages, Events + 5 event pages, Open studio (packages, morning/evening, 7/9-day rules from D1),
      Glaze Research Lab (sign-up form), Gift cards (amounts, how it works, FAQ), About, Portfolio, Contact, Feedback,
      Refund policy. Forms save to `messages` (spam trap + same-origin check). Old WordPress URLs 301 to the new ones.
      Large images have 800px copies (`content/media-800/`, R2 `w800/…`, `media.thumb_key`).
      Book buttons point at `/book/...` — still a placeholder until the booking engine + Square are built.
- [x] Live-site findings applied (see `docs/LIVE-SITE-WALKTHROUGH.md`): accent-word headings (`*word*` in any heading),
      dark page bands, "— eyebrow" rules, About menu, course details + refund policy on 6-week pages, Pass details,
      open studio details + booking policy, pricing block + dark Book band on detail pages, Saturday party at 6 pm.
- [x] Admin rebuilt to look and work like the WordPress/Amelia admin the owner uses (top bar, dark icon sidebar,
      list tables with search/filters/row actions/paging, edit screens, tabs, WP-style login). Sections with real data:
      Dashboard, Calendar (month), Bookings, Class start dates, Classes & services, Weekly times, Open studio packages,
      Events, Event dates, Customers, Payments, Gift cards, Coupons, Messages (form entries), Booking shortcuts,
      Marquee, Portfolio, Staff, Notifications (email templates), Settings (studio, banner, social, tax, booking rules,
      6-week reward codes). Code: `src/admin/` (generic CRUD in `crud.tsx`, sections in `resources.tsx`).
      Still to come: page text & homepage section editor, media upload, manual bookings/cancel/refund (with booking engine).
- [x] Visual page editor (Website → Pages & text → a page): the real page on the left, an editing panel on the right.
      Click any words or photo on the page to change them; the page updates while typing. Changes are a private
      draft (`page_drafts`, migration 0013) that only signed-in admins see (`?ve=1` preview, never cached or indexed)
      until Publish; Discard throws a draft away. Paragraphs, list items and cards can be added, removed and moved;
      homepage sections can be shown or hidden. The owner can also change the announcement bar, the line under the
      logo and the footer text (they show on every page). The design, prices, dates, menu and what a page sells
      can't be changed there (they explain where they are changed instead). Every draft is merged into the live page
      by `src/lib/pagedraft.ts`, which only lets words, lists, photos, links and visibility change.
      Code: `src/admin/visual.tsx`, `public/js/editor.js`, `public/editor.css`. Test: `node tests/e2e/visual-editor.cjs`.
      The old form (now "Form & booking options") stays for choosing what a page sells.
- [x] Editor extras (Nov 30): hide a box on class/event pages (`hide` list in the page data), upload a photo from the
      photo chooser, owner can edit menu names / header button / homepage badge (settings `labels`), a warning when two
      admins edit the same page (draft `rev`), plain labels in the form editor.
- [x] Settings tabs: Studio hours, Email (copy of every customer email — production copies to the studio's
      `+allbookings` Gmail like the old site), Google (Analytics measurement ID, Search Console code; Analytics is
      allowed by the security policy only while an ID is set and never loads on payment pages).
- [x] "Connect Google Calendar" (Settings → Google Calendar): sign in with Google for the studio and each instructor
      (`src/notify/gconnect.ts`, `src/admin/calendar.tsx`, migration 0017). One Google app for the site
      (`GOOGLE_CLIENT_ID` + secret `GOOGLE_CLIENT_SECRET`; `GOOGLE_TOKEN_KEY` is already set on both workers).
      Tokens encrypted per connection; choose the calendar; bookings go to the studio calendar (full details) and
      the instructor's (class, time, first name only); busy times in an instructor's calendar are not offered
      (start/end only, refreshed by the timer); broken connections are flagged on the dashboard and emailed;
      instructors can connect through a one-time link that the owner then approves.
      Test: `node tests/e2e/fake-google.cjs` + `wrangler dev --test-scheduled` + `node tests/e2e/google-calendar.cjs`
      (needs the GOOGLE_* test values and `ENVIRONMENT=development` in `.dev.vars`).
- [x] Old-site catch-up (Nov 30): class names/instructors as on the old site, unused duplicate services switched off,
      bookings copied again (`scripts/live-sync`, batch import with `apply-sql.cjs`).
- [x] Booking engine (milestone 3), `src/booking/`:
      - Two steps: the booking page (calendar, then Continue) → the checkout `/book/<kind>/<ref>/checkout?date=&time=`
        (`src/booking/checkout.tsx`, `public/js/checkout.js`): details, live total (people, gift card / coupon / free
        studio code) and payment (Apple Pay, Google Pay, card) on one page. Places are held only when Pay is pressed
        (`POST /api/checkout` = `createOrder`), then the card is charged (`POST /api/orders/<id>/pay`). A declined card keeps
        the order for another try; changed details make a new order and free the old one (`/api/orders/<id>/abandon`).
        The total shown comes from `quoteOrder` (same rules as the order). `/order/<id>` still pays orders made elsewhere.
      - Apple Pay needs the domain file from Square (owner uploads it on Settings → Connections with their password;
        removing it also needs the password; served at `/.well-known/apple-developer-merchantid-domain-association`).
        Google Pay needs nothing.
      - Safety rules (each has a test in `checkout.cjs` section 12): "abandon" and the free "confirm" take the same
        payment lock as card payments (`pay_lock_until`), and abandon is one atomic `UPDATE … WHERE status='pending' AND
        no lock`; a code is only given back for an expired/cancelled order, or after a decline while the lock is held
        (`restoreCode(…, 'declined')`). Code tries are counted *before* checking and given back when the code is fine
        (`releaseLimit`), and a real code used in the wrong place counts too. One email can have at most 3 unfinished
        checkouts. Only real card declines (Square category `PAYMENT_METHOD_ERROR`) count towards pausing payments: 6 per
        visitor per hour pauses that visitor, 40 site-wide pauses card payments for the hour. A `PENDING` or busy answer
        from Square keeps the lock (like a network error); the webhook settles it.
      - Tests use a stand-in Square (`tests/e2e/fake-square.cjs`, `SQUARE_TEST_BASE=http://localhost:8796` in `.dev.vars`,
        honoured only when `ENVIRONMENT=development` and the address is localhost). Suite: `tests/e2e/checkout.cjs`.
      - Seat holds 15 min. Capacity enforced by one conditional INSERT per hold (D1 runs writes one at a time) —
        tested: 12 simultaneous buyers for 2 seats → exactly 2 holds. A cron every 5 min releases unpaid holds
        (never while that order's payment is in progress).
      - Prices, GST, deposits, coupons, gift card balances and free studio codes are computed server-side only
        (`pricing.ts`, unit-tested). Gift cards untaxed. 6-week bookings issue 2 morning + 1 evening free codes
        (expire 16 days after the first class; settings → reward codes); codes work only on 2h Practice of that time of day.
      - Payments: Square Web Payments SDK (card data never reaches us). One payment attempt at a time per order
        (`pay_lock_until`), Square idempotency key per attempt, network retries reuse the key. `finalizeOrder` runs once
        (conditional pending→paid). Webhook `/api/square/webhook`: HMAC-SHA256 signature checked, each event processed once.
      - Admin: owner-only refunds from Finance → Payments (amount reserved first, so double clicks can't over-refund).
      - Waiting list for full 6-week classes (no charge).
- [x] Security baseline: CSP (no inline scripts; only our scripts + Square), HSTS, X-Frame-Options DENY, nosniff,
      Referrer-Policy, Permissions-Policy; same-origin check on every POST; D1 rate limits on booking (20/10 min/IP)
      and payment (12/10 min/IP); structured request logs without personal data; admin PBKDF2 + lockout.
- [ ] Square: needs sandbox Application ID + Location ID (public, go in wrangler.jsonc) and Access token + Webhook
      signature key as Worker **secrets** (Cloudflare dashboard → Workers → potterybytolu-preview → Settings → Variables
      and Secrets, type Secret: SQUARE_ACCESS_TOKEN, SQUARE_WEBHOOK_SIGNATURE_KEY). Webhook URL:
      https://potterybytolu-preview.potterybytolu.workers.dev/api/square/webhook (events payment.updated, refund.updated).
- [x] Open studio second sessions: `/order/<id>` lets a package holder book session 2 (and 3 for the 3-session package)
      within 7 or 9 days of the first, same time of day, atomically checked (sessions left, deadline, capacity).
- [x] Admin extras: add a booking by hand (cash/e-transfer), cancel a booking (sends cancel email, removes calendar
      event), page text editor (only existing fields can change), media upload (JPEG/PNG/WebP checked by file bytes,
      8 MB max, random file names), email template preview (sandboxed frame), delivery log (Notifications → Email log).
- [x] Emails + Google Calendar (`src/notify/`): every booking/cancel/gift card/reminder writes an `outbox` row in the same
      step as the booking; the cron (every 5 min) sends them with retries (backoff, 8 tries, then "failed" in the
      delivery log). Emails use the existing Amelia-style templates and placeholders, plus a .ics calendar file
      (6-week classes repeat weekly). Reminders go out the evening before (5–5:30 pm studio time), including weeks 2–6.
      Gift card recipients get their card at 9 am on the chosen delivery date. A copy of each booking goes to the studio.
      SMTP: Hostinger `smtp.hostinger.com:587`, STARTTLS before login, header-injection-safe MIME (unit-tested).
      Calendar: service account + JWT; events found by a private key so retries never duplicate.
      **Waiting for secrets** — rows stay "Waiting" until these are set (nothing is lost):
      - `SMTP_PASSWORD` (Secret) — the studio mailbox password. `SMTP_USER` var = the mailbox address.
        Since Dec 8 the owner can instead set or change it in the admin (Settings → Connections): it needs their admin
        password, is checked with Hostinger before saving, is stored encrypted (key = GOOGLE_TOKEN_KEY, so keep that secret
        the same if the site ever moves) and the studio is emailed when it changes. Square and Google keys stay in Cloudflare only.
      - `GOOGLE_SA_KEY` (Secret) — the service account's private key (the `private_key` value from its JSON key file).
      - `GOOGLE_SA_EMAIL` and `GCAL_ID` (plain vars) — service account email and the studio calendar ID.
      Google side: Cloud console → new project → enable Google Calendar API → IAM → Service accounts → create → Keys →
      add JSON key. Then in Google Calendar → the studio calendar → Settings → Share with specific people → add the service
      account email with "Make changes to events"; the calendar ID is under "Integrate calendar".
- [x] Launch readiness (Nov 19) — see **`docs/GO-LIVE.md`** for the step-by-step checklist:
      - Security review done and fixed: order finalising is one transaction; coupon uses / gift money / free codes are taken
        once per order and given back when a checkout is abandoned (`orders.code_redeemed`); webhook handles first and records
        after; late or duplicate card charges are refunded automatically and the studio is emailed; Square-dashboard refunds
        sync; 10-character codes, one message for unknown/used codes, guess limit; sign-in limits per address and email;
        one-time links carry the code in the URL #fragment and sign out old sessions; forms need a same-site Origin and are
        rate-limited; order links are not logged; CSP per environment; optional Cloudflare Turnstile on booking forms
        (`TURNSTILE_SITE_KEY` var + `TURNSTILE_SECRET` secret — the preview uses Cloudflare's always-pass test keys).
      - Admin → Settings → Admin users (owner / staff roles, invite and reset links) and → Import (customers, upcoming
        bookings, gift cards from CSV, with a check of every row before anything is saved).
      - Emails added: waiting list joined / spot opened (re-armed each time the class fills again), follow-up the morning
        after the last session, studio email for every website message, "ACTION NEEDED" alerts.
      - Pages: `/privacy` (draft for the owner to confirm), `/sitemap.xml`, friendly 404 and error pages, www → apex redirect.
      - Production: D1 `potterybytolu` created with schema + real content (no sample data); `env.production` in
        `wrangler.jsonc` (routes commented out until launch day). **The production Worker has not been deployed yet** —
        it needs the developer's go-ahead (`npm run deploy`), then a real Turnstile widget + secret, then the owner's invite.
- [x] Admin coverage pass (Nov 19): Website → Pages now edits words, **photos** (shared photo window), **links** and
      **lists** (add/remove cards, FAQ items…), chooses **what each class/event page sells**, and can **add or remove a
      class/event page** (copy of an existing one; also adds/removes its card on the list page). Classes → **Closed days** (now **Days off**, Dec 9).
      Bookings → open a booking: notes, attendance (came / did not come), **move to another date** (emails the customer,
      updates the calendar). Settings → **Download spreadsheets** (bookings, customers, payments, gift cards; owner only).
      Media library → "Add to portfolio". Not editable in the admin: the top menu and footer links, colours/fonts/layout,
      the order of homepage sections, deleting photos.
- [x] UX pass on phones (Nov 19): all labels ≥ 12 px, larger tap areas for footer/breadcrumb/back links, instructors
      without a bio get a label. Could not run Lighthouse in this environment; real iPhone/Android testing still to do.
- [x] First copy of the live data (Nov 19), read-only on the old site (`scripts/live-sync/`, re-runnable): production D1
      now holds 186 customers, 9 real class start dates (6 running since November + Jan 11/12/13), 76 upcoming bookings
      (84 people), 7 gift cards with $945 left and 14 unused free studio codes. Seat counts match the old site's class
      cards. Production has `AUTO_EMAILS=off` so it does not send reminders while the old site still does. To be repeated
      on launch day. Not copied: 82 "active" open-studio package purchases (their booked sessions are copied as bookings;
      sessions not yet booked must be added by hand), payment records, test coupons.
      Second run the same day wrote 0 rows (repeat-safe). All 82 active open-studio package purchases were already
      fully booked, so nothing is left to add by hand.
- [x] Production Worker deployed (Nov 19): https://potterybytolu.potterybytolu.workers.dev (hidden from search engines,
      shows the real January start dates and seat counts). Still to do there: first owner account (needs the email
      address to invite), Square live keys, SMTP + Google secrets, a Turnstile widget (the API token cannot create one —
      make it in the Cloudflare dashboard: Turnstile → Add widget → domains potterybytolu.com, www.potterybytolu.com,
      potterybytolu.potterybytolu.workers.dev; site key → `TURNSTILE_SITE_KEY` in wrangler.jsonc, secret → Worker secret
      `TURNSTILE_SECRET`), then on launch day the custom domain + `AUTO_EMAILS: on`.
- [ ] Durable Objects (not needed for seat holds — the conditional INSERT is enough; keep for later only if load requires) (seat holds) and Cron (reminders, reward-code expiry) — added with the booking engine.

- [x] Dec 7: **Printed gift cards** on the new site (Finance → Printed gift cards, owner only): make cards, print 4 A6
      cards per A4 sheet (front only, QR code + code), hand over, cancel; "collect at the studio" choice at checkout for the
      printed amounts. Amounts, printed amounts and the activation switch (off by default) are in Settings → Gift cards;
      the card and checkout wording is edited in the visual editor (page "Printed gift card design"). QR codes use
      `/?pbt_card=CODE` like the cards printed on the old site.
- [x] Dec 7: the Dec 1–2 class changes from the old site copied (migration 0019): Saturday wheel class (Jan 16), kids
      6-week class with Solange (Jan 23), hand building Jan 20 with Sonia, Christmas workshop Dec 12, 4 homepage shortcuts,
      no Saturday 12–2 open studio.
- [x] Dec 7: **full history copied** to production (`build-full.mjs`, rehearsed twice on a copy of production first):
      219 customers, 388 bookings (past and upcoming), 380 orders with 122 payments ($32,668), 144 open studio package
      purchases, 901 gift cards / free codes / printed cards, 12 gift card orders. The old site has no cancelled or
      rejected bookings (checked with a status filter). Left out: 5 "testing…" 100%-off codes. Customers see
      "Remaining payment: as arranged with the studio" on imported orders, never an amount from the old records.
- [x] Dec 8: **email log with Resend** (like Amelia / LatePoint; migration 0020): Notifications → Email log shows who each
      email went to, its subject, booking and the reason a send failed in plain English; buttons Resend / Try again /
      Send now / Retry all failed. Each booking lists its emails + "Resend confirmation" (customer only). Dashboard
      warning + menu count when emails fail or there is no password. Settings → Connections (owner): status of email,
      Square (with "Check Square"), Google, Turnstile; "Send test email"; change the email password in the admin.
      Also fixed: opening a class booking in the admin crashed (reserved word `left` in the move-to-class list).
      Tests: tests/e2e/mail-log.cjs (stand-in mail server tests/e2e/fake-smtp.cjs; local .dev.vars SMTP_TEST_SERVER).
- [x] Dec 8: **security check against the "5 signs" notes**, then built what was missing (docs/SECURITY-5-SIGNS.md
      section 5): 2-step login with backup codes, new-device and lock-out emails, Settings → Your account (devices,
      sign out, password change), Settings → Activity log (owners), owner emails for sensitive changes, sessions end
      after 3 idle days, download limit, error / slow-page / scheduled-job health with dashboard box and emails.
      Migration 0021_security.sql. Tests: tests/e2e/security.cjs (57 checks) and all older tests pass.
- [x] Dec 9: **days off, holiday shortcuts, month calendar, packages pick all their sessions, fast booking pages.**
      - Classes → **Days off** (replaces "Closed days"; old closed days were moved over by migration 0023; Hostinger: hostinger/schema/0002_days_off.sql): the whole
        studio, one employee or one service; one day or a range; all day or certain hours; once, every week, every month
        or every year (with "stop repeating after"). The reason is shown only in the admin. Each saved day off lists the
        bookings already on those days (they are **not** cancelled) and warns about 6-week class weeks (never moved
        automatically). An employee day off closes a time only when every instructor who could teach it is off.
      - **Holidays** tab: 19 Canadian / Manitoba holidays (Easter, Thanksgiving… worked out each year), all off until the
        owner switches them on; open one for certain hours, one service, or "use my own date every year".
      - Employees manage only their own days off (Settings → **Days off** switch, on by default). Link each staff login
        to its staff profile in Settings → Admin users → "Teaches as". Staff never see other employees' days off.
      - Booking pages: a **month calendar** (`src/booking/calendar.tsx`, `public/js/book.js`). One month is loaded at a
        time (`/book/<kind>/<slug>/month?m=YYYY-MM`, about 7 queries per month in `src/booking/avail.ts`), the next month
        is fetched ahead, taps never reload the page, the times refresh quietly every few minutes, and "Continue" does a
        final all-or-nothing check. If a time fills up meanwhile: "Sorry — those spots were just taken", details kept.
      - **4-hour Open Studio** packages pick both sessions in the form (same day allowed; within the package's window);
        **Access** packages pick all their days (one per day, within the expiry). All sessions are held together or none.
        Package emails list every session (`%package_appointments_details%`).
      - Tests: tests/e2e/days-off.cjs, tests/e2e/booking-calendar.cjs, src/lib/daysoff.test.ts, src/notify/outbox.test.ts.

## Next steps
1. ~~Scaffold the project~~ (done).
2. ~~Homepage design → owner approval~~ (approved). ~~Public pages~~ (done).
3. Public pages, booking engine, Square, admin, emails, calendar, gift cards.
4. Launch plan: freeze old bookings, migrate customers/future bookings/gift card and package balances, switch DNS
   (DNS is at Hostinger), keep WordPress as backup for a few weeks.

## Open items
- Gift card FAQ answers written from the decided rules (no expiry; balance carries over; non-refundable). "Can I buy a
  physical gift card?" was left out — no answer in the export.
- `/classes/pottery-beginner/` duplicated the 6-week page; it now redirects to `/classes/wheel-throwing`. The "Mentorship
  class" card was not rebuilt (no page or price in the export; its form was never public).
- Privacy policy page is a plain-language draft at `/privacy` (editable under Website → Pages & text); owner to confirm.
- Gift cards: `/gift-cards/` says "Expires after 1 year"; the refund policy and the decided rule say purchased cards never expire.
  New homepage says "Never expires" — confirm.
- Tolu's timeline conflicts: About page says throwing since 2011, "20 years of practice", studio opened 2019; staff bio says
  since 2005; site says Est. 2021. Homepage avoids numbers except "Est. 2021" — confirm the facts before the About page.
- Studio hours on the Contact page (Mon–Fri 6–9 pm, Sat 10–7, drop-in 5–6 pm) don't match the booking hours in Amelia
  (open studio from 10–11 am Mon/Tue/Thu/Fri, drop-in Mon & Fri 4:30–6 pm, kids Sat noon). Homepage shows the Contact-page hours.
- Social media links: no URLs in the export; the footer hides them until they're entered in Settings.
- Birthday sessions follow the live booking pop-up: Sat 2 pm, Sat 6 pm, Sun 2 pm.
- Next 6-week start dates are unknown; the preview uses sample dates (Jan 11–15, 2027).
- Two "Wheel Throwing – Thursday (Intermediate)" services (#19, #25): ask owner whether to merge.
- "Wheel Throwing Beginner" page books service #2 (Tuesday *Intermediate*) — likely a mix-up; confirm.
