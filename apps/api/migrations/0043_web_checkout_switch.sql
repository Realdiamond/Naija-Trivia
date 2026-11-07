-- The Android app's coin packs open the website to pay with Paystack (the owner's ask of
-- 7 Nov 2026). A kill switch, so staff can turn it off at once from LiveOps.
INSERT INTO feature_flags (key, description, enabled) VALUES
  ('shop.web_checkout', 'Android app: coin packs open the website to pay (Paystack)', true)
ON CONFLICT (key) DO NOTHING;
