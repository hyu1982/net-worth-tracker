-- Manual (non-Plaid) accounts, e.g. HSBC brokerage imported from Excel
alter table account alter column item_id drop not null;
alter table account add column source varchar(16) not null default 'PLAID';  -- PLAID | MANUAL

-- Index/benchmark securities for comparison tracking
alter table security add column is_index boolean not null default false;