# Go-live checklist — Pottery by Tolu

Written Nov 19 2026. Tick these off in order. "You" = the developer handing the site over; "Owner" = Tolu.

## Where things are

| | Address | Data | Payments |
|---|---|---|---|
| Old site (WordPress) | potterybytolu.com | real | real — **never touched by this project** |
| Preview | potterybytolu-preview.potterybytolu.workers.dev | sample dates, test bookings | Square **sandbox** |
| Production (new) | potterybytolu.potterybytolu.workers.dev until launch, then potterybytolu.com | real content, no bookings yet | Square **production** |

Both new sites are hidden from Google while they are on a `workers.dev` address. Only the real domain is indexed.

Cloudflare (client's account): Workers `potterybytolu-preview` and `potterybytolu`; D1 databases `potterybytolu-preview`
and `potterybytolu` (id `7275a3f3-d1b7-42bb-a8ce-ac9b2b0ce62a`, schema + real content loaded, no sample data);
R2 bucket `potterybytolu-media` (shared by both — public photos only).

## 1. Keys and passwords (before launch day)

Secrets are typed into the Cloudflare dashboard only — never chat, never email:
Workers & Pages → the worker → Settings → Variables and Secrets → Add → type **Secret**.
Do it on **both** workers (sandbox values on the preview, live values on production).

| Name | Type | Where it comes from |
|---|---|---|
| `SQUARE_ACCESS_TOKEN` | Secret | Square Developer → the app → Credentials (Sandbox tab for preview, Production tab for production) |
| `SQUARE_WEBHOOK_SIGNATURE_KEY` | Secret | Square Developer → Webhooks → Subscriptions → the subscription → Signature key |
| `SQUARE_APP_ID`, `SQUARE_LOCATION_ID` | Text (public) | Same Credentials page / Locations. Can be sent in chat; they go in `wrangler.jsonc` |
| `SMTP_PASSWORD` | Secret | Password of the studio mailbox at Hostinger (tolu@potterybytolu.com). **Or** enter it in the admin: Settings → Connections (owner only, checked with Hostinger, stored encrypted; a password saved there is used first) |
| `GOOGLE_CLIENT_SECRET` | Secret | Google Cloud → the project → Credentials → the OAuth client → Client secret |
| `GOOGLE_CLIENT_ID` | Text | Same page → Client ID. Can be sent in chat; it goes in `wrangler.jsonc` |
| `GOOGLE_TOKEN_KEY` | Secret | Already set on both workers (random; it encrypts each person's Google connection). Do not change it — changing it disconnects everyone. |

Square webhook subscriptions (event `payment.updated`):
- Sandbox → `https://potterybytolu-preview.potterybytolu.workers.dev/api/square/webhook`
- Production → `https://potterybytolu.com/api/square/webhook`

Apple Pay (Google Pay needs nothing; card payments always work):
1. developer.squareup.com → the app → **Apple Pay** (Sandbox mode for the preview, Production mode for the live site).
2. **Add Sandbox Domain** / **Add Domain**: `potterybytolu-preview.potterybytolu.workers.dev` (sandbox), `potterybytolu.com`
   and `www.potterybytolu.com` (production). Download the verification file each time it is offered.
3. Admin → Settings → Connections → "Apple Pay and Google Pay" → upload the file (needs the owner's admin password).
4. Back in Square, click **Verify**. The Apple Pay button then shows in Safari on devices with Apple Pay set up.

Google Calendar ("Connect Google Calendar", one-time setup by the developer):
1. console.cloud.google.com → create a project (best in a Google account the studio owns) → APIs & Services → enable **Google Calendar API**.
2. OAuth consent screen: External; app name "Pottery by Tolu"; support email; authorised domain `potterybytolu.com`;
   privacy policy `https://potterybytolu.com/privacy`. Scopes: `calendar.events`, `calendar.calendarlist.readonly`, `openid`, `email`.
   **Publish the app** (in "Testing" Google disconnects everyone after 7 days).
3. Credentials → Create OAuth client ID → Web application → Authorised redirect URIs:
   `https://potterybytolu-preview.potterybytolu.workers.dev/oauth/google/callback`,
   `https://potterybytolu.potterybytolu.workers.dev/oauth/google/callback`, `https://potterybytolu.com/oauth/google/callback`.
4. Client ID → `wrangler.jsonc` (`GOOGLE_CLIENT_ID`, both environments); Client secret → Worker secret `GOOGLE_CLIENT_SECRET` on both workers.
5. In the admin: Settings → Google Calendar → Connect (studio), then each instructor (or send them a one-time link).
   Until Google has verified the app, each person sees "Google hasn't verified this app" once → Advanced → Continue.
6. After launch: submit the consent screen for verification (needs the live domain and the privacy page) to remove that screen.
The older service-account method (`GOOGLE_SA_EMAIL`, `GOOGLE_SA_KEY`, `GCAL_ID`) still works and is used only while the studio has not connected with Google.

Human check (Turnstile) for production: Cloudflare dashboard → Turnstile → Add widget → domains `potterybytolu.com`,
`www.potterybytolu.com`, `potterybytolu.potterybytolu.workers.dev`, mode Managed. Put the **site key** in
`wrangler.jsonc` (`TURNSTILE_SITE_KEY` under production vars) and the **secret key** as Worker secret `TURNSTILE_SECRET`
on `potterybytolu`. **Required before launch**: until both are set the booking forms work without the check, which
leaves the checkout open to bots holding places (Settings → Connections shows "Off" in amber while it is missing).

## 2. Test on the preview (once the sandbox keys are in)

- [ ] Book a 6-week class with a Square sandbox test card (4111 1111 1111 1111, any future date, any CVV).
- [ ] Pay with Google Pay in Chrome (sandbox shows a test card) and, once the domain is verified, Apple Pay in Safari.
- [ ] Confirmation email arrives with the calendar file and the three free studio codes.
- [ ] The booking appears in the Google calendar.
- [ ] Use one free code on a 2-hour Practice session.
- [ ] Buy a gift card; the recipient email arrives; spend it on a booking.
- [ ] Refund a payment from Finance → Payments.
- [ ] Notifications → Email log shows everything as Sent.

## 3. Owner's checks (before launch day)

- [ ] Owner gets an admin invitation link (Settings → Admin users → Add a user, role Owner) for **production** and signs in.
- [ ] Remove any test admin users. Passwords that were ever typed into a chat must not be reused.
- [ ] Classes → Start dates: enter the real upcoming 6-week start dates (production starts with none).
- [ ] Prices, class sizes, weekly times, open studio rules, event dates — read through each admin section once.
- [ ] Settings: studio details, tax (GST 5%), booking rules, social links.
- [ ] Notifications → Email texts: read each email; switch off any that should not be sent (e.g. the follow-up email).
- [ ] Website → Pages & text: read the Privacy policy and Refund policy. The privacy policy is a plain-language draft —
      the owner should confirm it matches how the studio really handles customer information.
- [ ] Answer the open questions at the end of this file.

## 4. Domain (can be done days before launch — nothing changes for visitors)

DNS is at Hostinger today. A Worker can only answer on a domain whose DNS is on Cloudflare.

- [ ] Cloudflare dashboard → Add a domain → `potterybytolu.com` → Free plan. Cloudflare copies the existing DNS records.
- [ ] **Check the copied records before continuing** — email depends on them: all `MX` records, the `TXT` record starting
      `v=spf1`, the DKIM records (`hostingermail-…._domainkey`), `_dmarc`, and the `A`/`CNAME` records for the website.
      Write down the current website `A` record value (the Hostinger IP) — it is the way back if anything goes wrong.
- [ ] At Hostinger (where the domain is registered) change the nameservers to the two Cloudflare gives you.
- [ ] Wait until Cloudflare shows the domain as Active. The old WordPress site keeps working exactly as before.
- [ ] Send a test email to and from tolu@potterybytolu.com to confirm mail still works.

## 5. Launch day

1. [ ] **Owner** closes bookings on the old site (Amelia: switch services off or put up a notice) so nothing new arrives mid-move.
2. [ ] Re-run the full copy in `scripts/live-sync/` (README → "Full history copy"): `5-pull-all.cjs` →
       `catalog.cjs production` → `build-full.mjs` → `apply-sql.cjs production import-full.sql`. It reads the old site
       without changing it and brings over everything new since the last run (customers, bookings in any status,
       payments, open studio packages, gift cards incl. printed ones, gift card orders); upcoming bookings cancelled or
       moved there are updated here too. Running it twice is safe. Delete the data files afterwards.
3. [ ] Check in the admin: Bookings (upcoming count = the old site's), Finance → Payments, Gift cards (active balances),
       Finance → Printed gift cards (the 36 cards printed on the old site are there, same codes — their QR codes keep working).
4. [ ] Gift card order #4815 on the old site ($100, "processing", no code was ever made): check with the buyer.
5. [ ] In `wrangler.jsonc`, uncomment the two `routes` lines under `production`, set `"AUTO_EMAILS": "on"` (reminders,
       follow-ups and waiting-list emails start coming from the new site), then `npm run deploy`.
       Cloudflare points potterybytolu.com and www at the new site within a minute.
6. [ ] Smoke test on the real domain with a real card: book the cheapest item, check the email and calendar, then refund it
       from Finance → Payments. In Square Developer → Webhooks the delivery log should show `200`.
7. [ ] Google Search Console: add `https://potterybytolu.com/sitemap.xml`.
8. [ ] Update ad links to the new shortcut addresses (`potterybytolu.com/go/<name>`, shown under Booking shortcuts).

**If something is badly wrong (rollback, about 2 minutes):** Cloudflare → Workers → `potterybytolu` → Settings → Domains &
Routes → remove both custom domains; then DNS → add back the `A` record you wrote down in step 4. The old site is back.
Bookings taken on the new site in the meantime stay in its admin.

## 6. After launch

- Keep WordPress untouched at Hostinger for 3–4 weeks as a fallback, then cancel that hosting (keep the **email** plan).
- Look at Notifications → Email log daily for the first week (anything under "Failed" needs a look).
- Emails titled "ACTION NEEDED" mean a card was charged for a checkout that had already closed and the automatic refund did
  not go through — refund it in Square.
- Backups: Cloudflare D1 keeps 30 days of history automatically. To go back to an earlier moment:
  `npx wrangler d1 time-travel restore potterybytolu --timestamp=<ISO time> --env production`.
- Logs: Cloudflare → Workers → `potterybytolu` → Observability. Order links and personal details are not logged.

## Safety features worth knowing about

- Card numbers never reach the website: Square's own card field sends them straight to Square.
- Booking forms have a Cloudflare "are you human" check (Turnstile). It is usually invisible.
- Six declined cards from one address in an hour pauses card payments for that address; forty across the whole site
  pauses card payments for the rest of that hour (stops card-testing bots). Junk sent by scripts does not count.
- Six wrong gift/coupon codes from one address → 15-minute pause for that address (also when sent all at once).
- One email address can hold at most three unfinished checkouts at a time (each hold lasts 15 minutes).
- A payment, a free confirmation and "abandon" can never run on the same order at the same time, so a gift card
  balance can't be given back on an order that was paid.
- Admin: five wrong passwords → 15-minute lockout; reset links work once and sign out old devices.
- Staff accounts cannot refund, change settings, import, or manage users.

## Open questions for the owner

1. Open studio windows: old pop-ups say Practice 2nd session within **7** days and Create trim within **4** days; the new
   site uses the decided **9** and **7** days. Confirm.
2. Customer-facing email: Amelia showed potterybytolu@gmail.com; the new site uses tolu@potterybytolu.com everywhere. Confirm.
3. Gift card expiry: the old gift card page said 1 year; the new site says purchased cards never expire (as decided). Confirm.
4. Studio hours on the Contact page don't match the bookable hours in Amelia. Which is right?
5. About page facts: "since 2011", "20 years", "studio opened 2019", "since 2005", "Est. 2021" all appear on the old site.
6. Two "Wheel Throwing – Thursday (Intermediate)" services exist — merge?
7. "Wheel Throwing Beginner" page was booking the Tuesday *Intermediate* service on the old site — intended?
8. Social media links (none were in the export; the footer hides them until entered in Settings).
9. Does the studio use Meta Pixel / Google Analytics for ads? The new site loads no trackers (and the privacy policy says
   so). Adding one is possible but needs the privacy text and the security policy updated together.
10. Follow-up email the morning after a class ("Thank you once again…"): keep it on?
