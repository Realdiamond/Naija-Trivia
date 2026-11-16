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

## Page-by-page walkthrough of the live site (read-only, Nov 16 2026, second session)
Look & feel to keep: cream pages, dark espresso header band on list pages, serif headings with **one word in
terracotta italic** ("Our *Classes*", "Find Your *Perfect Class*", "Birthday *Party*", "Gift Card *FAQs*"), small
uppercase eyebrows with a short rule ("— WHAT TO EXPECT", "— PRICING"), photo cards with frosted labels, dark CTA band.

Templates:
- **List pages** (Classes, Events & Workshops): dark band (eyebrow + title + intro) → grid of photo cards (label, title, 2 chips).
  Classes cards: Pottery Class (6 weeks), Paint Your Own, Couples Date Night, One-Off (private), Drop-In, Open Studio Pass,
  Hand Building, Mentorship. Events cards: Birthday Party, Private Group Events, Hand Building Workshop, Advanced Throwing.
- **Class / event detail page**: "— WHAT TO EXPECT / Name *Class*" + Book now → "Service Overview" card (text, "View full
  course details" pop-up, 3 fact tiles: duration / group size / format, photo) + right card (Instructor bio, or
  "Included in the session" list) → cohort cards (6-week + hand building: price, start date/time, 2h30, spots/SLOT FULL,
  6-week dates, instructor) → "— PRICING / From $X" → dark band (note + Book now / Back to all / Contact us).
- **Open studio**: Practice (2h $25, 4h $40), Create (2h $35, 4h $50), Pass (shown $170 → $180), Access (2 days $70, 5 days $160),
  each with "View open studio details" pop-up; Book now → "Choose your session: Morning / Evening" pop-up → Amelia package.
- **Gift cards**: dark band → card picker ($50–$200 + custom) → "How gift cards work" 01/02/03 → FAQ accordion.
- **Glaze Research Lab**: season brief, how the cohort works, "Reserve a spot" pop-up form (name, email, phone).
- **Contact** (WPForms), **Feedback** (anonymous), **Portfolio** (image grid), **Refund policy**, `/shop/` (WooCommerce, gift card product).

Booking pop-ups:
- Event Book now → "Choose a session": **Saturday 2:00 PM (afternoon), Saturday 6:00 PM (evening), Sunday 2:00 PM**,
  + "Prefer other days? Contact us".
- Amelia steps: Bringing anyone with you? → Date & time → Cart → Your information → Payments. Amelia's sidebar shows
  **potterybytolu@gmail.com** as contact (site uses tolu@potterybytolu.com) — confirm which one customers should see.

Policy text found only in pop-ups (must be carried over):
- 6-week course: $350 covers clay, glazing materials, 6 sessions and **6 extra open-studio hours = three 2-hour sessions**.
  Full refund only if cancelled ≥3 weeks before start; **no rescheduling**.
- Open studio: **rescheduling only, no refunds**. 2h: reschedule only if unused (email tolu@). 4h (2+2): both sessions can be
  moved only if the first is unused; once the first is used, the second is fixed.
- Practice pop-up says 2nd session **within 7 days**; Create pop-up says trim session **within 4 days**, shelf 3 days after.
  ⚠ Conflicts with the decided rules (Practice 9 days, Create 7 days) — confirm with owner before building.
- Pass: 4-week monthly program, shared scheduled time, self-guided, bisque-fired; glaze firing extra. Policy "Coming soon".
- Access: daily 10 am–2 pm, self-guided, bring own clay or buy 5 lb from studio, firing extra.
- Gift card page says "Expires after 1 year"; refund policy says gift cards don't expire.

Broken/odd on the live site: `/aboutme/` 404 (About menu items link to `#`), `/events-workshop/` and `/glaze-club/` exist
besides the real pages, `/refund_return/` and `/refund_returns/` both exist.
