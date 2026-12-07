-- The changes made on the old website on Dec 1–2 2026 (docs/live-site/CLASS-CHANGES-2026-12-01.md), copied here so
-- both sites offer the same classes on launch day. Safe to run once on any copy of the database (looks things up by slug).

-- 1. Open Studio: the Saturday 12:00–2:00 pm slot is gone (10:00–12:00 stays).
DELETE FROM availability
 WHERE service_id = (SELECT id FROM services WHERE slug = 'open-studio-morning') AND weekday = 6 AND start_time = '12:00';

-- 2. New 6-week class: Wheel Throwing – Saturday (a copy of Friday: $350, 2½ h, 7 places), first class Sat Jan 16 2027, 11:00 am.
INSERT INTO services (slug, name, kind, category, level, price_cents, deposit_percent, duration_minutes, capacity, description, page_slug, image_id, live, sort, legacy_amelia_id)
SELECT 'wheel-throwing-saturday', 'Wheel Throwing – Saturday', kind, category, level, 35000, deposit_percent, duration_minutes, 7, description, page_slug, image_id, 1, sort + 1, 31
  FROM services WHERE slug = 'wheel-throwing-friday-beginner'
   AND NOT EXISTS (SELECT 1 FROM services WHERE slug = 'wheel-throwing-saturday');
INSERT OR IGNORE INTO service_staff (service_id, staff_id)
SELECT s.id, ss.staff_id FROM services s, service_staff ss
 WHERE s.slug = 'wheel-throwing-saturday' AND ss.service_id = (SELECT id FROM services WHERE slug = 'wheel-throwing-friday-beginner');
INSERT OR IGNORE INTO cohorts (service_id, start_date, start_time, weeks, capacity, staff_id, status)
SELECT id, '2027-01-16', '11:00', 6, 7, (SELECT id FROM staff WHERE name LIKE 'Tolu%' ORDER BY id LIMIT 1), 'open' FROM services WHERE slug = 'wheel-throwing-saturday';
-- free open studio codes, like the other 6-week wheel classes
UPDATE settings SET value = json_set(value, '$.six_week_service_ids[#]', (SELECT id FROM services WHERE slug = 'wheel-throwing-saturday'))
 WHERE key = 'reward_codes'
   AND NOT EXISTS (SELECT 1 FROM json_each(json_extract(value, '$.six_week_service_ids')) WHERE value = (SELECT id FROM services WHERE slug = 'wheel-throwing-saturday'));
-- the Wheel Throwing page lists its classes by name (so the kids class, now also 6 weeks, doesn't appear there)
UPDATE page_sections SET data = json_set(data, '$.book', json('{"type":"cohorts","serviceSlugs":["wheel-throwing-monday","wheel-throwing-tuesday-beginner","wheel-throwing-wednesday","wheel-throwing-thursday-intermediate-2","wheel-throwing-friday-beginner","wheel-throwing-saturday"]}'))
 WHERE page_slug = 'classes/wheel-throwing' AND key = 'content' AND json_extract(data, '$.book.type') = 'cohorts' AND json_extract(data, '$.book.serviceSlugs') IS NULL;

-- 3. Hand Building Class: next start Wed Jan 20 2027, 6:00 pm, with Sonia (same 4-week weekly format).
INSERT OR IGNORE INTO cohorts (service_id, start_date, start_time, weeks, capacity, staff_id, status)
SELECT s.id, '2027-01-20', '18:00', COALESCE((SELECT weeks FROM cohorts WHERE service_id = s.id ORDER BY start_date DESC LIMIT 1), 4), s.capacity,
       (SELECT id FROM staff WHERE name LIKE 'Sonia%' ORDER BY id LIMIT 1), 'open'
  FROM services s WHERE s.slug = 'hand-building-class';

-- 4. Kids: now the 6-week "Kids Pottery Class" ($330, up to 10 kids, hand building), Saturdays 12–2 pm from Jan 23 2027, taught by Solange Roy.
INSERT INTO staff (name, email, bio, active, legacy_amelia_ids)
SELECT 'Solange Roy', 'potterybytolu+solange@gmail.com', '', 1, '[282]' WHERE NOT EXISTS (SELECT 1 FROM staff WHERE name = 'Solange Roy');
UPDATE services SET name = 'Kids Pottery Class', kind = 'six_week', price_cents = 33000, capacity = 10, duration_minutes = 120
 WHERE slug = 'kids-drop-in';
DELETE FROM availability WHERE service_id = (SELECT id FROM services WHERE slug = 'kids-drop-in'); -- no more weekly drop-in times
INSERT OR IGNORE INTO service_staff (service_id, staff_id)
SELECT (SELECT id FROM services WHERE slug = 'kids-drop-in'), id FROM staff WHERE name = 'Solange Roy';
-- Solange teaches it now (Tolu's old kids bookings keep their own instructor)
DELETE FROM service_staff WHERE service_id = (SELECT id FROM services WHERE slug = 'kids-drop-in') AND staff_id <> (SELECT id FROM staff WHERE name = 'Solange Roy');
INSERT OR IGNORE INTO cohorts (service_id, start_date, start_time, weeks, capacity, staff_id, short_info, status)
SELECT id, '2027-01-23', '12:00', 6, 10, (SELECT id FROM staff WHERE name = 'Solange Roy'), 'Focus is on hand building.', 'open' FROM services WHERE slug = 'kids-drop-in';
UPDATE pages SET title = 'Kids Pottery Class', updated_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE slug = 'classes/kids-pottery';
UPDATE page_sections SET data = json_set(data,
    '$.heading', 'Kids Pottery *Class*',
    '$.overview', json('["Perfect for children ages 7–14, this 6-week pottery class gives young makers time to explore the art of clay week by week, with a focus on hand building. Kids will learn basic pottery techniques, create their own pieces from start to finish, and enjoy a creative experience they can be proud of. No prior experience is needed, just bring your imagination!"]'),
    '$.facts', json('[["Duration","6 weeks"],["Group size","Up to 10 kids"],["Format","Hand Building Focus"]]'),
    '$.book', json('{"type":"cohorts","serviceSlugs":["kids-drop-in"]}'),
    '$.details.summary', '6 Weeks · 2 Hours',
    '$.details.paragraphs[0]', 'Let your child explore their creativity with our fun, hands-on pottery class designed for children ages 7–14. Over six weekly sessions, kids create their own unique pottery pieces using hand-building techniques, making it a fun and engaging way to learn, imagine, and express their creativity through clay.',
    '$.details.paragraphs[1]', 'Classes are on Saturdays from 12:00 to 2:00 pm for six weeks in a row.')
 WHERE page_slug = 'classes/kids-pottery' AND key = 'content';
UPDATE page_sections SET data = (
  SELECT json_set(data, '$.cards', json_group_array(json(CASE WHEN json_extract(c.value, '$.href') = '/classes/kids-pottery'
      THEN json_set(c.value, '$.label', '6 Weeks · Kids', '$.title', 'Kids Pottery Class', '$.chips', json('["Hand building focus","Ages 7–14"]')) ELSE c.value END)))
    FROM json_each(json_extract(page_sections.data, '$.cards')) c)
 WHERE page_slug = 'classes' AND key = 'cards';

-- 5. Christmas Pottery Workshop: Sat Dec 12 2026, 1:00–4:00 pm, $90, 10 places — on the Hand Building Workshop page (same address).
INSERT INTO events (slug, name, family, price_cents, price_unit, deposit_percent, capacity, duration_minutes, recurrence, waitlist, staff_id, description, page_slug, image_id, live, legacy_amelia_id)
SELECT 'christmas-pottery-workshop', 'Christmas Pottery Workshop', family, 9000, price_unit, deposit_percent, 10, 180, NULL, waitlist, staff_id, description, page_slug, image_id, 1, 305
  FROM events WHERE slug = 'hand-building-workshop'
   AND NOT EXISTS (SELECT 1 FROM events WHERE slug = 'christmas-pottery-workshop');
INSERT OR IGNORE INTO event_occurrences (event_id, date, start_time, capacity, status)
SELECT id, '2026-12-12', '13:00', 10, 'open' FROM events WHERE slug = 'christmas-pottery-workshop';
UPDATE pages SET title = 'Christmas Pottery Workshop', updated_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE slug = 'events/hand-building-workshop';
UPDATE page_sections SET data = json_set(data, '$.heading', 'Christmas Pottery *Workshop*', '$.book', json('{"type":"events","slugs":["christmas-pottery-workshop"]}'))
 WHERE page_slug = 'events/hand-building-workshop' AND key = 'content';
UPDATE page_sections SET data = (
  SELECT json_set(data, '$.cards', json_group_array(json(CASE WHEN json_extract(c.value, '$.href') = '/events/hand-building-workshop'
      THEN json_set(c.value, '$.title', 'Christmas Pottery Workshop') ELSE c.value END)))
    FROM json_each(json_extract(page_sections.data, '$.cards')) c)
 WHERE page_slug IN ('events', 'events/workshops') AND key = 'cards';

-- 6. Homepage booking shortcuts: four, two per row (one per row on phones). The Christmas one hides itself after Dec 12.
INSERT INTO shortcuts (slug, heading, detail, button_label, target_url, sort, visible)
SELECT 'kids-pottery', 'Book the kids pottery class', '6 weeks · ages 7–14 · hand building', 'Book now', '/classes/kids-pottery', 2, 1
 WHERE NOT EXISTS (SELECT 1 FROM shortcuts WHERE slug = 'kids-pottery');
INSERT INTO shortcuts (slug, heading, detail, button_label, target_url, ends_on, sort, visible)
SELECT 'christmas-workshop', 'Book the Christmas Pottery Workshop', 'Sat Dec 12 · 1–4 pm · $90', 'Book now', '/events/hand-building-workshop', '2026-12-12', 3, 1
 WHERE NOT EXISTS (SELECT 1 FROM shortcuts WHERE slug = 'christmas-workshop');
