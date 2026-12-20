-- V33: Multi-tenancy foundation.
-- Adds user ownership to the per-user tables. Every existing row is
-- attributed to the founding (first) user. Columns are NULLABLE in this
-- migration so the running app is unaffected; V34 tightens them to NOT
-- NULL once every code path sets them.
--
-- Global by design (NOT touched here): security metadata,
-- holding_price_history, security_dividend, security_split,
-- sync_payload_log — public market data shared by all users.
-- Scoped via parent (no column needed): holding_lot -> holding -> account,
-- ledger_entry -> ledger_book, real_estate_expense -> real_estate_property.

ALTER TABLE account             ADD COLUMN user_id BIGINT REFERENCES app_user(id);
ALTER TABLE account_transaction ADD COLUMN user_id BIGINT REFERENCES app_user(id);
ALTER TABLE metal_holding       ADD COLUMN user_id BIGINT REFERENCES app_user(id);
ALTER TABLE metal_purchase      ADD COLUMN user_id BIGINT REFERENCES app_user(id);
ALTER TABLE metal_sale          ADD COLUMN user_id BIGINT REFERENCES app_user(id);
ALTER TABLE option_transaction  ADD COLUMN user_id BIGINT REFERENCES app_user(id);
ALTER TABLE crypto_watch        ADD COLUMN user_id BIGINT REFERENCES app_user(id);
ALTER TABLE ledger_book         ADD COLUMN user_id BIGINT REFERENCES app_user(id);
ALTER TABLE real_estate_property ADD COLUMN user_id BIGINT REFERENCES app_user(id);
ALTER TABLE other_asset         ADD COLUMN user_id BIGINT REFERENCES app_user(id);
ALTER TABLE app_setting         ADD COLUMN user_id BIGINT REFERENCES app_user(id);

-- Per-user symbol tracking (replaces the global security.is_tracked flag).
-- A missing row means "tracked" (default true), so users only get rows
-- when they explicitly exclude something.
CREATE TABLE user_security_tracking (
    user_id     BIGINT  NOT NULL REFERENCES app_user(id),
    security_id BIGINT  NOT NULL REFERENCES security(id),
    tracked     BOOLEAN NOT NULL DEFAULT TRUE,
    PRIMARY KEY (user_id, security_id)
);

-- ---- Backfill: everything that exists belongs to the first user ----
-- Guarded: on a FRESH database app_user is empty (users are created at
-- runtime), so there is nothing to attribute — skip instead of failing.
DO $$
DECLARE
    founding BIGINT;
BEGIN
    SELECT MIN(id) INTO founding FROM app_user;
    IF founding IS NULL THEN
        RETURN;
    END IF;

    UPDATE account              SET user_id = founding WHERE user_id IS NULL;
    UPDATE account_transaction  SET user_id = founding WHERE user_id IS NULL;
    UPDATE metal_holding        SET user_id = founding WHERE user_id IS NULL;
    UPDATE metal_purchase       SET user_id = founding WHERE user_id IS NULL;
    UPDATE metal_sale           SET user_id = founding WHERE user_id IS NULL;
    UPDATE option_transaction   SET user_id = founding WHERE user_id IS NULL;
    UPDATE crypto_watch         SET user_id = founding WHERE user_id IS NULL;
    UPDATE ledger_book          SET user_id = founding WHERE user_id IS NULL;
    UPDATE real_estate_property SET user_id = founding WHERE user_id IS NULL;
    UPDATE other_asset          SET user_id = founding WHERE user_id IS NULL;
    UPDATE app_setting          SET user_id = founding WHERE user_id IS NULL;

    -- Carry the founding user's existing tracking flags into the new table
    INSERT INTO user_security_tracking (user_id, security_id, tracked)
    SELECT founding, id, is_tracked FROM security;
END $$;

-- ---- Indexes for the scoped queries every service will run ----
CREATE INDEX idx_account_user             ON account(user_id);
CREATE INDEX idx_account_txn_user         ON account_transaction(user_id);
CREATE INDEX idx_metal_holding_user       ON metal_holding(user_id);
CREATE INDEX idx_metal_purchase_user      ON metal_purchase(user_id);
CREATE INDEX idx_metal_sale_user          ON metal_sale(user_id);
CREATE INDEX idx_option_txn_user          ON option_transaction(user_id);
CREATE INDEX idx_crypto_watch_user        ON crypto_watch(user_id);
CREATE INDEX idx_ledger_book_user         ON ledger_book(user_id);
CREATE INDEX idx_real_estate_user         ON real_estate_property(user_id);
CREATE INDEX idx_other_asset_user         ON other_asset(user_id);
CREATE INDEX idx_app_setting_user         ON app_setting(user_id);