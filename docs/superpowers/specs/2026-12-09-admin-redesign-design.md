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
