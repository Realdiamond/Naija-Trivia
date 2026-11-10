# Deploying Shey You Sabi? to Heroku (staging)

**Build plan step 1.6.** This guide sets up a staging copy of the game on Heroku in the Europe region, so the team can play it on real phones and computers before launch. It takes about an hour the first time. Nothing here needs a developer; you need a Heroku account with a payment card, and a terminal.

## What you will have

Two Heroku apps built from this one repository:

| Heroku app | What it runs | Address (example) |
|---|---|---|
| **Game** (`SHEYYOUSABI_APP=game`) | `web`: the API, which also serves the web app, takes the analytics events and runs the party rooms; `worker`: duel expiry, turn reminders, question stats, analytics loading. Migrations run on every release | `https://sheyyousabi-staging-1234.herokuapp.com` |
| **Admin** (`SHEYYOUSABI_APP=admin`) | `web`: the staff admin console | `https://sheyyousabi-admin-staging-5678.herokuapp.com` |

The web app and the API share one address on purpose: the sign-in cookie only works when they do, and `herokuapp.com` treats every app as a separate site.

Keep the game app at **one web dyno**. Party rooms live in the memory of the dyno that runs them, and Heroku can't send a player to a particular dyno, so a second web dyno would split the rooms. One dyno holds hundreds of players at once. A restart or deploy ends the rooms that are playing (players are told the room closed), so deploy when nobody is mid-party.

**Monthly cost** (check [Heroku pricing](https://www.heroku.com/pricing), it changes): the Eco dyno plan at US$5, Heroku Postgres Essential-0 at US$5 and Heroku Key-Value Store Mini at US$3. **US$13 a month**, which the GitHub Student credit (US$13 a month) pays for. The Eco plan is 1,000 dyno hours a month shared by every Eco dyno on the account, so it covers the game web, the game worker and the admin web together.

Heroku has no spending limit to set, but nothing here is billed by use: each item has a fixed monthly price, so the bill only goes up if someone adds or upgrades something (a Basic dyno, a second dyno, a bigger database, or any add-on not made by Heroku, which the credit doesn't cover). When the 1,000 hours run out, the Eco apps sleep until the next month instead of costing more. The [cost guard](#cost-guard) checks all of this every hour and tells you if anything changes.

Eco dynos sleep after 30 minutes with no visits, and the worker sleeps with the web dyno. While the app sleeps, the worker's jobs (reminders and pushes, ending overdue duels, picking the Daily) wait until someone opens it, and that first visit takes a few seconds while it wakes. That is fine for testing. Before launch, move to Basic dynos, which never sleep (about US$7 each, about US$29 a month in all): raise the cost guard's budget first, then `heroku ps:scale web=1:basic worker=1:basic`.

## Before you start

1. A Heroku account with billing turned on: <https://signup.heroku.com>.
2. The Heroku CLI on your computer: <https://devcenter.heroku.com/articles/heroku-cli>, then `heroku login`.
3. This repository on your computer (`git clone https://github.com/Realdiamond/Naija-Trivia.git`), with Node 22 and pnpm (`corepack enable`), so you can make the secret keys in step 2.
4. **For the admin console:** a Google OAuth "Web application" client ID (free) from the [Google Cloud Console](https://console.cloud.google.com/apis/credentials). Add the admin app's address (from step 5) under *Authorized JavaScript origins*. Players can still play without Google: as guests, and through duel links.

## 1. Create the game app

```sh
heroku create sheyyousabi-staging --region eu
heroku addons:create heroku-postgresql:essential-0 --app sheyyousabi-staging
heroku addons:create heroku-redis:mini --app sheyyousabi-staging
heroku buildpacks:set heroku/nodejs --app sheyyousabi-staging
```

If the name is taken, Heroku says so; pick another and use it everywhere below. `heroku apps:info --app sheyyousabi-staging` shows the app's address ("Web URL").

## 2. Set its settings

**From a phone, with no computer (steps 1 to 4 in one go):** create the app in the dashboard (**New → Create new app**, Europe), subscribe to Eco (Account settings → Billing), and set the `HEROKU_API_KEY` secret (steps 1 and 2 of the [cost guard](#cost-guard)). Then on GitHub open **Actions → Set up and deploy Heroku app → Run workflow**, check the app's name, tick **seed_questions** the first time on staging, and run it. It:

- stops before starting anything if the Eco plan is off, so nothing runs on a Basic dyno;
- adds Heroku Postgres (Essential 0) and Key-Value Store (Mini) if the app has none;
- makes the secret keys below and sends them straight to Heroku, and sets the other settings in this step with the app's own address (the log lists only the names of the settings, never their values);
- builds and releases the commit it runs on (the migrations run in the release), and starts `web` and `worker` on one Eco dyno each;
- with **seed_questions**, loads the repository's questions as live, as in step 4.

It only adds what is missing, so running it again is safe; running it with **deploy** ticked later deploys the newest `main`. Google sign-in (below) and the first staff owner (step 4) you still add yourself.

**From a computer:** make the secret keys from the repository folder:

```sh
pnpm install
pnpm --filter @sheyyousabi/api keys sheyyousabi-staging
```

It prints a `heroku config:set …` command with a new key pair, the analytics key, the key for sign-in codes (`OTP_SECRET`) and the web push key (`VAPID_PRIVATE_KEY`, so players on the web get notifications). **Run that command as printed**, and keep it private. Then set the rest, using your app's address:

```sh
heroku config:set --app sheyyousabi-staging \
  SHEYYOUSABI_APP=game NODE_ENV=production \
  PGSSLMODE=no-verify REDIS_TLS_VERIFY=false EVENTS_IN_API=true \
  PUBLIC_WEB_URL=https://sheyyousabi-staging-1234.herokuapp.com \
  CORS_ORIGINS=https://sheyyousabi-staging-1234.herokuapp.com
```

| Setting | Why |
|---|---|
| `PGSSLMODE=no-verify`, `REDIS_TLS_VERIFY=false` | Heroku's database and Redis use encrypted connections with certificates Node can't check |
| `EVENTS_IN_API=true` | The API takes the app's analytics events itself, so there is no separate ingest app to pay for |
| `PUBLIC_WEB_URL`, `CORS_ORIGINS` | The app's own address: duel links and link previews use it, and the sign-in cookie only refreshes from it |

Optional, for Google sign-in for players (both the same web client ID; Android and iOS client IDs join the first list later):

```sh
heroku config:set --app sheyyousabi-staging \
  GOOGLE_CLIENT_IDS=1234-abc.apps.googleusercontent.com \
  EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=1234-abc.apps.googleusercontent.com
```

`EXPO_PUBLIC_…` settings are built into the web app, so change them before deploying, or deploy again after.

## 3. Deploy

Either connect GitHub in the Heroku dashboard (the app's **Deploy** tab → GitHub → this repository → **Enable Automatic Deploys** from `main`, then **Deploy Branch**), or push from your computer:

```sh
heroku git:remote --app sheyyousabi-staging
git push heroku main
```

The build installs everything, builds the API, the web app and the light party client (what party links open in a browser), and then runs the database migrations (the release phase). It takes about 5–10 minutes. Then start both processes:

```sh
heroku ps:scale web=1:eco worker=1:eco --app sheyyousabi-staging
```

In the dashboard instead: the app's **Resources** tab, the pencil next to each of `web` and `worker`, switch it on and **Confirm**. Both should say **Eco**; if one says Basic, check the Eco plan is subscribed (Account settings → Billing).

Open the app's address: you should see the green welcome screen.

## 4. Questions and the first staff owner

Both commands below also work from a phone: in the dashboard, **More → Run console**, and type the part in quotes.

The questions in the repository are drafts until the team checks them (doc 04). To play them on staging anyway:

```sh
heroku run --app sheyyousabi-staging \
  "cd apps/api && SEED_LIVE_ALLOWED=yes node dist/scripts/seed.js --live"
```

The Daily needs at least 7 live questions, so it appears once this has run. Never set `SEED_LIVE_ALLOWED` on the real production app. On production, questions arrive through the admin console instead: **Import** takes a category file from the question bank, a fact-checker approves each question under **Questions**, and an editor publishes them. Then make yourself the first owner of the admin console, with the Google account you will sign in with:

```sh
heroku run --app sheyyousabi-staging \
  "cd apps/api && node dist/scripts/admin-add.js you@gmail.com 'Your Name' owner"
```

## 5. Create the admin app

```sh
heroku create sheyyousabi-admin-staging --region eu
heroku buildpacks:set heroku/nodejs --app sheyyousabi-admin-staging
heroku config:set --app sheyyousabi-admin-staging \
  SHEYYOUSABI_APP=admin NODE_ENV=production \
  API_URL=https://sheyyousabi-staging-1234.herokuapp.com \
  ADMIN_GOOGLE_CLIENT_ID=5678-xyz.apps.googleusercontent.com
heroku config:set --app sheyyousabi-staging ADMIN_GOOGLE_CLIENT_IDS=5678-xyz.apps.googleusercontent.com
```

The last line tells the API to accept that Google client for staff. If your team uses Google Workspace, also set `ADMIN_GOOGLE_DOMAIN=yourdomain.com` on the game app, so only Workspace accounts get in.

Deploy the same repository to it (GitHub in the dashboard, or `git push` to its own remote) and start it:

```sh
heroku git:remote --app sheyyousabi-admin-staging --remote heroku-admin
git push heroku-admin main
heroku ps:scale web=1:eco --app sheyyousabi-admin-staging
```

Open its address and sign in with Google. Add more staff on **Staff and roles**.

## 6. Try it

- **Two players, one duel (the M1 goal):** open the game's address on a computer, tap **Start playing**, then **Challenge a friend → Send a duel link**, play round 1 and send the link on WhatsApp to a phone. Open it on the phone, accept, and take turns until the result.
- **The Android app:** on your computer, `cd apps/app`, put `EXPO_PUBLIC_API_URL=https://sheyyousabi-staging-1234.herokuapp.com` in `.env`, run `pnpm dev`, and scan the QR code with Expo Go on an Android phone.
- **The Daily:** the orange card on Home opens today's 7 questions. Play them, share the grid on WhatsApp, and open **Leaderboards** (the trophy). A new Daily starts at midnight, Nigerian time; the worker picks it at 23:00.
- **Link previews and pictures:** paste a duel link into a WhatsApp chat: the preview shows who sent the challenge. After a duel or a Daily, **Share picture for Status** makes the picture for WhatsApp Status (on a computer it downloads).
- **The admin console:** search the player's username or user ID; their timeline shows the game within a minute or two.

## Cost guard

A GitHub Action checks the whole Heroku account every hour (`scripts/cost-guard.mjs`): every app on it, not only the game. It runs on GitHub, so it keeps checking while the Eco apps sleep and uses none of their hours. Heroku charges by the second, so an hour of a mistake costs very little: an extra US$5 add-on costs under one cent an hour.

- It adds up the monthly price of everything on the account: the Eco plan, any paid dyno and every add-on. A paid add-on from a company other than Heroku counts as over budget whatever the total, because the Student credit doesn't pay for those.
- Over the budget (US$13 unless you change it), it acts, cheapest loss first. Paid dynos go back to Eco, or stop if they can't. Then add-ons added in the last 24 hours are removed, newest first, until the account is within budget. Older add-ons, and the game app's own database and Redis, are never removed, because removing an add-on deletes its data; it tells you instead. So a second app on the account can use the shared Eco hours for free, but a database of its own (US$5) is removed within the hour.
- It warns when fewer than 100 Eco hours are left, or when at this month's rate they will run out before the 1st, and when Heroku has an unpaid bill.
- A warning opens an issue called **Heroku cost alert** in this repository that mentions you, so GitHub emails you and the GitHub app notifies you. While the problem lasts it comments again every 12 hours, and it closes the issue itself once all is well. Each run's report (every item with its price, and the Eco hours left) is under **Actions → Heroku cost guard**.

To turn it on:

1. On Heroku, **Account settings → API Key → Reveal**, and copy the key. It is a secret: put it only into GitHub as below, never into chat.
2. On GitHub, in this repository: **Settings → Secrets and variables → Actions → New repository secret**, named `HEROKU_API_KEY`, with the key as its value.
3. **Actions → Heroku cost guard → Run workflow** checks straight away. A green run means everything is within budget.

Optional settings, under **Settings → Secrets and variables → Actions → Variables**: `HEROKU_MONTHLY_BUDGET` (US$, default `13`; raise it before moving to Basic dynos, or the guard moves them back), `ECO_HOURS_WARNING` (hours, default `100`) and `COST_GUARD_STOP` (`false` makes it only warn) and `HEROKU_GAME_APP` (the app whose database and Redis it never removes, default `sheyyousabi-staging`). **Run workflow** with **check_only** ticked reports without changing anything. If you regenerate the Heroku API key, update the secret too. GitHub pauses scheduled runs in a repository with no activity for 60 days; **Actions → Heroku cost guard → Enable workflow** starts it again. GitHub's timer is best effort: it can run late or skip a slot when GitHub is busy. **Actions → Heroku cost guard** lists every run; if the newest is more than two hours old, press **Run workflow** and tell the developers.

In a private repository, GitHub Actions has a free monthly allowance of minutes (2,000 on GitHub Free, 3,000 on GitHub Pro, which comes with the Student pack), and every run counts as at least one whole minute. The cost guard takes about 720 a month, CI about 10 for each push, and a deploy about 5. When the allowance runs out, GitHub stops running workflows, the cost guard included, until the next month, unless a budget lets it charge: keep the Actions budget under **Settings → Billing and licensing → Budgets and alerts** at US$0 with "Stop usage when budget limit is reached" on. Deploys work in a private repository: the setup workflow fetches the code for Heroku with its own GitHub token.

## When something goes wrong

| What you see | What to do |
|---|---|
| The build fails | `heroku builds:output --app <app>` shows why. Most often a missing setting from step 2 |
| "Release failed" | The migrations failed: `heroku releases:output --app sheyyousabi-staging` |
| The site shows "Application error" | `heroku logs --tail --app <app>`. `Missing required production settings` means a key from step 2 is missing |
| Signed out on every reload | `PUBLIC_WEB_URL` and `CORS_ORIGINS` must be exactly the address in the browser, with `https://` and no slash at the end |
| No questions | Run the seed command in step 4 |
| The admin console says "No access" | That Google account is not on the staff list: run `admin-add.js` from step 4 for it |
| The slug is too big (over 500 MB) | Not expected: a rehearsal of the Heroku build measured about 290 MB for the game app and 320 MB for the admin app, and the Sentry libraries (step 2.8e) add about 30 MB to each. If it happens, tell the developers: the fix is a slimmer install for each app |

## Later

- **Real production:** the same steps on new apps (for example `sheyyousabi` and `sheyyousabi-admin`), with new keys from step 2 and **without** `SEED_LIVE_ALLOWED`. Questions go live through the content workflow (step 2.6).
- **Your own domain:** `heroku domains:add sheyyousabi.app --app sheyyousabi`, then update `PUBLIC_WEB_URL` and `CORS_ORIGINS`. The Android app opens `sheyyousabi.app` links itself; for another domain, build the app with `LINK_HOST` set to it.
- **Staff tools on your phone:** make sure you are on the staff list as owner or admin (step 4), then in the Android app sign in with Google using that same email. A shield appears on Home: tap it, choose the same Google account again, allow notifications, and use your fingerprint or PIN from then on. Staff alerts (problems, every sign-up, payments) then come to the phone straight away, once `FIREBASE_SERVICE_ACCOUNT` is set; switch kinds off under **Alerts → Settings**. The phone stays signed in for 30 days; **Staff phones** in the console lists it and can sign it out if the phone is lost.
- **Push notifications:** in Firebase, **Project settings → Service accounts → Generate new private key** downloads a JSON file. It is a secret: don't send it to anyone. In the Heroku dashboard, open the game app, **Settings → Reveal Config Vars**, add `FIREBASE_SERVICE_ACCOUNT` and paste the whole file as its value (or `heroku config:set FIREBASE_SERVICE_ACCOUNT="$(cat key.json)" --app sheyyousabi-staging`), then delete the file from your computer. The worker sends real pushes from then on; until then it writes them to its log.
- **Links that open the Android app:** in Play Console, **Test and release → App integrity → App signing**, copy the **SHA-256** certificate fingerprint (it is public, not a secret) and set `ANDROID_CERT_SHA256` to it (several, comma-separated, for an upload key too). The API then serves `/.well-known/assetlinks.json`, and challenge, duel and Daily links open in the app when it is installed. `APPLE_TEAM_ID` does the same for iOS later.
- **Email sign-in codes:** make a free account at resend.com. Under **Domains**, add the domain codes come from (for example `sheyyousabi.app`), put the DNS records Resend shows at your domain registrar, and wait until it says **Verified**. Then **API Keys → Create API key** with sending access. The key is a secret: paste it only into Heroku, never into chat. Set `RESEND_API_KEY` to it, `EMAIL_FROM` to the sender on that domain (the default is `Shey You Sabi? <codes@sheyyousabi.app>`), `OTP_SECRET` (already set if you ran the keys command in step 2), and the Turnstile keys below. "Continue with email" then appears in the game. The free plan sends 100 emails a day; past that, players see "We could not send the code" and can still use Google. The same key sends welcome and reminder emails (from `REMINDER_EMAIL_FROM`, default `Shey You Sabi? <hello@sheyyousabi.app>`, same verified domain), no more than the LiveOps value **Welcome and reminder emails a day** (60), so codes always have room. On a paid Resend plan, raise that value on the console's LiveOps page.
- **Turnstile (the human check before a code is sent):** in Cloudflare, **Turnstile → Add widget** for your site's domain gives a site key (public) and a secret key. Set `TURNSTILE_SECRET` to the secret and `EXPO_PUBLIC_TURNSTILE_SITE_KEY` to the site key, then deploy again. Email or phone codes need it.
- **Ads (AdMob):** once AdMob approves the app, in AdMob **Apps → Shey You Sabi? → App settings** copy the **app ID** (`ca-app-pub-…~…`, not a secret). Under **Ad units**, add a **Rewarded** unit (reward: 1 "Reward"; the game pays its own coins, 15 by default, set on LiveOps) and, in its **Server-side verification** settings, set the callback URL to `https://<your game app's address>/v1/ads/ssv` and press **Verify URL** (the API answers it). Add an **Interstitial** unit and an **Adaptive banner** unit (for results screens) too. Under **Blocking controls → Sensitive categories**, block gambling and betting (doc 11 §7). The Android build then needs `ADMOB_ANDROID_APP_ID` (the app ID), `EXPO_PUBLIC_ADMOB_REWARDED_UNIT`, `EXPO_PUBLIC_ADMOB_INTERSTITIAL_UNIT` and `EXPO_PUBLIC_ADMOB_BANNER_UNIT` (the three unit IDs, also not secrets); they are in the `production` profile of `apps/app/eas.json`, so Play builds show real ads and preview builds keep Google's test ads. AdMob also reads `app-ads.txt` at the website on the Play listing; the API serves it (`apps/api/src/share/routes.ts`). Without them the app shows Google's test ads, which pay nothing because AdMob never calls back for them.
- **Selling coin packs (RevenueCat):** in Play Console, **Monetize → Products → In-app products**, create six **consumable** products with the ids `coins_small`, `coins_medium`, `coins_large`, `coins_mega`, `coins_xl` and `coins_xxl` (500, 1,000, 2,200, 3,500, 6,500 and 14,000 coins at ₦300, ₦500, ₦1,000, ₦1,500, ₦2,500 and ₦5,000). At revenuecat.com, make a project, add the Android app (`ng.sheyyousabi.app`) and give RevenueCat Play's service-account credentials as its guide shows; add the six products. **API keys** gives the app's public Android key (`goog_…`, not a secret): the Android build needs it as `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY`. Under **Integrations → Webhooks**, add `https://<your game app's address>/v1/webhooks/revenuecat` and type a long random value (40 letters and digits) as the **Authorization header value**. That value is a secret: put the same one into Heroku as `REVENUECAT_WEBHOOK_AUTH` and nowhere else, never into chat. **Send test event** should then answer 200. Purchases by testers (licence testers in Play Console) arrive marked as test purchases.
- **The game inside Lagos Life (Vatar, 8 Nov 2026):** at lagoslife.app/developers, the game is registered with the **Game URL** `https://sheyyousabi.app/lagos-life/`. Our pages allow framing by Lagos Life's worlds only (`Content-Security-Policy: frame-ancestors`, in `apps/api/src/web.ts`). Put the keys into Heroku (the game app only, never into chat): `VATAR_SECRET` (`vtr_test_…`, then `vtr_live_…` after review) and `VATAR_WEBHOOK_SECRET` (`vtr_whsec_…`); `VATAR_RESULTS_SECRET` waits for staked duels. In the Vatar dashboard, set the **Webhook URL** to `https://sheyyousabi.app/v1/webhooks/vatar`, and add six products whose **product id is the pack's sku** at its Naira price: `coins_small` ₦300, `coins_medium` ₦500, `coins_large` ₦1,000, `coins_mega` ₦1,500, `coins_xl` ₦2,500, `coins_xxl` ₦5,000 (a purchase of anything else, or at another price, gives no coins and raises a staff alert). Then play it in the Vatar sandbox, make a test purchase, and submit for review from the dashboard. Without `VATAR_SECRET`, /lagos-life/ can't sign anyone in.
- **Selling coin packs on the website and the iPhone web app (Paystack):** at dashboard.paystack.com, **Settings → API Keys & Webhooks**. Put the **Secret Key** into Heroku as `PAYSTACK_SECRET_KEY` (the game app only, never into chat): the test key (`sk_test_…`) first, so no real money moves and purchases are marked as tests; the live key (`sk_live_…`) once Paystack has approved the business. On the same page set the **Webhook URL** to `https://<your game app's address>/v1/webhooks/paystack` (for the test and the live mode each); the server checks Paystack's signature with the secret key, so there is nothing else to copy. Leave the **Callback URL** empty: the game sends its own (`/shop`). Paystack's test cards (e.g. `4084 0840 8408 4081`, any future date, CVV `408`, PIN `0000`, OTP `123456`) then buy coins on the website. Without the key, the website shop says buying is coming soon.
- **Threshold alerts by email and Slack:** alert rules (console → **Alert rules**) always reach staff phones. For email too, set `ALERT_EMAILS` on the game app to the addresses, comma-separated (`heroku config:set ALERT_EMAILS=ops@sheyyousabi.app,owner@sheyyousabi.app --app sheyyousabi-staging`); it uses the same Resend key as email sign-in codes. For Slack, add an **Incoming Webhook** to a channel (Slack → Apps → Incoming Webhooks) and set its URL as `SLACK_ALERTS_WEBHOOK_URL`. That URL lets anyone post into the channel, so it is a secret: set it in Heroku yourself, never paste it into chat
- **Support messages to the helpdesk:** messages players send from the app's Help screen are always in the console (**Support**). To have them emailed to your helpdesk too, set `SUPPORT_INBOX` on the game app to its inbox, e.g. `heroku config:set SUPPORT_INBOX=help@sheyyousabi.app --app sheyyousabi-staging` (Freshdesk, Zendesk and Crisp all turn emails into tickets). It uses the same Resend key as email sign-in codes. `ADMIN_WEB_URL` (default `https://admin.sheyyousabi.app`) is the console's address for the link in each email. Neither is a secret
- **Crash and error reports (Sentry):** make a free account at sentry.io and two projects: **Node.js** (for the game app's API and worker) and **React Native** (for the Android app). Each project's **Settings → Client Keys (DSN)** shows its DSN, an address like `https://…@o….ingest.sentry.io/…`. Set the Node one as `SENTRY_DSN` on the game app (`heroku config:set SENTRY_DSN=… --app sheyyousabi-staging`), and `heroku labs:enable runtime-dyno-metadata --app sheyyousabi-staging` so each report says which build it came from. The Android build needs the React Native one as `EXPO_PUBLIC_SENTRY_DSN`. For readable stack traces from the app, also give the build `SENTRY_ORG` and `SENTRY_PROJECT` (your organisation and project slugs) and, as an EAS secret only, `SENTRY_AUTH_TOKEN` (Sentry **Settings → Auth Tokens**; it is a secret, never paste it into chat). Reports carry no names, numbers, addresses or IP addresses; players appear only as the same pseudonymous id the analytics use. Sentry is in the US, so it goes in the cross-border transfer register (doc 10 §3.2)
- **Phone sign-in:** set the Termii or Africa's Talking keys plus `OTP_SECRET` and `TURNSTILE_SECRET` (build plan §6).
- **Bigger:** raise the cost guard's `HEROKU_MONTHLY_BUDGET` first, then more `web` dynos (`heroku ps:scale web=2`), a bigger Postgres plan, and the separate ingest service when events grow (set `EVENTS_IN_API=false` and point the app's `EXPO_PUBLIC_EVENTS_URL` at it).
