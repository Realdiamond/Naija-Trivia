# How the current potterybytolu.com works (read from the live site, Nov 16 2026)

Source of truth for the rebuild. Data files are in `content/export/`, page text in `content/pages/`,
media in `content/media/` (web-optimised WebP; originals stay on the live site), and the
original custom PHP/JS logic in `docs/reference/snippets/` (reference only, `ON` = active on the live site).

## Stack being replaced
WordPress 7.1 on Hostinger (Single Web Hosting) · Hello Elementor + Elementor Pro + Ultimate Addons ·
Amelia (bookings) · WooCommerce + WooCommerce Square (gift card checkout only) · AnyBooking Gift Cards
(custom, by RealDiamond) · Code Snippets (9 active) · ACF Pro (custom post types: class, event-workshop,
studio-package, marquee-item, trending-tropic) · WPForms · WP Mail SMTP · WP Rocket · UpdraftPlus.

## Business rules (decided)
| Rule | Value | Editable in new admin |
|---|---|---|
| Tax | GST 5% on all services, events, packages; shown as "CA$X +GST" (added on top). Gift cards not taxed | yes |
| Refunds | Existing policy at `/refund_returns/` (`content/pages/refund_returns.txt`) | yes |
| Open Studio Pass | $180 | yes |
| Nerikomi Workshop | $120, 40% deposit | yes |
| Advanced Throwing Workshop | $300, 40% deposit | yes |
| Free open-studio codes for 6-week classes | 2 morning + 1 evening, usable immediately, expire **16 days after the first class** | yes (count, expiry, which classes) |
| Practice 4h package | 2nd session within **9 days** of the 1st — **morning and evening** | yes |
| Create 4h package | 2nd session within **7 days**; shelf kept 3 days after last session — **morning and evening** | yes |
| Open studio booking | at least 48h ahead | yes |

Dropped (not live on the website): Family Pottery Class, Paint Your Own Throwing, Open Studio Temp,
Drop-In Class Wednesday, "Temp open studio" package, "Open Studio Access 10 days" package.

## 6-week wheel classes
- One Amelia service per weekday cohort ($350, 2.5h, 7 seats): Mon Beg/Int (#1), Tue Beginner (#17),
  Tue Intermediate (#2), Wed morning (#22, instructor Eric), Thu Intermediate (#19 and #25 — duplicates), Fri Beginner (#18).
- Class pages list "cohort cards" (ACF repeater `amelia_services_repeater`: service, start date, start time,
  six_week_program, short_info). The card computes weeks 1–6 as start + 7·n days and shows
  "X spots left / SLOT FULL" from bookings on the week-1 date (`snippets/41_ON.php`).
- A booking = **one booking on the week-1 date**; the following 5 weeks are implied.
- Custom confirmation email for these services includes `%giftcodes_morning%` / `%giftcodes_evening%`
  (email currently says "valid five weeks" — the real rule is 16 days; new site will say 16 days).

## Open studio
- Packages (see `content/export/packages.json`): Practice (work not kept) and Create (keep work, shelf storage)
  in 2h / 4h, each with a **Morning** and **Evening** variant; Access (4h mornings) 2 / 5 days.
- Website button → "Morning or Evening session?" pop-up → Amelia package booking (`snippets/11_ON.php`).
- Validation (`snippets/15_ON.php`) — currently evening 4h only; new site applies to both.
- Sessions are $0 services; the package is what is paid for.

## Events (birthday parties, workshops)
- Amelia events, recurring weekly/monthly (`content/export/events.json`). Event pages show a
  "Choose a session" pop-up built from ACF repeater `event_sessions` (`snippets/8_ON.php`).
- Birthday parties: $75/person +GST; Sat afternoon (10), Sat evening (10, 40% deposit), Sun afternoon (20).
- Nerikomi and Advanced Throwing pages currently link to past events (show "no results").

## Gift cards
- /gift-cards/ → choose $50/$75/$100/$150/$200 → WooCommerce checkout (product priced $1 × amount) → Square.
- Plugin creates `PBT-GIFT-XXXXXX`, emails it, and syncs it as an Amelia coupon for redemption at booking.
- Same system generates the free open-studio reward codes ($0 value).
- Purchased cards don't expire. 7 active purchased cards at time of audit.

## Email
- All mail via the studio's Hostinger mailbox: `smtp.hostinger.com:587` (TLS), from "Pottery by Tolu".
- Amelia templates (`content/export/email_templates.json`): booked/cancelled/rescheduled/reminder (5pm day before)/
  follow-up for appointments, events, packages; waiting list. Known bugs to fix: empty "Address:" (no location set),
  event email "Time:" shows the date.

## Calendar
- Amelia → Google Calendar per staff member; the "birthday events & group events" staff member was never
  connected, so birthday bookings never reached the calendar. New site: one service account shared on the
  studio calendar; every booking syncs.

## Forms (`content/export/forms.json`)
Contact (name, email, phone, message), Feedback (anonymous message), Glaze Research Lab sign-up
(name, email, phone), Mentorship waiting list (not linked publicly).
