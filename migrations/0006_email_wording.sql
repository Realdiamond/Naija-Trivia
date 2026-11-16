-- 6-week confirmation email: free codes expire 16 days after the first class (was "five weeks").
UPDATE email_templates
   SET html = replace(html, 'valid for <strong>five weeks from %appointment_date%</strong>', 'valid until <strong>%giftcodes_expiry%</strong> (16 days after your first class)')
 WHERE html LIKE '%five weeks from %appointment_date%%';
