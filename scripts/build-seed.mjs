// Builds seed/seed.sql from the cleaned WordPress/Amelia export in content/export
// and the media in content/media. Run: node scripts/build-seed.mjs
// Only live services/packages/events are imported (decision: drop what isn't live).
import fs from 'node:fs';
import path from 'node:path';
import { DETAIL_PAGES, LIST_PAGES, SIMPLE_PAGES } from './page-content.mjs';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const read = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));

const services = read('content/export/services.json');
const packages = read('content/export/packages.json');
const events = read('content/export/events.json');
const staffExport = read('content/export/staff_and_hours.json');
const templates = read('content/export/email_templates.json');
const rules = read('content/export/rules.json');

const out = [];
const q = (v) => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const j = (v) => q(JSON.stringify(v));
const insert = (table, row) => {
  const cols = Object.keys(row);
  out.push(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map((c) => row[c]).join(', ')});`);
};
const cents = (dollars) => Math.round(dollars * 100);

// ------------------------------------------------------------------ media
function webpSize(file) {
  const d = fs.readFileSync(file).subarray(0, 40);
  const tag = d.subarray(12, 16).toString('latin1');
  if (tag === 'VP8X') return [1 + d.readUIntLE(24, 3), 1 + d.readUIntLE(27, 3)];
  if (tag === 'VP8 ') return [d.readUInt16LE(26) & 0x3fff, d.readUInt16LE(28) & 0x3fff];
  if (tag === 'VP8L') { const b = d.readUInt32LE(21); return [(b & 0x3fff) + 1, ((b >> 14) & 0x3fff) + 1]; }
  return [null, null];
}

// Alt text for images used on the homepage; everything else gets alt text in the admin Media screen.
const ALT = {
  '2026/04/Photoroom-20260415_190703756.webp': 'Tall brown wheel-thrown vase with carved rings and a hand-painted band of colourful leaf shapes',
  '2025/09/20240506_224838.webp': 'An instructor’s hands guiding a student’s hands as they shape a cylinder on the pottery wheel',
  '2026/04/20240609_202438_0000.webp': 'Tolu finishing the neck of a tall terracotta vase in the studio',
  '2026/04/wheel-throwing.webp': 'Students throwing pots on the wheel during a class',
  '2026/04/birthday-pottery.webp': 'Friends hand-building clay pieces together at a pottery party',
  '2026/04/self-guided.webp': 'A potter working independently at the wheel during open studio',
  '2025/08/glaze-research-1-1.webp': 'Tolu weighing glaze materials at the studio bench',
  '2024/11/Potterybytolu_20251120_002127_0000.webp': 'Deep green crystalline-glazed vase with pale crystal blooms',
  '2024/11/Potterybytolu_20251120_001932_0000.webp': 'Round vase in a copper and violet crystalline glaze',
  '2024/11/Potterybytolu_20241016_102043_0000.webp': 'Small teal vase with a speckled crystalline glaze',
  '2024/11/20240605_224600.webp': 'Pair of brown banded pots with painted geometric bands',
  '2024/11/Photoroom-20260423_204948031.webp': 'Set of blue cups with layered, dripping glaze',
  '2024/11/Untitled-design_20240608_085019_0000.webp': 'Two lidded jars, one sky blue and one plum',
  '2025/12/Logo-no-bg.webp': 'Pottery by Tolu logo',
};

const mediaDir = path.join(root, 'content/media');
const mediaFiles = [];
(function walk(d) {
  for (const f of fs.readdirSync(d).sort()) {
    const p = path.join(d, f);
    if (fs.statSync(p).isDirectory()) walk(p);
    else if (/\.(webp|mp4)$/.test(f) && !f.includes('placeholder')) mediaFiles.push(path.relative(mediaDir, p));
  }
})(mediaDir);

const mediaId = new Map();
mediaFiles.forEach((key, i) => {
  const id = i + 1;
  mediaId.set(key, id);
  const file = path.join(mediaDir, key);
  const [w, h] = key.endsWith('.webp') ? webpSize(file) : [null, null];
  insert('media', {
    id, r2_key: q(key), alt: q(ALT[key] ?? ''), width: q(w), height: q(h),
    bytes: q(fs.statSync(file).size), content_type: q(key.endsWith('.mp4') ? 'video/mp4' : 'image/webp'),
    thumb_key: q(fs.existsSync(path.join(root, 'content/media-800', key)) ? `w800/${key}` : null),
  });
});
const m = (key) => {
  if (!mediaId.has(key)) throw new Error(`media not found: ${key}`);
  return mediaId.get(key);
};

// ------------------------------------------------------------------ staff (Amelia had one "employee" per role; merged)
const STAFF = [
  { id: 1, name: 'Tolu', email: 'tolu@potterybytolu.com', amelia: [1, 5, 6, 29, 47, 63, 74] },
  { id: 2, name: 'Eric Au', amelia: [98] },
  { id: 3, name: 'Heidi Marx-Wolf', amelia: [43], photo: '2026/06/heidi.webp' },
  { id: 4, name: 'Sonia Rothenmund', amelia: [234] },
];
const staffByAmelia = new Map();
for (const s of STAFF) {
  const src = staffExport.find((x) => x.id === s.amelia[0]);
  for (const a of s.amelia) staffByAmelia.set(a, s.id);
  insert('staff', {
    id: s.id, name: q(s.name), email: q(s.email ?? null), bio: q(src?.bio ?? ''),
    photo_id: s.photo ? m(s.photo) : 'NULL', legacy_amelia_ids: j(s.amelia),
  });
}

// ------------------------------------------------------------------ services
const SERVICE_META = {
  1: { slug: 'wheel-throwing-monday', kind: 'six_week', level: 'Beginner / Intermediate', page: 'classes/wheel-throwing' },
  17: { slug: 'wheel-throwing-tuesday-beginner', kind: 'six_week', level: 'Beginner', page: 'classes/wheel-throwing' },
  2: { slug: 'wheel-throwing-tuesday-intermediate', kind: 'six_week', level: 'Intermediate', page: 'classes/wheel-throwing-intermediate' },
  22: { slug: 'wheel-throwing-wednesday', kind: 'six_week', level: 'Beginner / Intermediate', page: 'classes/wheel-throwing' },
  19: { slug: 'wheel-throwing-thursday-intermediate', kind: 'six_week', level: 'Intermediate', page: 'classes/wheel-throwing-intermediate' },
  25: { slug: 'wheel-throwing-thursday-intermediate-2', kind: 'six_week', level: 'Intermediate', page: 'classes/wheel-throwing-intermediate' },
  18: { slug: 'wheel-throwing-friday-beginner', kind: 'six_week', level: 'Beginner', page: 'classes/wheel-throwing' },
  6: { slug: 'hand-building-class', kind: 'class', level: 'All levels', page: 'classes/hand-building' },
  5: { slug: 'drop-in-class', kind: 'drop_in', level: 'All levels', page: 'classes/drop-in' },
  23: { slug: 'kids-drop-in', kind: 'drop_in', level: 'Ages 7–14', page: 'classes/kids-pottery' },
  24: { slug: 'paint-your-own-pottery', kind: 'drop_in', level: 'All levels', page: 'classes/paint' },
  20: { slug: 'couples-date-night', kind: 'private', level: 'All levels', page: 'classes/private-class' },
  21: { slug: 'private-class-for-two', kind: 'private', level: 'All levels', page: 'classes/private-class' },
  27: { slug: 'private-class-for-one', kind: 'private', level: 'All levels', page: 'classes/private-class' },
  7: { slug: 'open-studio-pass', kind: 'pass', level: 'Independent', page: 'classes/open-studio-pass' },
  11: { slug: 'open-studio-evening', kind: 'open_studio_session', level: '', page: null },
  26: { slug: 'open-studio-morning', kind: 'open_studio_session', level: '', page: null },
  28: { slug: 'open-studio-access-morning', kind: 'open_studio_session', level: '', page: null },
};
const NAME_FIX = { 21: 'Private Class for Two', 27: 'Private Class for One', 23: 'Kids Drop-In Class', 24: 'Paint Your Own Pottery' };
const liveServiceIds = new Set();
let sort = 0;
for (const s of services) {
  if (!s.live) continue;
  const meta = SERVICE_META[s.id];
  if (!meta) throw new Error(`no metadata for live service ${s.id} ${s.name}`);
  liveServiceIds.add(s.id);
  insert('services', {
    id: s.id, slug: q(meta.slug), name: q(NAME_FIX[s.id] ?? s.name), kind: q(meta.kind), category: q(s.category === 'Default' ? '' : s.category),
    level: q(meta.level), price_cents: cents(s.price), deposit_percent: s.deposit?.type === 'percentage' ? s.deposit.amount : 0,
    duration_minutes: s.durationMinutes, capacity: s.maxCapacity,
    // Amelia descriptions were mostly placeholders ("Ideal for couples" on group classes); kids class is real copy.
    description: q(s.id === 23 ? s.description : ''), page_slug: q(meta.page), live: 1, sort: sort++, legacy_amelia_id: s.id,
  });
}

// staff ↔ services and weekly availability (Amelia day 1=Mon..7=Sun → 0=Sun..6=Sat)
const pairs = new Set();
for (const st of staffExport) {
  const staffId = staffByAmelia.get(st.id);
  for (const sid of st.serviceIds) if (liveServiceIds.has(sid)) pairs.add(`${sid}:${staffId}`);
  for (const day of st.weeklyHours) {
    for (const p of day.periods) {
      for (const sid of p.serviceIds) {
        if (!liveServiceIds.has(sid)) continue;
        insert('availability', {
          service_id: sid, staff_id: staffId, weekday: day.day % 7,
          start_time: q(p.start.slice(0, 5)), end_time: q(p.end.slice(0, 5)),
        });
      }
    }
  }
  for (const sd of st.specialDays) {
    for (const p of sd.periods) for (const sid of p.serviceIds) {
      if (!liveServiceIds.has(sid)) continue;
      insert('availability_exceptions', {
        date: q(sd.start), service_id: sid, staff_id: staffId, closed: 0,
        start_time: q(p.start.slice(0, 5)), end_time: q(p.end.slice(0, 5)), note: q('Imported from Amelia special day'),
      });
    }
  }
}
for (const p of pairs) { const [s, t] = p.split(':'); insert('service_staff', { service_id: s, staff_id: t }); }

// ------------------------------------------------------------------ open studio packages
const os = rules.openStudio;
const PKG = {
  1: ['practice', 'evening', 2], 2: ['practice', 'evening', 4], 4: ['create', 'evening', 2], 5: ['create', 'evening', 4],
  7: ['practice', 'morning', 2], 8: ['practice', 'morning', 4], 9: ['create', 'morning', 2], 10: ['create', 'morning', 4],
  11: ['access', 'morning', 8], 12: ['access', 'morning', 20],
};
sort = 0;
for (const p of packages) {
  if (!p.live) continue;
  const [line, tod, hours] = PKG[p.id];
  const sessions = p.sessions[0].quantity;
  let within = null, expires = null, shelf = null;
  if (line === 'practice' && hours === 4) within = os.practice4h.secondSessionWithinDays;
  if (line === 'create' && hours === 4) { within = os.create4h.secondSessionWithinDays; shelf = os.create4h.shelfDaysAfterLastSession; }
  if (line === 'create' && hours === 2) { shelf = os.create2h.shelfDaysAfterSession; expires = p.expiresAfter.count; }
  if (line === 'access') expires = 30;
  const label = { practice: 'Open Studio Practice', create: 'Open Studio Create', access: 'Open Studio Access' }[line];
  const name = line === 'access' ? `${label} — ${sessions} days` : `${label} — ${hours} hours (${tod === 'morning' ? 'Morning' : 'Evening'})`;
  insert('packages', {
    id: p.id, slug: q(`${line}-${line === 'access' ? `${sessions}-days` : `${hours}h-${tod}`}`), name: q(name), line: q(line),
    time_of_day: q(tod), hours, sessions, session_service_id: p.sessions[0].serviceId, price_cents: cents(p.price),
    sessions_within_days: q(within), expires_after_days: q(expires), shelf_days_after_last: q(shelf),
    live: 1, sort: sort++, legacy_amelia_id: p.id,
  });
}

// ------------------------------------------------------------------ events (series; dated occurrences are created in admin)
const EVENTS = [
  { amelia: 5, slug: 'birthday-party-saturday-afternoon', name: 'Birthday Party — Saturday Afternoon', family: 'birthday', wd: 6, time: '14:00', page: 'events/birthday-party' },
  { amelia: 124, slug: 'birthday-party-saturday-evening', name: 'Birthday Party — Saturday Evening', family: 'birthday', wd: 6, time: '18:00', page: 'events/birthday-party' },
  { amelia: 212, slug: 'birthday-party-sunday-afternoon', name: 'Birthday Party — Sunday Afternoon', family: 'birthday', wd: 0, time: '14:00', page: 'events/birthday-party' },
  { amelia: 160, slug: 'nerikomi-workshop', name: 'Nerikomi Workshop', family: 'workshop', recurrence: 'monthly', time: '14:00', page: 'events/nerikomi-workshop', price: rules.decisions.nerikomiPrice, deposit: rules.decisions.eventDepositPercent },
  { amelia: 7, slug: 'advanced-throwing-workshop', name: 'Advanced Throwing Workshop', family: 'workshop', time: '11:00', page: 'events/advanced-throwing', price: rules.decisions.advancedThrowingPrice, deposit: rules.decisions.eventDepositPercent },
  { amelia: 4, slug: 'hand-building-workshop', name: 'Hand Building Workshop', family: 'workshop', time: '14:00', page: 'events/hand-building-workshop' },
  { amelia: 6, slug: 'glaze-project-season-1', name: 'The 100 Glaze Project — Season 1', family: 'glaze_lab', time: '18:00', page: 'glaze-lab' },
];
EVENTS.forEach((e, i) => {
  const src = events.find((x) => x.id === e.amelia);
  insert('events', {
    id: i + 1, slug: q(e.slug), name: q(e.name), family: q(e.family), price_cents: cents(e.price ?? src.price), price_unit: q('person'),
    deposit_percent: e.deposit ?? (src.deposit.type === 'percentage' ? src.deposit.amount : 0), capacity: src.maxCapacity,
    recurrence: q(e.recurrence ?? (e.wd !== undefined ? 'weekly' : null)), recurrence_weekday: q(e.wd ?? null), recurrence_time: q(e.time),
    staff_id: 1, page_slug: q(e.page), live: 1, legacy_amelia_id: e.amelia,
  });
});

// ------------------------------------------------------------------ email templates
const TRIGGER = {
  appointment_approved: 'booking.confirmed', appointment_canceled: 'booking.cancelled', appointment_rescheduled: 'booking.rescheduled',
  appointment_updated: 'booking.updated', appointment_next_day_reminder: 'booking.reminder', appointment_follow_up: 'booking.follow_up',
  appointment_waiting: 'booking.waitlist_joined', appointment_waiting_available_spot: 'booking.waitlist_spot_open',
  event_approved: 'event.confirmed', event_canceled: 'event.cancelled', event_rescheduled: 'event.rescheduled', event_updated: 'event.updated',
  event_next_day_reminder: 'event.reminder', event_follow_up: 'event.follow_up', event_waiting: 'event.waitlist_joined',
  package_purchased: 'package.purchased', package_canceled: 'package.cancelled',
};
for (const t of templates) {
  const m2 = t.trigger.match(/^(customer|provider)_(.+)$/);
  const trig = m2 && TRIGGER[m2[2]];
  if (!trig) continue; // pending/rejected (no manual approval), cart, invoice, panel/account emails, birthday greeting
  insert('email_templates', {
    trigger: q(trig), audience: q(m2[1] === 'provider' ? 'staff' : 'customer'),
    name: q(t.customName ? `${trig} — 6-week classes` : trig), subject: q(t.subject), html: q(t.html.replace('valid for <strong>five weeks from %appointment_date%</strong>', 'valid until <strong>%giftcodes_expiry%</strong> (16 days after your first class)')),
    service_ids: j(t.onlyForServiceIds.filter((x) => liveServiceIds.has(x))), send_time: q(t.sendAt ? t.sendAt.slice(0, 5) : null),
    send_after_minutes: q(t.afterSeconds ? Math.round(t.afterSeconds / 60) : null), enabled: 1, legacy_amelia_id: t.id,
  });
}

// ------------------------------------------------------------------ settings
const settings = {
  studio: {
    name: 'Pottery by Tolu Studio', short_name: 'Pottery by Tolu', established: 2021,
    email: 'tolu@potterybytolu.com', phone: '+1 (204) 506 0437',
    address: { line1: '1325 Markham Road, Unit 14', city: 'Winnipeg', region: 'MB', country: 'CA' },
    maps_url: 'https://www.google.com/maps/search/?api=1&query=1325+Markham+Road+Unit+14+Winnipeg+MB',
    tagline: 'A ceramic arts studio in Winnipeg offering wheel and hand-building classes, workshops, parties and open studio time.',
    logo_media_id: m('2025/12/Logo-no-bg.webp'),
  },
  social: { instagram: '', facebook: '', x: '', youtube: '' },
  locale: { timezone: 'America/Winnipeg', currency: 'CAD' },
  tax: { name: rules.tax.name, percent: rules.tax.percent, gift_cards_taxed: rules.tax.giftCardsTaxed },
  hours: [
    { label: 'Monday – Friday', value: '6:00 pm – 9:00 pm' },
    { label: 'Saturday', value: '10:00 am – 7:00 pm' },
    { label: 'Sunday', value: 'Closed' },
  ],
  booking_rules: {
    open_studio_min_hours_ahead: os.bookingAtLeastHoursAhead,
    full_refund_days_before: 21,
    customer_can_reschedule: false,
  },
  reward_codes: {
    six_week_service_ids: rules.sixWeekClasses.serviceIds.filter((x) => liveServiceIds.has(x)),
    morning_codes: rules.sixWeekClasses.rewardCodes.morningCodes,
    evening_codes: rules.sixWeekClasses.rewardCodes.eveningCodes,
    expires_days_after_first_class: rules.decisions.rewardCodeExpiryDays,
    note: rules.sixWeekClasses.rewardCodes.note,
  },
  gift_cards: { amounts: rules.giftCards.amounts, custom_min: 25, custom_max: 1000, purchased_expire: rules.giftCards.purchasedCardsExpire, code_prefix: 'PBT-GIFT-' },
  banner: { enabled: true, text: 'New 6-week wheel classes are open for booking', link_label: 'See start dates', href: '/#upcoming' },
  email: { from_name: 'Pottery by Tolu', from_address: 'tolu@potterybytolu.com', smtp_host: 'smtp.hostinger.com', smtp_port: 587 },
};
for (const [k, v] of Object.entries(settings)) insert('settings', { key: q(k), value: j(v) });

// ------------------------------------------------------------------ pages + homepage sections
// Every public page gets a row (title + meta description) and one or more editable sections.
const pageRow = (slug, title, meta) => insert('pages', { slug: q(slug), title: q(title), meta_description: q(meta), published: 1 });
const section = (slug, key, kind, data, sort = 0) => insert('page_sections', { page_slug: q(slug), key: q(key), kind: q(kind), sort, visible: 1, data: j(data) });
const withImages = (o) => {
  const out = { ...o };
  if (out.image) { out.image_id = m(out.image); delete out.image; }
  if (out.images) { out.image_ids = out.images.map(m); delete out.images; }
  return out;
};
pageRow('home', 'Pottery by Tolu — Pottery classes and open studio in Winnipeg', 'Wheel throwing and hand-building classes, pottery parties, workshops and open studio time at a ceramic arts studio in Winnipeg, MB.');
const LIST_IMAGES = {
  'classes/wheel-throwing': '2026/04/wheel-throwing.webp', 'classes/hand-building': '2026/03/exp-hand-building.webp',
  'classes/drop-in': '2026/04/drop-in.webp', 'classes/kids-pottery': '2026/03/exp-family-class.webp', 'classes/paint': '2026/03/exp-paint-throwing.webp',
  'classes/private-class': '2026/03/exp-private-class.webp', 'classes/open-studio-pass': '2026/04/self-guided.webp',
  'classes/wheel-throwing-intermediate': '2025/09/20231119_204059-scaled-1.webp', 'events/birthday-party': '2026/04/birthday-pottery.webp',
  'events/private-group-events': '2026/03/exp-group-events.webp', 'events/hand-building-workshop': '2026/04/hand-building-workshop.webp',
  'events/nerikomi-workshop': '2026/03/exp-nerikomi.webp', 'events/advanced-throwing': '2026/04/Advanced-throwing.webp',
};
for (const [slug, p] of Object.entries(LIST_PAGES)) {
  pageRow(slug, p.title, p.meta);
  section(slug, 'header', 'band', { eyebrow: p.eyebrow, heading: p.heading, intro: p.intro });
  section(slug, 'cards', 'list', { cards: p.cards.map(([label, title, chips, href]) => ({ label, title, chips, href: '/' + href, image_id: m(LIST_IMAGES[href]) })) }, 1);
}
for (const p of DETAIL_PAGES) {
  const { slug, title, meta, parent, ...data } = p;
  pageRow(slug, title, meta);
  section(slug, 'content', 'detail', withImages({ ...data, parent }));
}
// the privacy page is also created by migration 0007 (for databases that already exist)
out.push("DELETE FROM page_sections WHERE page_slug = 'privacy';", "DELETE FROM pages WHERE slug = 'privacy';");
for (const [slug, p] of Object.entries(SIMPLE_PAGES)) {
  const { title, meta, ...data } = p;
  pageRow(slug, title, meta);
  section(slug, 'content', slug, withImages(data));
}

const HOME = [
  ['hero', 'hero', {
    eyebrow: 'Ceramic arts studio · Winnipeg · Est. 2021',
    title: 'Where creativity meets *skilled guidance*',
    lead: 'Hands-on wheel and hand-building classes, workshops, parties and open studio time — a welcoming place to grow from your first pot to your best work.',
    primary: { label: 'Explore classes', href: '/classes' },
    secondary: { label: 'Book open studio', href: '/open-studio' },
    image_id: m('2026/04/Photoroom-20260415_190703756.webp'),
    inset_image_id: m('2025/09/20240506_224838.webp'),
    facts: ['Classes of up to 7', 'Beginner to advanced', 'Morning & evening open studio'],
  }],
  ['marquee', 'marquee', {}],
  ['upcoming', 'cohorts', {
    eyebrow: 'Next start dates',
    title: '6-week *wheel throwing*',
    intro: 'One session a week for six weeks. Learn centring, opening, pulling and shaping with structured weekly progress — plus 6 hours of open studio time for practice and trimming.',
    limit: 6,
  }],
  ['ways', 'cards', {
    eyebrow: 'Four ways to make',
    title: 'Four ways to *engage, learn and create*',
    intro: 'Learn through classes, celebrate with friends, practise in open studio and explore glaze development — all in one studio.',
    cards: [
      { label: 'Weekly learning', title: 'Classes', text: 'Six-week wheel courses, hand building, drop-in and private lessons.', chips: ['Wheel', 'Hand building', 'Kids'], href: '/classes', image_id: m('2026/04/wheel-throwing.webp'), price_from: 'classes', accent: 'clay' },
      { label: 'Group gatherings', title: 'Events & workshops', text: 'Birthday parties, private groups and specialist workshops.', chips: ['Birthdays', 'Groups', 'Nerikomi'], href: '/events', image_id: m('2026/04/birthday-pottery.webp'), price_from: 'events', accent: 'sage' },
      { label: 'Studio access', title: 'Open studio', text: 'Wheel time on your own schedule — practise, or make and keep.', chips: ['2 or 4 hours', 'Morning / evening'], href: '/open-studio', image_id: m('2026/04/self-guided.webp'), price_from: 'packages', accent: 'gold' },
      { label: 'Surface design', title: 'Glaze Research Lab', text: 'A collaborative cohort building a library of tested glaze recipes.', chips: ['Twice monthly', 'Sunday evenings'], href: '/glaze-lab', image_id: m('2025/08/glaze-research-1-1.webp'), price_from: null, accent: 'blue' },
    ],
  }],
  ['about', 'about', {
    eyebrow: 'Meet your teacher',
    quote: 'I don’t just teach pottery — I teach students how to communicate with clay.',
    body: 'Tolu is a ceramic artist, teacher and researcher, formally trained in ceramic arts, who has worked in studios in Canada, the UK and West Africa. He opened the studio to make pottery feel welcoming, not intimidating — somewhere beginners feel safe and experienced makers feel challenged.',
    cta: { label: 'Read Tolu’s story', href: '/about' },
    image_id: m('2026/04/20240609_202438_0000.webp'),
  }],
  ['gallery', 'gallery', {
    eyebrow: 'From the kiln',
    title: 'Recent *work*',
    cta: { label: 'View the portfolio', href: '/portfolio' },
    media_ids: [
      '2024/11/Potterybytolu_20251120_002127_0000.webp', '2024/11/20240605_224600.webp', '2024/11/Potterybytolu_20251120_001932_0000.webp',
      '2024/11/Photoroom-20260423_204948031.webp', '2024/11/Potterybytolu_20241016_102043_0000.webp', '2024/11/Untitled-design_20240608_085019_0000.webp',
    ].map(m),
  }],
  ['gift', 'giftcard', {
    eyebrow: 'Gift cards',
    title: 'Give the gift of *creativity*',
    body: 'Experience gift cards for any class, workshop or open studio session — delivered by email, instantly or on the date you choose.',
    points: ['Never expires', 'Use across several bookings', 'Delivered by email'],
    cta: { label: 'Choose a gift card', href: '/gift-cards' },
  }],
  ['visit', 'visit', { eyebrow: 'Visit the studio', title: 'Come and *make something*', body: 'Questions about a class, a private booking or a group event? Send us a message — we reply within one business day.', cta: { label: 'Contact us', href: '/contact' } }],
];
HOME.forEach(([key, kind, data], i) => insert('page_sections', { page_slug: q('home'), key: q(key), kind: q(kind), sort: i, visible: 1, data: j(data) }));

// Marquee (dropped: Family Pottery Class; drop-in times come from availability, not hard-coded)
['Wheel throwing', 'Hand building', '6-week pottery classes', 'Drop-in classes', 'Kids pottery', 'Paint your own pottery', 'Birthday parties', 'Nerikomi workshop', 'Open studio', 'Glaze Research Lab']
  .forEach((t, i) => insert('marquee_items', { text: q(t), sort: i }));

// Portfolio (current /portfolio/ order; titles to be completed in admin)
[
  '2024/11/1000309203-scaled-1.webp', '2024/11/1000309159.webp', '2024/11/1000435617.webp', '2024/11/1000450726.webp',
  '2024/11/1000309191-scaled-1.webp', '2024/11/1000309342-scaled-1.webp', '2024/11/Potterybytolu_20251120_002127_0000.webp',
  '2024/11/1000455377.webp', '2024/11/1000309341-scaled-1.webp', '2024/11/1000309165.webp', '2024/11/1000427413.webp',
  '2024/11/1000309193-scaled-1.webp', '2024/11/Potterybytolu_20251120_001932_0000.webp', '2024/11/1000310426-scaled-1.webp',
].forEach((k, i) => insert('portfolio_items', { media_id: m(k), title: q(''), sort: i, featured: 0, visible: 1 }));

fs.mkdirSync(path.join(root, 'seed'), { recursive: true });
fs.writeFileSync(path.join(root, 'seed/seed.sql'), out.join('\n') + '\n');
console.log(`seed/seed.sql: ${out.length} statements, ${mediaFiles.length} media`);
