-- User-defined nickname for a Plaid connection (plaid_item).
-- When set, it wins over the institution/account-name-derived label
-- everywhere connections are shown (Plaid page, Tracking page).
ALTER TABLE plaid_item ADD COLUMN nickname VARCHAR(255);