-- Unpublished changes from the visual page editor. One row per page ('__site' holds the site-wide words:
-- announcement bar, line under the logo, footer). Publishing copies a draft into pages / page_sections / settings
-- and deletes it. Visitors never see drafts; only signed-in admins previewing a page do.
CREATE TABLE IF NOT EXISTS page_drafts (
  page_slug  TEXT PRIMARY KEY,
  data       TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  updated_by TEXT
);
