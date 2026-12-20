-- V35: Multi-tenancy hardening — the finish line.
-- Every code path now stamps user_id (slices B–C) and every read is scoped,
-- so the ownership columns can be tightened to NOT NULL. The legacy global
-- tracking flag is replaced by per-user rows in user_security_tracking
-- (V33 backfilled the founding user's preferences into it).

-- Ownerless rows can only exist on a FRESH database: V33's guarded backfill
-- attributes everything when users exist, but seed/demo rows (metals, crypto
-- watchlist, demo accounts) land with NULL owner when app_user is still
-- empty. A fresh install should start clean anyway — the owner re-adds what
-- they track. On an established database every DELETE below is a no-op.
-- Children first so foreign keys are satisfied.
DELETE FROM holding_lot         WHERE account_id IN (SELECT id FROM account WHERE user_id IS NULL);
DELETE FROM holding             WHERE account_id IN (SELECT id FROM account WHERE user_id IS NULL);
DELETE FROM ledger_entry        WHERE book_id    IN (SELECT id FROM ledger_book WHERE user_id IS NULL);
DELETE FROM real_estate_expense WHERE property_id IN (SELECT id FROM real_estate_property WHERE user_id IS NULL);
DELETE FROM account_transaction WHERE user_id IS NULL;
DELETE FROM metal_purchase      WHERE user_id IS NULL;
DELETE FROM metal_sale          WHERE user_id IS NULL;
DELETE FROM account             WHERE user_id IS NULL;
DELETE FROM metal_holding       WHERE user_id IS NULL;
DELETE FROM crypto_watch        WHERE user_id IS NULL;
DELETE FROM ledger_book         WHERE user_id IS NULL;
DELETE FROM real_estate_property WHERE user_id IS NULL;
DELETE FROM other_asset         WHERE user_id IS NULL;
DELETE FROM option_transaction  WHERE user_id IS NULL;

ALTER TABLE account              ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE account_transaction  ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE metal_holding        ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE metal_purchase       ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE metal_sale           ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE option_transaction   ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE crypto_watch         ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE ledger_book          ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE real_estate_property ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE other_asset          ALTER COLUMN user_id SET NOT NULL;

-- Global tracking flag -> per-user preferences (user_security_tracking).
ALTER TABLE security DROP COLUMN is_tracked;