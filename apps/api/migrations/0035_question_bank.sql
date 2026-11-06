-- The Question bank page (admin console): the researched drafts waiting on the `question-bank`
-- branch, copied in by the "Sync question bank" workflow, and the team's decisions on them. The
-- game never plays from these tables; a question reaches `questions` only when someone approved
-- it and an editor adds it to the game from the page.

-- One row per question in the bank's CSV files (and the starter questions' file), as it is on the
-- branch. A row that leaves the branch is kept and marked removed, so a decision on it is not lost.
CREATE TABLE bank_questions (
  ref             text PRIMARY KEY CHECK (ref ~ '^[A-Za-z0-9-]{3,40}$'),   -- e.g. SLG-0001, SEED-0001
  category_id     text NOT NULL REFERENCES categories(id),
  source_file     text NOT NULL,                       -- 'slang.csv', 'seed-questions.csv'
  row             jsonb NOT NULL CHECK (jsonb_typeof(row) = 'object'),   -- the CSV row, column → text
  row_hash        text NOT NULL,
  first_seen_at   timestamptz NOT NULL,
  changed_at      timestamptz NOT NULL,                -- when the row last changed on the branch
  seen_at         timestamptz NOT NULL,                -- the last sync that found it
  removed_at      timestamptz
);
CREATE INDEX bank_questions_category_idx ON bank_questions (category_id, ref) WHERE removed_at IS NULL;

-- One decision per question, shared by the whole team. Clearing a decision empties the row rather
-- than deleting it, so the one-off copy of the old review page's decisions never brings it back.
CREATE TABLE bank_reviews (
  ref             text PRIMARY KEY REFERENCES bank_questions(ref),
  decision        text CHECK (decision IN ('approved', 'fix', 'rejected')),
  edits           jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(edits) = 'object'),  -- {q, right, wrong[], fact}
  note            text CHECK (char_length(note) <= 1000),
  decided_by      text REFERENCES admin_users(id),     -- null: brought over from the old review page
  decided_by_name text,                                -- who, as the page shows it
  updated_at      timestamptz NOT NULL,
  sent_at         timestamptz,                         -- the last "Add to the game" that took it
  send_error      text                                 -- why that left it out, if it did
);
CREATE INDEX bank_reviews_decision_idx ON bank_reviews (decision) WHERE decision IS NOT NULL;
