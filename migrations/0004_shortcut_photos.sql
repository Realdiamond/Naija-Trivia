-- Give the two original booking shortcuts a photo (owner can change it in the admin).
UPDATE shortcuts SET image_id = (SELECT id FROM media WHERE r2_key = '2026/04/wheel-throwing.webp'), detail = 'Beginner & intermediate · one evening a week'
 WHERE slug = '6-week-class' AND image_id IS NULL;
UPDATE shortcuts SET image_id = (SELECT id FROM media WHERE r2_key = '2026/03/exp-hand-building.webp'), detail = 'No wheel needed · all levels'
 WHERE slug = 'hand-building' AND image_id IS NULL;
UPDATE shortcuts SET heading = 'Book a 6-week wheel class' WHERE slug = '6-week-class' AND heading = 'Book a 6-week wheel throwing class';
