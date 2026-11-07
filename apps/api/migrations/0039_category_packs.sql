-- Every category has its free practice pack (the owner's ask of 7 Nov 2026: a new category in
-- every list the game shows). 0032 made one for each category there was; from now on the
-- console's Categories page makes one when a category is added (admin/categories.ts), and this
-- fills any gap. A pack lists once its category is switched on and has questions.
INSERT INTO packs (id, slug, title, access, category_id)
SELECT 'pk_core_' || c.id, c.id, c.name_en, 'free', c.id
  FROM categories c
 WHERE NOT EXISTS (SELECT 1 FROM packs p WHERE p.id = 'pk_core_' || c.id)
ON CONFLICT DO NOTHING;
