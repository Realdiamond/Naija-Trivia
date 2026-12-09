# Checkout redesign (Option A) + Apple Pay / Google Pay

Date: 2026-12-09. Approved by the owner from the mockup page ("Option A", plus Apple Pay and Google Pay).

## Why
The owner dislikes today's booking flow:
- Page 1 asks for everything at once (calendar, times, name, email, phone, people, code, checkbox): long and tiring, worst on phones.
- The price, GST and whether a gift card or coupon worked only appear on page 2, after "Continue".
- Page 2 is mostly empty: a big "Almost done" box and a small card form.

Goal: a calm, modern checkout that feels like a good shop. Customers see exactly what they will pay while they type, and phones can pay with one tap.

## Goals
- Step 1, the booking page: only the choice (calendar and times, or the gift card choice). One "Continue" button.
- Step 2, Checkout: details, gift card / coupon / free studio code, payment, and a live order summary on one page.
- A step bar ("Date & time ✓ · Checkout · Done") so customers know where they are.
- The total updates live when the number of people changes or a code is applied, and the code's result shows under the box.
- Apple Pay (Safari with Wallet) and Google Pay (Chrome/Android) buttons above the card form. Each appears only where it works.
- The same look for everything bought online: services, Open Studio packages (several sessions), events, 6-week classes and gift cards.
- Phone first: the summary is a compact bar at the top that opens; the Pay button is large; inputs are 16px so phones don't zoom.

## Non-goals
- Admin dashboard (last phase).
- Payment providers other than Square.
- Changing prices, tax, codes or capacity rules.

## Anti-goals (a failure even if it "works")
- Two people getting the last seat, or seats held by someone who never pays.
- A gift card or coupon used twice, or lost after a failed payment.
- Charging a card when the booking can't be made.
- Hostinger and Cloudflare behaving differently (`src/` stays identical).

## Approaches considered
1. **Option A (chosen): two pages, calendar, then one checkout page.** Fewest pages, total visible before paying, wallets on the same page.
2. Option B: three pages (time, details, pay). Clear, but one more page and click, which matters most on phones.
3. Option C: restyle today's two pages. Least work, but keeps both problems the owner dislikes.

## Key decisions
- **When the spot is held (my call).** In the mockup the hold started at "Continue". Instead it starts on the first **Pay** press, before any charge: create the order and hold, then charge.
  - Why: nobody can block seats by pressing Continue and walking away (security first); no schema change (orders and bookings need a customer); no 15-minute countdown pressure while typing.
  - If the time filled in the meantime, the customer sees "That time was just taken", with their details kept and a link back to the calendar. Nothing is charged.
  - Retries with another card reuse the same order and hold for its 15 minutes. If the customer changes the details, people or code after a failed try, the old order is dropped and a new one is made.
- **People.** The + / − stepper moves to the checkout summary, limited to the spots left at that time (max 10). Booking pages no longer ask for people.
- **6-week classes and gift cards** have no calendar step, so their booking link opens the checkout directly. The gift card checkout shows "Who is it for?" / "Email or printed" first.
- **Turnstile** ("I'm human") moves to the checkout. Its token goes with the Pay request.
- **Wallets.**
  - Square Web Payments SDK `payments.paymentRequest({countryCode:'CA', currencyCode:'CAD', total})`, then `payments.applePay(req)` and `payments.googlePay(req)` with `attach()`.
  - Each wallet initialises inside try/catch; a failure just hides that button.
  - `tokenize()` is called first thing in the click handler, with nothing awaited before it (Apple's rule). The details are checked synchronously before that; if anything is missing, the errors show and nothing is tokenized.
  - The wallet amount is updated with `paymentRequest.update()` whenever the total changes.
- **Apple Pay domain file.** Square needs `/.well-known/apple-developer-merchantid-domain-association` served from the site. The owner pastes the file's text into Admin → Connections (owner only, password re-check, audited); the site serves it as plain text. Then the owner adds the domain in the Square Developer Console (Apple Pay → Add domain). Google Pay needs nothing in Square.
- **The old payment page** `/order/:id` (still used by admin-made orders and links in emails) gets the same new layout. Its logic is unchanged.

## Data flow
1. Booking page: calendar → Continue = `GET /book/<kind>/<ref>/checkout?date=&time=` (or `s=` per package session, or `amount=` for gift cards). Read-only.
2. Checkout page (`GET`): checks the picks are still offered. If not, it goes back to the calendar with the message and picks kept. Shows the summary with the price.
3. Live price: `POST /api/checkout/quote` (JSON: kind, ref, picks, seats, code, amount) returns lines and the total. Read-only; rate-limited; wrong codes count toward the existing "too many wrong codes" limit; one message for any bad code.
4. Pay press:
   1. client validates the details
   2. card: create the order, then tokenize; wallet: tokenize first, then create the order
   3. `POST /api/checkout/<kind>/<ref>` (details, picks, seats, code, Turnstile) creates the order and hold (the same `createOrder` as today) and returns the order id and charge
   4. `POST /api/orders/:id/pay` (existing) charges
   5. a zero total uses the existing `/order/:id/confirm`

   Square is never called for an order that couldn't be held.
5. Done page: the existing confirmation page, restyled to match.

## Security
- Same-origin checks, rate limits (`book:` 20/10 min per address, `pay:` 12/10 min, site-wide decline pause), honeypot and Turnstile all stay. They move with the requests they protect.
- Quote: validated input only (`isDate`/`isTime`, slugs by route pattern, seats 1–10, amount within gift limits); no writes except the code-fail counter.
- Apple Pay file: owner-only, max 20 KB, plain text, served with `Content-Type: text/plain` and `X-Content-Type-Options: nosniff`.
- CSP: allow Apple Pay and Google Pay hosts only where Square's SDK needs them (pay.google.com, Apple's Apple Pay JS).

## Testing
- **Fake Square for tests** (`tests/e2e/fake-square.cjs`):
  - a stand-in SDK script (card form, Apple Pay, Google Pay) and payments API, so the whole checkout, including declines, runs locally on both versions
  - only used when `SQUARE_SDK_URL` / `SQUARE_API_BASE` are set
  - always ignored when `SQUARE_ENV` is production
- **New checkout test:** step bar; the price updates with people and codes; bad code message; a wrong code limit; gift card covering everything; decline then retry with another card; time taken while typing; Turnstile on preview; phone layout with nothing wider than the screen.
- **Existing tests** that book through the old form (booking-calendar, same-time-booking, printed-gift-cards, class-dates, cancel-codes) move to the new flow.
- **Preview (Square sandbox):** a real sandbox card payment through the new page.
- Full test run on Cloudflare local, Hostinger local, and preview.

## Left to the builder
Exact spacing and colours within the site's existing palette and fonts, wording of small notes, and the Google Pay button options (black, full width).
