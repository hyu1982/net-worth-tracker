-- Plaid consent expiration for a connection (null = Plaid reports no expiry).
-- Captured from the consent_expiration_time field present in sync responses
-- (/investments/holdings/get, /accounts/balance/get, /transactions/get) and
-- backfilled offline from existing payload-log bodies at startup.
ALTER TABLE plaid_item ADD COLUMN consent_expiration TIMESTAMPTZ;