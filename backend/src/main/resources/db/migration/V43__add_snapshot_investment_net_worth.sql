-- Investment net worth per daily snapshot: net worth EXCLUDING precious
-- metals and crypto-exchange accounts (the dashboard's headline investments
-- figure). Old rows stay NULL — per the accurate-only history policy there
-- is no way to reconstruct what metals/crypto were worth on past days, so
-- values simply begin being recorded from the next dashboard visit onward.
-- (2026-12-22 update: the 12/09-12/22 window was reconstructed from Plaid
-- closes + Yahoo history at the user's explicit request, so the column is
-- added ahead of this migration and IF NOT EXISTS keeps boot clean.)
alter table net_worth_snapshot add column if not exists investment_net_worth numeric(14, 2);