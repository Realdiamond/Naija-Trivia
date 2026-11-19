-- Launch pieces: waiting-list notifications, imported bookings, admin roles on invite links, privacy policy page.
ALTER TABLE bookings ADD COLUMN waitlist_notified_at TEXT;
ALTER TABLE bookings ADD COLUMN imported INTEGER NOT NULL DEFAULT 0 CHECK (imported IN (0,1));
ALTER TABLE admin_setup_tokens ADD COLUMN role TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner','staff'));
CREATE INDEX IF NOT EXISTS bookings_waitlist ON bookings(cohort_id) WHERE status = 'waitlist';

INSERT OR IGNORE INTO pages (slug, title, meta_description) VALUES
  ('privacy', 'Privacy Policy', 'How Pottery by Tolu Studio collects, uses and protects your personal information.');
INSERT OR IGNORE INTO page_sections (page_slug, key, kind, sort, visible, data) VALUES ('privacy', 'content', 'privacy', 0, 1, json('{
  "eyebrow": "Pottery by Tolu studio",
  "heading": "Privacy *policy*",
  "intro": "",
  "sections": [
    ["What we collect", [
      "When you book a class, workshop, open studio session or gift card, we collect your name, email address, phone number and the details of your booking. If you send us a message through the contact or Glaze Research Lab forms, we keep what you write so we can reply. The feedback form is anonymous.",
      "We do not see or store your card number. Card payments are handled by Square, our payment provider; we only receive confirmation that the payment went through and the last details Square shares with merchants."
    ]],
    ["How we use it", [
      "We use your information to manage your booking, take payment, send you confirmations, reminders and other messages about your booking, and answer your questions.",
      "We do not sell your information, and we do not use it for advertising. We only email you about news or offers if you have asked us to."
    ]],
    ["Who we share it with", [
      "We share only what is needed with the services that help us run the studio: Square (payments), Cloudflare (website hosting and database), our email provider, and Google Calendar (our studio schedule). Some of these services store data outside Canada, where it is subject to the laws of that country."
    ]],
    ["Cookies", [
      "This website does not use advertising or tracking cookies. A cookie is only set when studio staff sign in to manage the website."
    ]],
    ["How long we keep it", [
      "We keep booking and payment records for as long as we need them to run the studio and to meet tax and accounting rules. Messages sent through our forms are deleted when they are no longer needed."
    ]],
    ["Your choices", [
      "You can ask to see the information we hold about you, ask us to correct it, or ask us to delete it. Email tolu@potterybytolu.com and we will reply within 30 days. Some records must be kept by law, such as payment records.",
      "If you have a concern about how we handle your information, please contact us first. You may also contact the Office of the Privacy Commissioner of Canada."
    ]],
    ["Changes to this policy", [
      "If we change this policy we will post the new version on this page with the date it was last updated."
    ]]
  ]
}'));

-- A code (coupon use, gift balance, free studio code) is taken at most once per order, and given back at most once.
ALTER TABLE orders ADD COLUMN code_redeemed INTEGER NOT NULL DEFAULT 0 CHECK (code_redeemed IN (0,1));
-- Sign-in attempts are also limited per address.
ALTER TABLE login_attempts ADD COLUMN ip TEXT;
