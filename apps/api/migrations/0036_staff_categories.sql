-- Staff who work on some question categories only (the owner's ask of 6 Nov 2026): a fact-checker
-- for Sport, or Sport, Music and Food. NULL is every category, as before. It limits the Questions
-- page, the Question bank page, the import and the reports queue; other permissions don't change.
ALTER TABLE admin_users
  ADD COLUMN content_categories text[]
    CHECK (content_categories IS NULL OR cardinality(content_categories) > 0);
