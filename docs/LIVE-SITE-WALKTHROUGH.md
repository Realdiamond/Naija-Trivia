# Live-site walkthrough (held back)

Recorded Nov 16 2026 from a read-only visit to potterybytolu.com and the earlier chat.
**Applied to the build on Nov 16** (accent headings, dark bands, eyebrows, detail-page layout, pop-up policies, 6 pm
Saturday party, About menu, extra redirects). Points that conflict with decided rules are listed at the end.

## Findings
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

## Applied, and still to confirm with the owner
- Open studio windows: the pop-ups say Practice 2nd session within **7** days and Create trim within **4** days; the
  decided rules (and the site, from D1) say **9** and **7**. The new pop-up text avoids numbers and points to the card.
- Customer email: Amelia shows potterybytolu@gmail.com; the new site uses tolu@potterybytolu.com everywhere.
- Gift card expiry: old gift card page said 1 year; the new site follows the decided rule (no expiry).
