-- Owner's decisions (Nov 30 2026) and catching up with changes made on the old site since the first copy.

-- Class names as they are on the old site now.
UPDATE services SET name = 'Wheel Throwing – Monday (Beginner)', level = 'Beginner' WHERE slug = 'wheel-throwing-monday';
UPDATE services SET name = 'Wheel Throwing – Tuesday (Beginner/Intermediate)', level = 'Beginner / Intermediate' WHERE slug = 'wheel-throwing-tuesday-beginner';

-- Two services were duplicates made by mistake on the old site and never had a start date or a booking.
-- They are switched off (not deleted), and only if they really are unused in this database.
UPDATE services SET live = 0, page_slug = NULL
 WHERE slug IN ('wheel-throwing-tuesday-intermediate', 'wheel-throwing-thursday-intermediate')
   AND NOT EXISTS (SELECT 1 FROM cohorts c WHERE c.service_id = services.id)
   AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.service_id = services.id);

-- New instructor on the old site: Meriel Bond teaches the Monday class.
INSERT INTO staff (name, legacy_amelia_ids) SELECT 'Meriel Bond', '[256]' WHERE NOT EXISTS (SELECT 1 FROM staff WHERE name = 'Meriel Bond');
INSERT OR IGNORE INTO service_staff (service_id, staff_id)
  SELECT s.id, st.id FROM services s, staff st WHERE s.slug = 'wheel-throwing-monday' AND st.name = 'Meriel Bond';
DELETE FROM service_staff
 WHERE service_id IN (SELECT id FROM services WHERE slug = 'wheel-throwing-monday')
   AND staff_id IN (SELECT id FROM staff WHERE name = 'Tolu')
   AND EXISTS (SELECT 1 FROM staff WHERE name = 'Meriel Bond');
UPDATE cohorts SET staff_id = (SELECT id FROM staff WHERE name = 'Meriel Bond')
 WHERE service_id IN (SELECT id FROM services WHERE slug = 'wheel-throwing-monday') AND start_date >= '2027-01-01';

-- Paint Your Own Pottery: the booking system takes 5 people per session, so the page says the same.
UPDATE page_sections SET data = replace(replace(replace(replace(data,
    'works best for groups of 2–12 people', 'takes up to 5 people per session'),
    '"2–12 people"', '"Up to 5 people"'),
    'For group bookings of more than 10 people, please CONTACT US directly', 'For groups of more than 5 people, please CONTACT US directly'),
    'For group bookings of more than 10 people, please contact us at', 'For groups of more than 5 people, please contact us at')
 WHERE page_slug = 'classes/paint';

-- Studio hours follow the times that can actually be booked (editable under Settings → Studio hours).
UPDATE settings SET value = '[{"label":"Monday – Saturday","value":"10:00 am – 8:30 pm"},{"label":"Sunday","value":"Parties and workshops, by booking"}]'
 WHERE key = 'hours' AND value LIKE '%6:00 pm – 9:00 pm%';
