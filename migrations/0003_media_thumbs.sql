-- 800px-wide copy of large images (stored in R2 under "w800/<original key>"); NULL when the original is already small.
ALTER TABLE media ADD COLUMN thumb_key TEXT;
