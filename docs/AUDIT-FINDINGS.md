# Audit findings on the live site (Nov 16 2026)

Everything below was found by reading the live WordPress dashboard, Amelia, WooCommerce and the public pages.
The new build should avoid or fix each of these. Items marked **(live issue)** affect the current site today.

## Money / bookings
- **(live issue)** 5 Amelia coupons starting `testing…` give 100% off, no expiry, no usage limit, visible. Owner should delete.
- **(live issue)** A $120 gift card bought Nov 11 shows expiry Nov 16 although purchased cards should never expire.
- **(live issue)** Nerikomi and Advanced Throwing pages link to past events → "There are no results", can't book.
- Open Studio Pass shown $170 on the site, $180 in Amelia (decided: $180).
- 10-hour open studio packages are $0 and visible in Amelia ("coming soon").
- Shop lists the gift card product at $1.00 with Add to cart (it is multiplied by amount in custom checkout).
- Customers can cancel/reschedule in Amelia right up to start time; refund policy says 3 weeks for full refund.
- "Pay on site" is enabled in Amelia.
- 6-week email tells customers codes are valid "five weeks"; system expires them after 16 days (decided: 16 days).
- Open studio 7/9-day rule only enforced for evening 4h packages (decided: both).
- Two duplicate "Wheel Throwing – Thursday (Intermediate)" services (#19, #25).

## Calendar / email
- **(live issue)** Amelia staff member "Toludare (birthday events & group events)" is not connected to Google Calendar →
  birthday bookings never reach the calendar. Fix on the live site needs the owner to click Connect and sign in to Google.
- Nerikomi recurring event has no organizer, so it would not sync either.
- No .ics attachment on emails. Amelia has no location → "Address:" is empty in emails. Event email "Time:" prints the date.
- Email: WP Mail SMTP via smtp.hostinger.com:587 (studio mailbox), 305 sent / 1 failed.

## Site content / SEO
- Footer link "Services" → draft page (404). Events page "Paint Your Own" card → draft (404). Portfolio has a link to `http://mug/`.
- Public test pages: /temp/ and /testing-page/. "Paint Your Own Pottery" card says "Wheel experience required".
- Contact page typo "Studi0". No tagline / meta descriptions. Homepage H1 is a marquee item; most pages have no H1.
- Homepage "Book now" buttons overlap the header on desktop. Images have no alt text.
- No privacy policy page; WooCommerce My Account page is a draft; no Terms page.

## Platform / security
- 11 plugin + 4 theme updates pending. WP Rocket shows "License Infinite / expires 2030", Elementor Pro can't auto-update,
  Ultimate Addons Pro unlicensed — possibly not genuine licences.
- 10 inactive plugins (duplicate Hostinger plugins, "Shineads Core Suite", "Realdiamond Settings"), 3 unused themes.
- 3 administrator accounts: tolu, Real, reals (reals is temporary for this audit — delete when done).
- 130 failed scheduled actions (timeouts / no callbacks). Last nightly UpdraftPlus backup failed (Nov 16); backups go to Google Drive.
- Snippet `15_ON` writes a debug log to `wp-content/my-debug.log`.

## Brand (for the new design)
- Fonts on the old site: **Italiana** (display headings), **Cormorant Garamond** and **Playfair Display** (serif text/headings).
  New site (Nov 16): **Fraunces** for headings, prices and dates (Italiana writes 1 as I, e.g. "$IOO", "Jan II"),
  **Italiana** kept for the "Pottery by Tolu" name only, **DM Sans** for text.
- Colours: terracotta **#C1714F** (primary), hover **#A85A3A / #A95F40**, espresso **#2C2520** (text/dark),
  warm grey **#6B5B52**, cream **#FFFAF7**; card accents sage #7C8B6C, gold #B98B3E, dusty blue #5F7A8C, plum #8C6B8A.
- Logo: circular "Pottery by Tolu" vase mark (in `content/media`). Hero image: brown vase with colourful band.
- Studio: 1325 Markham Road, Unit 14, Winnipeg, MB · tolu@potterybytolu.com · +1 (204) 506 0437 · Est. 2021.
- Timezone America/Winnipeg · currency CAD.

## Incident log
- Nov 16, 8:12–8:18 am (Winnipeg): an audit script followed Code Snippets activate/deactivate links and flipped all
  snippets for ~6 minutes. Restored exactly; no bookings or orders in that window; cached pages unaffected.
  Lesson: never navigate to wp-admin links containing `action=` or `_wpnonce`, and block non-GET requests.
