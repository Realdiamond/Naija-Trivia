# Admin redesign ("Kiln") — design

**Ask (owner's developer, 9 Dec 2026):** rebuild the admin's look and feel: "very clean, very energetic", built from
current dashboard references, great on phone and PC. The developer can't review designs, so: build it, test it,
and offer an alternative where it helps (→ a dark theme the owner can switch to).

## References used
Vagaro Home, Mindbody's new navigation, Stripe Dashboard, Cal.com bookings, Fresha, Linear's redesign, 2026 SaaS
dashboard round-ups (925 Studios, SaaSUI, Muzli), Toptal mobile dashboards, NN/g mobile tables, Vercel interface
guidelines, WCAG 2.2. Shared lessons: schedule first, "needs attention" next, 3–5 KPIs with one hero, one vivid
accent on warm neutrals, sidebar on desktop / bottom tabs on phone, status = icon + words (never colour alone).

## Approaches considered
1. **Re-skin + new shell + new home (chosen).** New stylesheet and layout, keeping every existing class name, so
   all 40+ admin screens, their forms and the e2e tests keep working; the dashboard home is rebuilt.
2. Rewrite every admin screen in new markup: more freedom, weeks of work and risk to tested flows.
3. A component library / SPA: new tech for no gain on a server-rendered admin.

## Design
- **Colour:** canvas #FAF6F1, cards white, hairlines #E8DFD5, text #2A211C, muted #6E625A; one accent "kiln
  orange" (#D4441A fill, #B8380F text) with tint #FDE8DF; status colours distinct from the accent (sage, ochre,
  berry, celadon). Sidebar espresso #2A211C with an orange active marker.
- **Type:** Bricolage Grotesque (headings, numbers; self-hosted) + DM Sans (the site's own UI face), tabular numbers.
- **Shape:** 12px cards, 8px controls, pill chips, one soft warm shadow, 4px spacing grid, 44px touch targets.
- **Layout:** desktop sidebar (grouped: Studio, Programs, Money, Website, Admin) + sticky top bar (search, + New,
  view site, account). Tablet: same, narrower. Phone: top bar + bottom tab bar (Home, Calendar, Bookings,
  Customers, Menu); Menu opens the full sidebar as a drawer. Tables become cards on phone (existing data-labels).
- **Home:** greeting + date + quick actions; "Needs attention" cards (only what needs action); KPI row (revenue
  this month as hero, with change vs last month; bookings next 7 days; class seats filled %; new customers this
  month); Today's schedule (timeline); next 7 days bar strip; upcoming class start dates with fill bars; latest
  messages; recent payments; booking shortcuts; website health (owner).
- **Themes:** Light (default), Dark ("Kiln at night"), Auto — switch in the account menu, remembered per browser.
- **Motion:** 150–200 ms, transform/opacity only, none with reduced motion.
- The "card payments are not switched on yet" notice shows only while Square isn't connected.

## Left to the builder
Exact spacing per screen, icon drawing, empty-state wording.

---

## Round 2 (9 Dec 2026): the home page the owner's developer picked

**Ask:** "do real research on Dribbble and every design site", show three directions, then build the chosen one.
Three directions were mocked up (A "Studio Energy", B, C "Calm Studio") and compared next to the current home
page. **Chosen:** A as the base, plus C's serif greeting, C's "Today's sessions" cards, and C's sidebar that
closes to a slim icon bar.

### References looked at (real pages, Dec 2026)
- Dribbble: [Barber & Beauty Salon Booking Dashboard](https://dribbble.com/shots/26339164-Barber-and-Beauty-Salon-Booking-Dashboard),
  [Salon Booking Management Dashboard](https://dribbble.com/shots/27656797-Salon-Booking-Management-Dashboard-SaaS-UX-UI-Design),
  [Fitness Studio Class Booking](https://dribbble.com/shots/27663339-Fitness-Studio-Class-Booking),
  [FitDesk Gym Management](https://dribbble.com/shots/27902256-FitDesk-Gym-Management-Dashboard),
  [Quixera Scheduling Dashboard](https://dribbble.com/shots/27391510-Quixera-Scheduling-Dashboard-UI-for-SaaS-Booking-Platform),
  [Schedulo](https://dribbble.com/shots/27787891-Schedulo-Business-Services-Dashboard-SaaS-Booking-Management).
- Behance: [Fitness Studio Management Dashboard](https://www.behance.net/gallery/258300459/Fitness-Studio-Management-Dashboard),
  [CHIStudio](https://www.behance.net/gallery/259060483/CHIStudio-Booking-App-for-a-Wellness-Studio),
  [BookFlow](https://www.behance.net/gallery/259638137/BookFlow-Studio-Booking-Client-Management),
  [Saluna](https://www.behance.net/gallery/259406865/Saluna-Salon-Management-Dashboard),
  [StudioSixty](https://www.behance.net/gallery/244761613/StudioSixty-Boutique-Fitness-Studio).
- Figma Community: [Stillpoint studio dashboard kit](https://www.figma.com/community/file/1705050225525531984/stillpoint-free-preview-studio-dashboard-ui-kit),
  [Booking dashboard calendar](https://www.figma.com/community/file/1456918951784541037/booking-dashboard-calendar).
- SaaSFrame home screens: [Tiun](https://www.saasframe.io/examples/tiun-home-dashboard),
  [Oyster](https://www.saasframe.io/examples/oyster-home-dashboard), [Navan event overview](https://www.saasframe.io/examples/navan-event-overview).
- Also browsed: Mobbin, Collect UI, Muzli, Land-book, SaaS Interface, Instagram design accounts.

What they share: one big "what's next" card at the top, a dark money card, small number cards with coloured icon
chips and up/down chips, today's sessions as a row of cards, and a sidebar that can shrink to icons.

### What was built
- **Greeting:** date in small capitals, "Good morning, *Tolu.*" in Fraunces (the public site's serif), one line
  with today's sessions, guests and takings, and two buttons: Copy booking link (the Classes page) and New booking.
- **Up next (orange card):** the next session today (or the next one this week): name, time, bookings and people,
  a seats bar for classes and events, the first guests' initials, and two buttons: "Check guests in" (opens the
  new guest list) and "Open class / event / booking".
- **Takings (dark card):** this month's takings. With no goal: the last 6 months as bars. With a goal (owner sets
  it in Settings → Dashboard): a ring with the percentage, what is left, days left and the amount needed per day.
- **Four number cards:** bookings next 7 days, taken today, new customers this month, class seats filled; each
  with an up/down chip against the matching earlier period.
- **Today's sessions:** one card per class, event or time slot. Single bookings at the same time for the same
  service are grouped into one card. The next one is dark; past ones fade; full ones say Full. Swipe on phones.
- **Below:** Needs your attention (as tidy rows, now also unpaid held bookings and classes under half full in the
  next 3 weeks), seats booked next 7 days, upcoming class start dates, latest payments, messages, shortcuts,
  website health (owner only).
- **Guest list** (`/admin/guests`): everyone booked for a class day, an event, or a time slot, with "Came" and
  "Didn't come" buttons (press again to undo). Multi-week classes are read-only there (attendance per week isn't
  tracked). Only bookings in that list can be changed, only between Booked / Came / Didn't come, and each change
  goes in the activity log with what it was before. Check-in opens on the day; "Didn't come" only once the
  session has started (a no-show frees the seat, so marking one early could let someone else book it). Staff can
  use it (front desk); the goal is owner-only.
- **Sidebar:** "Close menu" at the bottom shrinks it to an 80px icon bar; pointing at an icon shows its name (and
  its sub-pages). Remembered on that computer. Phones are unchanged (bottom bar + drawer).
- Light and dark versions of everything; no sideways scrolling on phones; 44px buttons.
