-- Visual editor extras.
-- 1. Class and event pages get a list of hidden boxes (empty = everything shows), so boxes such as
--    "What's included" or the note can be switched off without deleting their words.
UPDATE page_sections SET data = json_set(data, '$.hide', json('[]'))
 WHERE kind = 'detail' AND json_type(data, '$.hide') IS NULL;
-- 2. Menu names, the header button and the homepage badge (defaults live in the code; this row holds changes).
INSERT INTO settings (key, value) VALUES ('labels', '{}') ON CONFLICT(key) DO NOTHING;
INSERT INTO settings (key, value) VALUES ('google', '{"analytics_id":"","site_verification":""}') ON CONFLICT(key) DO NOTHING;
