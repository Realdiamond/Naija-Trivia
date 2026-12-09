# Checkout Redesign (Option A) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Booking page = only the choice; one new Checkout page = details + code + Apple Pay / Google Pay / card + a live order summary.

**Architecture:**
- The booking page's Continue becomes a GET to `/book/<kind>/<ref>/checkout`, carrying the picks in the address.
- The checkout page is server-rendered (Hono JSX) and driven by `public/js/checkout.js`.
- The JSON endpoints reuse `createOrder` / `/api/orders/:id/pay`. The spot is held on the first Pay press, before any charge.

**Tech Stack:** Cloudflare Workers + Hono JSX + D1, and the Hostinger Node + MariaDB twin (shared `src/`); Square Web Payments SDK; Playwright e2e; vitest.

**Spec:** `docs/superpowers/specs/2026-12-09-checkout-redesign-design.md`

## Global Constraints
- `src/` and `public/` stay byte-identical between `potterybytolu-rebuild` and `potterybytolu-hostinger`. Only tests, docs and `hostinger/` may differ.
- No schema change. Capacity is enforced only by `createOrder`'s conditional holds.
- Every POST keeps `sameOrigin`, a rate limit, and (for creating orders) the honeypot and Turnstile.
- One message for any bad code: `That code isn’t valid, or it has already been used.` Wrong codes count toward the existing `codefail:<ip>` limit (6 per 15 min).
- Inputs 16px; at 390px nothing is wider than the screen; prices `white-space: nowrap`.
- Commit trailer:
  - `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
  - `Claude-Session: https://claude.ai/code/session_012AMCQBCVuaGAaZDgmow5us`
- Never merge to main or open a PR to main.

## Review Focus
1. A double-tapped Pay, or a second tab: exactly one order and one charge. Test: two Pay presses in quick succession → one order and one payment.
2. A card declines, then the customer edits their email and pays with another card: the old order is dropped (seats freed, code restored), and the new order is charged. Test in `checkout.cjs`.
3. A gift card covers everything: no card form; a "Confirm booking" button; the balance drops once. Test in `checkout.cjs`.
4. The time fills between opening checkout and Pay: a friendly message, details kept, nothing charged, and a link back to the calendar with the day open. Test in `checkout.cjs`.
5. Odd address input (`seats=999`, `amount=5`, impossible dates, an unknown slug) never gives a 500: the page clamps or goes back to the calendar. Test in `checkout.cjs`.

---

### Task 1: Fake Square for tests (SDK + API), env overrides

**Files:**
- Create: `tests/e2e/fake-square.cjs` (port 8796)
- Modify: `src/booking/square.ts`, `src/lib/security.ts`, `src/env.ts`, `.dev.vars`, `hostinger` test env script (`$S/hserver.sh`)

**Interfaces:**
- Produces:
  - `sdkUrl(env)` returns `env.SQUARE_SDK_URL` when it is set and `SQUARE_ENV !== 'production'`
  - `base(env)` likewise uses `env.SQUARE_API_BASE`
  - the CSP adds the override's origin to script-src, connect-src and frame-src only in that case
- The fake SDK:
  - `window.Square.payments(app, loc)` returns `{ card(), applePay(req), googlePay(req), paymentRequest(opts) }`
  - `card.attach(sel)` renders a plain input `[data-fake-card]`
  - `tokenize()` returns `{status:'OK', token:'cnon:' + inputValue}`
  - `applePay` resolves, so the button shows
  - `googlePay.attach(sel)` renders `button[data-fake-gpay]`
  - `paymentRequest().update()` records the amount in `window.__wallet = {amount}`
- The fake API:
  - `POST /v2/payments` approves, unless `source_id` contains `declined`, in which case it returns the Square error `CARD_DECLINED`
  - `GET /_payments` lists the calls received (for test assertions)

- [ ] Step 1: Write `fake-square.cjs`. Run it and `curl -s localhost:8796/sdk.js | head -1` (expected: JS).
- [ ] Step 2: Set the env overrides in `.dev.vars` (`SQUARE_ENV=sandbox`, `SQUARE_APP_ID=sandbox-test`, `SQUARE_LOCATION_ID=LTEST`, `SQUARE_ACCESS_TOKEN=test-only`, `SQUARE_SDK_URL=http://localhost:8796/sdk.js`, `SQUARE_API_BASE=http://localhost:8796`) and in the Hostinger e2e server script.
- [ ] Step 3: Unit test in `src/booking/square.test.ts`. The override is ignored when `SQUARE_ENV: 'production'`; it is used for sandbox.
- [ ] Step 4: Commit.

### Task 2: Server: quote, checkout page data, create-order and abandon endpoints

**Files:**
- Modify: `src/booking/orders.ts` (add `quoteOrder`), `src/booking/routes.tsx` (new routes; remove `POST /book/<kind>/<ref>`)
- Test: `src/booking/quote.test.ts` (vitest), `tests/e2e/checkout.cjs` (API section)

**Interfaces:**
- `quoteOrder(env, input: ItemInput, codeRaw: string): Promise<{ description: string; price: Price; code: { type: string; code: string } | null }>`
  - the same `resolve` + `lookupCode` + `priceOrder` as `createOrder`, with no writes
  - throws `CheckoutError` as `createOrder` does
- `buildInput(kind, ref, f: { date?, time?, slots?: Pick[], seats?, amount?, gift?: {...} }): ItemInput`
  - moved from `handleBook`, so the quote and create endpoints share it
- `GET /book/:kind{service|package|event|cohort}/:ref/checkout` and `GET /book/gift-card/checkout`
  - render the Checkout page (Task 3)
  - picks no longer offered → 303 to the booking page with `?date=&time=` / `s=` and `&gone=1`; the booking page shows "That time was just taken…"
- `POST /api/checkout/quote`
  - JSON in: `{kind, ref, date, time, slots[], seats, amount, code}`
  - JSON out: `{ok:true, lines:[{label, cents}], total, dueNow, gift, charge, codeMsg}` or `{ok:false, field, error}`
  - rate limit `quote:<ip>` 60 per 10 min
- `POST /api/checkout/:kind/:ref` (and `/api/checkout/gift-card`)
  - JSON in: contact, gift fields, picks, seats, code, `agree`, `website`, `turnstile`
  - JSON out: `{ok:true, order, charge, confirmUrl?}` or `{ok:false, errors:{field: msg}}` (status 400/409/429)
- `POST /api/orders/:id/abandon` calls `abandonOrder` for a pending, unpaid order (same-origin; rate limit `book:`)
- The cohort and gift-card booking links (`/book/cohort/:id`, `/book/gift-card`) redirect 303 to their checkout. The waitlist stays as is.

- [ ] Step 1: Vitest `quote.test.ts`:
  - a service at 5000¢ × 2 people with 5% GST gives `total 10500`
  - a 10% coupon gives a discount line of 1000
  - an unknown code throws `code_invalid` with the one message
- [ ] Step 2: Run it (expected: FAIL, `quoteOrder` missing). Implement. Run it (expected: PASS).
- [ ] Step 3: Implement the routes. API checks in `checkout.cjs`:
  - a quote with `seats=2` gives total 10500
  - a bad code gives `field:'code'`
  - a create with missing name gives `errors.name`
  - a create on a full time gives 409 `full`
  - `seats=999` gives a 400 seats error, never a 500
- [ ] Step 4: `npx tsc --noEmit` clean. Commit.

### Task 3: Checkout page and restyled order pages (markup + CSS)

**Files:**
- Create: `src/booking/checkout.tsx` (`CheckoutPage`, `OrderSummary`, `StepBar`)
- Modify: `src/booking/routes.tsx` (booking page: no details form, Continue = GET to checkout; `/order/:id` pay and done pages use `StepBar` / `OrderSummary`), `public/styles.css` (new `.ck-*` rules; remove unused `.co-form` detail styles only where nothing uses them)

**Layout:**
- **Laptop:** two columns, the form (max 560px) and a sticky summary (380px).
- **Phone:** step bar, then a compact summary bar (title, date, total, "Details ▾" opens the full summary), then the form.
- **Step bar:** `Date & time ✓ — Checkout — Done`. Cohorts show `Class ✓`; gift cards show `Amount ✓`.
- **Summary:** title, date line with "Change" (back to the booking page with the picks), the people stepper (− n +, max = spots left at that time, capped at 10; hidden for packages and gift cards), the code box + Apply + message, price lines, total, deposit note when there is one.
- **Form sections, in order:**
  1. gift card only: "Who is it for?" and delivery options (moved from today's form, same field names)
  2. "Your details": name, then email + phone side by side on laptop
  3. "Payment": the wallet row (Apple Pay, Google Pay; hidden until available), the "or pay by card" divider, the card field, the agree checkbox, the Turnstile widget, the Pay button with the amount, and the lock note
- Zero charge: the Payment section is replaced by a "Confirm booking" button.

- [ ] Step 1: Build it. Screenshot at 390 and 1280. Check: no horizontal scroll at 390; the Pay button visible without scrolling past the form; the summary sticky on laptop.
- [ ] Step 2: Commit.

### Task 4: `public/js/checkout.js` (live total, wallets, pay flow)

**Files:**
- Create: `public/js/checkout.js`; add it to `src/static.ts` and `src/modules.d.ts` as `/js/checkout.js`
- Modify: `public/js/book.js` (Continue goes to the checkout; no name scroll), `public/js/pay.js` (still used by `/order/:id`; share helpers via a small duplicated block, no build step)

**Behaviour:**
- People +/− or Apply → POST the quote (debounced 250ms). Re-render the lines, total, Pay label and the `?seats=` in the address. Wallets get `paymentRequest.update({total:{amount, label:'Pottery by Tolu'}})`.
- Pay (card):
  1. validate the fields synchronously (errors under each field, focus the first)
  2. `ensureOrder()`
  3. `card.tokenize({amount, currencyCode:'CAD', intent:'CHARGE', customerInitiated:true, sellerKeyedIn:false, billingContact})`
  4. `/api/orders/:id/pay`
  5. success → `location.href = redirect`
- Pay (wallet): validate synchronously, then `wallet.tokenize()` (nothing awaited before it), then `ensureOrder()`, then pay.
- `ensureOrder()`:
  - reuses the last order when the fingerprint (contact + seats + code + picks) is unchanged and its hold hasn't expired
  - otherwise POSTs abandon for the old one (fire and forget) and creates a new one
  - create errors map to fields: `full` → a banner with a "Pick another time" link to the booking page with the day open
- Busy lock: the buttons are disabled and "Processing…" shows while a request runs. A second press is ignored.
- Zero charge: `ensureOrder()`, then POST `confirmUrl` as a form submit.

- [ ] Step 1: Write it. Then, in `checkout.cjs` (fake Square):
  - a card payment goes through
  - Google Pay goes through
  - Apple Pay goes through
  - a decline shows the error, then retrying with a good card succeeds on the same order (one order id)
  - after a decline, changing the email makes a new order and the old one is expired
  - a gift card covering everything gives Confirm and a paid order
  - a double-click on Pay gives one payment in `/_payments`
  - after the time is filled by others, Pay gives the "just taken" banner and nothing charged
- [ ] Step 2: Commit.

### Task 5: Apple Pay domain file and payment permissions

**Files:**
- Modify: `src/admin/connections` page (wherever Connections lives: `src/admin/*.tsx`), `src/index.ts` or the routes file for the public route, `src/lib/security.ts`

**Interfaces:**
- Setting `apple_pay_domain_file` (text ≤ 20000 chars). It is saved on the Connections page (owner only, `requirePassword`, audit `apple_pay_file`).
- `GET /.well-known/apple-developer-merchantid-domain-association`:
  - the stored text, `Content-Type: text/plain`, `Cache-Control: public, max-age=3600`
  - 404 when it is not set
- `Permissions-Policy`: `payment=(self "https://pay.google.com" "https://*.squarecdn.com")`. CSP: add `https://pay.google.com https://*.google.com https://*.gstatic.com` to script, frame, img and connect.
- The Connections page shows a short "Apple Pay: 3 steps" help text.

- [ ] Step 1: e2e in `checkout.cjs` (local, admin):
  - save the file text, then GET the path and it returns that text as `text/plain`
  - a non-owner gets 403
- [ ] Step 2: Commit.

### Task 6: Move existing tests to the new flow; mirror; full runs; deploy preview

**Files:**
- Modify:
  - `tests/e2e/booking-calendar.cjs`
  - `same-time-booking.cjs` (concurrency via the create endpoint, from many browser contexts)
  - `printed-gift-cards.cjs`
  - `class-dates.cjs`
  - `cancel-codes.cjs`
  - `security.cjs` (new endpoints: same-origin and rate limits)
  - `docs/HANDOFF.md`, `docs/HOSTINGER.md`
- Mirror to `/home/user/pbt-hostinger` (src, public, tests; keep each test's Hostinger header).

- [ ] Step 1: Cloudflare local: tsc, vitest, every e2e suite (with fake Square, fake SMTP and fake Google running). All pass.
- [ ] Step 2: Hostinger: build, unit tests, `hall.sh` plus `checkout.cjs`. All pass.
- [ ] Step 3: Deploy to preview. Run `checkout.cjs` in `D1_REMOTE` mode with a real Square sandbox card (4111 1111 1111 1111 in Square's frame), then booking-calendar, days-off and same-time.
- [ ] Step 4: A security review subagent on the diff; fix its findings; re-run the affected suites.
- [ ] Step 5: Commit, push both branches.
