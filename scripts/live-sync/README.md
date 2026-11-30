# Copy bookings from the old site (WordPress + Amelia) to the new one

**Read-only on the old site.** The only form ever submitted is the login form. Everything else is a plain
"view" (GET) request to list screens and the booking plugin's data endpoints. Nothing is saved, changed, trashed
or exported there, and the scripts refuse any address that contains an action.

What is copied: customers; class start dates that are running or upcoming; scheduled workshop dates (e.g. Nerikomi); every upcoming booking (classes,
open studio sessions, private classes, drop-ins, events); gift cards that still have money on them; unused free
open-studio codes. Not copied: finished bookings, used/expired codes, payment records (each booking's note says
what was paid on the old site), open-studio packages with sessions not yet booked (add those by hand).

It is safe to run again: rows already copied are left alone, new ones are added, and bookings that have been
cancelled on the old site since the last run are cancelled on the new site too.

## Steps (from this folder)

1. Put the old site's admin login in a file called `.cred` here — user name on line 1, password on line 2.
   The file is git-ignored. Delete it when you are done.
2. `node 1-login.cjs` — signs in and saves the session (`state.json`).
3. Open one booking screen to get the read token: run
   `node -e "require('playwright').request.newContext({storageState:'state.json'}).then(async c=>{const h=await (await c.get('https://potterybytolu.com/wp-admin/admin.php?page=wpamelia-bookings')).text();require('fs').writeFileSync('nonce.json',JSON.stringify({nonce:(h.match(/wpAmeliaNonce\\W+([a-f0-9]{10})/)||[])[1]}));await c.dispose()})"`
4. `node 2-pull-bookings.cjs` → `amelia.json`; `node 3-pull-details.cjs` → `amelia_full.json`;
   `node 4-pull-gift-cards.cjs` → `giftcards.json`.
5. Save the new site's catalogue next to them (replace `production` with `preview` to rehearse):
   ```
   q(){ npx wrangler d1 execute DB --remote --env production --json --command "$1" | node -e "process.stdin.on('data',d=>console.log(JSON.stringify(JSON.parse(d)[0].results)))"; }
   q "SELECT id, slug, name, kind, duration_minutes d, capacity c, legacy_amelia_id l FROM services" > new_services.json
   q "SELECT id, slug, name, legacy_amelia_id l, duration_minutes d, capacity c, recurrence r, recurrence_weekday w, recurrence_time t FROM events" > new_events.json
   q "SELECT service_id, weekday, start_time, end_time FROM availability" > new_avail.json
   ```
6. `extra_cohorts.json`: start dates shown on the old site's class pages that nobody has booked yet, e.g.
   `[{"slug":"wheel-throwing-wednesday","date":"2027-01-13","time":"10:00","weeks":6}]` (or `[]`).
7. `node build-sql.mjs . $(date +%F)` — prints a summary (no names) and writes `import.sql`.
8. `npx wrangler d1 execute DB --remote --env production --file import.sql`
   If the upload is refused (it is in some cloud environments), run `node apply-sql.cjs production` instead — it sends
   the same statements in small batches, in order, and stops at the first failure. **Do not delete the files until
   the import has been checked.**
9. Delete `.cred`, `state.json`, `nonce.json`, the `*.json` data files and `import.sql`.

## Things the first copy (Nov 19 2026) found

- The old system shows some times one hour late — bookings made before the clocks changed on Nov 1 for dates after
  it (e.g. 6 pm classes listed as 7 pm). Classes are imported at the time printed on the website's class card;
  other services snap to the service's real weekly time. The summary lists every time that was adjusted.
- Afternoon birthday parties show as 3 pm in the old system but 2 pm on the website; they are imported as 2 pm.
