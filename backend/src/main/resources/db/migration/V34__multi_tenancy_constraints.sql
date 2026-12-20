-- V34: Per-user uniqueness + per-user settings.
-- Required by the multi-tenancy service layer: two users must be able to
-- link the same bank, track the same symbol, and keep separate settings.

-- ---- per-user uniqueness (drop global uniques, add per-user ones) ----
ALTER TABLE account DROP CONSTRAINT account_plaid_account_id_key;
ALTER TABLE account ADD CONSTRAINT uq_account_user_plaid UNIQUE (user_id, plaid_account_id);

ALTER TABLE account_transaction DROP CONSTRAINT account_transaction_plaid_transaction_id_key;
ALTER TABLE account_transaction ADD CONSTRAINT uq_txn_user_plaid UNIQUE (user_id, plaid_transaction_id);

ALTER TABLE metal_holding DROP CONSTRAINT metal_holding_security_id_key;
ALTER TABLE metal_holding ADD CONSTRAINT uq_metal_user_security UNIQUE (user_id, security_id);

ALTER TABLE crypto_watch DROP CONSTRAINT crypto_watch_symbol_key;
ALTER TABLE crypto_watch ADD CONSTRAINT uq_crypto_user_symbol UNIQUE (user_id, symbol);

-- ---- per-user settings ----
-- app_setting stays GLOBAL (instance policies like daily.market-data, which
-- steers the server-wide refresh job). Personal preferences (retention.days,
-- net-worth.real-estate) move to a dedicated per-user table.
CREATE TABLE user_setting (
    user_id       BIGINT       NOT NULL REFERENCES app_user(id),
    setting_key   VARCHAR(64)  NOT NULL,
    setting_value VARCHAR(255) NOT NULL,
    updated_at    TIMESTAMPTZ  NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, setting_key)
);

-- Carry the founding user's personal preferences over (V33 backfilled
-- app_setting.user_id to the first user).
INSERT INTO user_setting (user_id, setting_key, setting_value, updated_at)
SELECT user_id, setting_key, setting_value, updated_at
FROM app_setting
WHERE setting_key IN ('retention.days', 'net-worth.real-estate')
  AND user_id IS NOT NULL
ON CONFLICT DO NOTHING;

-- app_setting is global again — the V33 column is no longer needed.
ALTER TABLE app_setting DROP COLUMN user_id;