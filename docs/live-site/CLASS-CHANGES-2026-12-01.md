# Live site changes — Dec 1 2026 (classes, workshop, kids, waiting list)

Done on potterybytolu.com at the owner's request. A database backup was taken first
(UpdraftPlus, Dec 1 13:36), on top of the nightly full backup.

| # | Change | Where | How to undo |
|---|--------|-------|-------------|
| 1 | Saturday Open Studio 12:00–2:00 pm slot removed (10:00–12:00 kept). No one was booked in it. | Amelia → Employees → *Toluwalope Toludare (Open Studio)* → Work hours → Saturday | Add the 12:00–2:00 pm row back (service: Open Studio Morning) |
| 2 | New 6-week class **Wheel Throwing – Saturday** (service 31, copy of Friday: CA$350, 2h30, 7 spots), Sat Jan 16 2027 11:00 am–1:30 pm | Amelia → Catalog (service 31); Employees → *Toluwalope Toludare* (+classa) → Special days; Classes → Wheel Throwing → row 6 (service 31, 16/01/2027, 11:00 am, 6 weeks ticked) | Delete row 6, the special day and the service |
| 3 | Hand Building Class start date 18/11/2026 → **20/01/2027**, 6:00 pm (format unchanged: weekly, not 6-week) | Classes → Hand Building Class (row 1 date); Employees → Sonia Rothenmund → Special day 2027-01-20 18:00–20:30 | Put the old date back / remove the special day |
| 4 | Kids class moved to new employee **Solange Roy** (`potterybytolu+solange@gmail.com`, id 282). Only **Sat Jan 23 2027, 12:00–2:00 pm** is bookable (special day); the every-Saturday hours were removed from *Toluwalope Toludare (Kids class)* (id 63, kept for its past bookings). Solange has no weekly hours. | Amelia → Employees | — |
| 5 | **Christmas Ornament Workshop** (Amelia event 305, a copy of the Aug 1 *Hand Building Workshop* event 4): Sat Dec 12 2026, 1:00–4:00 pm, CA$85, 10 spots, one date only. The Hand Building Workshop page's Book Now now opens it. Event 4 (2 past bookings) untouched. | Amelia → Events; Events & workshop → Hand Building Workshop → Event sessions row 1 = 305 (was 4) | Set the session back to 4 |
| 6 | **Waiting list** for full classes | see below | see below |

## Waiting list (no limit) — how it works

* Full 6-week wheel throwing classes (and Hand Building, when full) show **SLOT FULL** with a
  **JOIN WAITING LIST** button instead of the greyed-out button. It opens a popup with the WPForms form
  **Class waiting list** (form 4852: first/last name, email, phone optional, hidden "Class" filled with
  the class name and start date). Phone defaults to Canada.
* Each entry: WPForms → Entries → *Class waiting list*, and an email to potterybytolu@gmail.com
  (subject "Class waiting list: <class>", Reply-To = the person). The person sees
  "Thank you! You are on the waiting list. We will email you if a spot opens."
* **On/off switch per class:** Amelia → Catalog → the service → Pricing & duration →
  *Show waiting list after booking is full*. It is on for services 1, 17, 22, 25, 18, 31 (wheel throwing
  Mon–Sat) and 6 (Hand Building), capacity 999 (= no limit). Off → the card goes back to the plain SLOT FULL button.
* Code: Snippets → *Services cards for class* (snippet 41). Before/after copies are in this folder
  (`snippet-41-cohort-cards-before-2026-12-01.php`, `…-after-…`). To switch the waiting list off for
  everyone at once, change `PBT_WAITLIST_TEST_ONLY` to `true` (then only an admin with `?wl_test=1` sees it).
* Why not Amelia's own appointment waiting list: switched on (feature, global flag
  `appointments.waitingListAppointments.enabled` and per service), Amelia 9.6.3 still does not return the
  full January dates to its booking form, so the form had nothing to show. The settings are left on; they do no harm.
* Tested: required-field check, a real submission (entry and email arrived, then the test entry was trashed —
  one test email "Website Test (please ignore)" is in the studio inbox), phone and desktop, Esc/× close.

## Still to do by the studio
* Solange: connect her Google Calendar in Amelia (Employees → Solange Roy → Integrations) so kids bookings show in a calendar.
* Change the `reals` admin password (it was shared in chat).

## Later the same day — pages (Elementor)

| Change | Where | Backup / undo |
|---|---|---|
| Classes page: the existing hidden **Kids Pottery** card (container 389f9bc1, "Kids Drop-In Class") switched on; its link fixed from the old `/classes/family-pottery/` to `/classes/kids-pottery/` | Pages → Classes (93), Elementor | `classes-elementor-before-2026-12-01.json`; hide the card again |
| Hand Building Workshop page renamed on the front end: heading (ACF "title") → "Christmas Ornament *Workshop*", post title → "Christmas Ornament Workshop". Address unchanged (`/event-workshop/hand-building-workshop/`) | Events & workshop → post 2998 | Put the old words back |
| Events & Workshops page card "Hand Building Workshop" → "Christmas Ornament Workshop" | Pages → Events & Workshops (811), Elementor (infobox 2512e891) | `events-elementor-before-2026-12-01.json` |
| Home page booking shortcuts: now 4 in a grid (2 per row on desktop/tablet, 1 per row on phones): 6 Weeks, Hand Building, **Kids** (the old hidden "Kids Drop-in" block, switched on, renamed, link fixed) and **Christmas Ornament Workshop** (new copy of the Hand Building block) | Pages → Home (14), Elementor, container "Booking shortcuts (2x2)" | `home-elementor-before-2026-12-01.json` |

### Home page could not be saved by anyone (found and worked around)
Saving the home page in Elementor crashed the server ("critical error"), even with no changes:
PHP ran out of memory (512 MB) in `wp-includes/class-wpdb.php`. The home page has **742 revisions**
(Classes 328, Events 129); WordPress loads all of them on every save. A temporary snippet that skipped
revisions for page 14 was used for this one save, then deleted. **The problem is still there for the next
edit of the home page.** Fix (needs the owner's OK): delete old revisions (keep the last ~10) and limit
revisions site-wide (e.g. `define('WP_POST_REVISIONS', 10);` in wp-config.php, or a snippet filter).

## Dec 2 2026 — Kids class is now a 6-week class

| Change | Where |
|---|---|
| Amelia service 23 renamed "Kids drop-in class" → **Kids Pottery Class**; price $55 → **$330** (also on Solange's own copy, "Update for all"); category Default → Pottery Class (the card shows the category); waiting list on (999) | Amelia → Catalog |
| Kids page (post 3003, address unchanged `/classes/kids-pottery/`): title "Kids Pottery *Class*", price 330, 6 Weeks / 2 Hours, facts "6 weeks · Up to 10 kids · Hand Building Focus", overview "this 6-week pottery class … with a focus on hand building", and a 6-week card row (service 23, 23/01/2027, 12:00 pm, 6 weeks ticked, "Focus is on hand building.") | Classes → Kids Pottery Class |
| The kids page now uses the same Elementor template as the 6-week classes: template 4605 "6 Weeks single class" display conditions = classes 3009, 3016 **and 3003** (it used template 1285 "Experience" before) | Templates → Theme Builder → 6 Weeks single class → Conditions |
| Classes page kids card: "6 Weeks · Kids", "Kids Pottery Class", "Hand building focus · Ages 7–14" | Pages → Classes, Elementor (backup `classes-elementor-before-kids-rename-2026-12-02.json`) |

Result: Jan 23 → Feb 27 (Saturdays 12–2 pm), taught by Solange Roy; 1 of 10 places was already booked.

## Dec 2 2026 — Christmas workshop renamed and repriced
"Christmas Ornament Workshop" → **Christmas Pottery Workshop**, CA$85 → **CA$90** (Sat Dec 12, 1–4 pm, 10 spots, unchanged):
Amelia event 305 (name + price); workshop page post 2998 (heading, post title, ACF price "From $90"; address unchanged);
Events & Workshops card; home page button "Book Christmas Pottery Workshop below". The home page save again used a
temporary "skip revisions for page 14" snippet (id 44), deleted straight after — the 742-revision problem is still open.

## Dec 2 2026 — revision cleanup (owner approved)
* Database backup first (UpdraftPlus, Dec 2 10:14; plus the nightly full backup at 0:04).
* Deleted **2,313** old revisions with a temporary admin-only tool (snippet 45, deleted afterwards), keeping the
  newest 10 per page/post. 2,682 → 369 revisions. Biggest before: home 742, Classes 331, page 813 327, page 99 136,
  Events 132, page 2861 121, page 101 115, template 1285 102.
* New permanent snippet 46 **"Keep at most 10 revisions per page"** (`wp_revisions_to_keep` = 10) — copy in
  `snippet-46-keep-10-revisions.php`. Switching it off only stops the limit.
* Tested: the home page and the Classes page now save normally in Elementor (no workaround); all main pages load.
* The home page save problem from Dec 1 is fixed.
