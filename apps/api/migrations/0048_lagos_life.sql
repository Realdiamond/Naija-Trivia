-- Shey You Sabi? inside Lagos Life (the owner's ask of 8 Nov 2026, through the Vatar Games SDK):
-- a Lagos Life player signs in with the per-game id Vatar gives them ("test:t_…" or "live:p_…"),
-- and a coin pack paid through Lagos Life's pay sheet is a purchase like any other.
ALTER TABLE auth_identities DROP CONSTRAINT auth_identities_provider_check;
ALTER TABLE auth_identities ADD CONSTRAINT auth_identities_provider_check
  CHECK (provider IN ('phone','google','apple','guest_device','email','vatar'));

ALTER TABLE purchases DROP CONSTRAINT purchases_store_check;
ALTER TABLE purchases ADD CONSTRAINT purchases_store_check
  CHECK (store IN ('play','app_store','paystack','vatar'));
