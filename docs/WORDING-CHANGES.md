# Wording taken from potterybytolu.com (Nov 24 2026)

All page text on the new site now uses the client's exact wording from the live site — class and event descriptions,
"Course Info", included lists, notes, policies, open studio, Glaze Research Lab, gift cards, About, Contact, Feedback,
Refund Policy and the homepage hero and gift card text. Only the slips below were changed; the client's decisions (Nov 24 2026) are in bold and were applied by migrations/0012_client_decisions.sql.
Everything is editable later in the admin (Website → Pages & text).

- classes/wheel-throwing-intermediate: fact box Group size: “” → Group size: “7” (empty on the live site; same as the beginner class)
- classes/hand-building: live says “4-Week Handbuilding Class” and then “Over six weeks” → **client decided: 4 weeks** (“Over four weeks”, “4 Weeks · 2½ Hours”), matching the 4-week course in the booking system
- classes/drop-in: live says “1 hrs 10 mins” per class → **client decided: the booking system is the truth** — “1½ hours” (Mon & Fri, 4:30–6 pm); fact boxes Duration “1½ hours”, When “Weekday afternoons”
- classes/kids-pottery: fact box Group size: “7-14” → Ages: “7-14” (live box label says “Group size”)
- classes/kids-pottery: live said “4 weeks · 2½ Hours” for a one-time session → **client decided:** “One-time session · 2 Hours”, Duration “2 hours” (the booking system's Saturday 12–2 pm session); “Fun weekly pottery projects” → “A fun pottery project”
- classes/paint: fact box Group size: “Paint your OWN” → Group size: “2–12 people” (live says “Paint your OWN”; 2–12 is from the page’s own overview)
- classes/paint: the live “Course Info” text was about birthdays → **client decided: Paint has its own Course Info** (new text about the 1½-hour session, choosing a piece, glazing and firing); “This 2-hour session” → “This 1½-hour session” to match the booking system
- classes/private-class: first sentence is missing its start on the live site (“couple or two individuals, you’ll be guided…”) → “Whether you come as a couple or two individuals, …”
- classes/private-class: fact boxes were swapped/empty on the live site (Duration “Wheel Throwing / Hand-Building”, Format “2½ Hours”, Group size empty) → Duration 2½ Hours, Group size 1–2 guests, Format Wheel Throwing / Hand-Building
- classes/open-studio-pass: fact box Group size: “Your Work” → Focus: “Your Work” (live box label says “Group size”)
- events/birthday-party: fact box Group size: “Group Size” → Group size: “Up to 12” (live box just says “Group Size”; “up to 12” is from the page’s Course Info)
- events/nerikomi-workshop: fact box Group size: “Beginner” → Level: “Beginner” (live box label says “Group size”)
- events/advanced-throwing: fact box Group size: “Advanced techniques” → Level: “Advanced techniques” (live box label says “Group size”)
- classes list: NOT copied: the live Paint card says “Wheel experience Required · Advanced techniques” (copied from Advanced Throwing) — kept “All ages · We glaze & fire”
- classes list: live Drop-In card said “Weekday evenings · An hour period” → **client decided:** “Weekday afternoons · 1½ hours”
- events list: live Nerikomi card said “Intermediate+” → **client decided: “Beginner friendly”**
- open-studio: live says the 2nd Practice session is “within 7 days” and the Create trim session “within 4 days”; the booking rules you decided (and the booking system) use 9 days and 7 days — the text says 9 and 7 so it matches what customers can book. **Client confirmed 9 and 7**
- open-studio: live repeats the Practice and Create descriptions twice in a row — shown once
- gift-cards: live FAQ and card say gift cards “expire after one year”, but the live Refund Policy (and the rule you decided) says they do not expire — kept “do not expire”. **Client confirmed: gift cards never expire**
- about: small slips fixed: “i teach” → “I teach”; stray word in “Ready to Get Your Hands Dirty? time”; a portfolio sentence glued onto the end of the intro removed
- about: the About page says “since 2011” and “opened in 2019”, but the instructor bio said “since 2005” and the site “Est. 2021” → **client decided: follow the About page** — bio “since 2011”, “Est. 2019”, homepage stamp “Since 2019”, studio founding year 2019
- privacy: the live site has no privacy policy page — the new site keeps the plain-language draft for the client to approve
