-- Manual symbol assignment + cash classification for holding securities.
-- symbol_manual: the symbol was set by the user — Plaid sync must not overwrite.
-- is_cash: manual "this position is cash" override (name-based detection of
-- Plaid cash sweeps like "U S Dollar" is automatic and needs no column).
alter table security add column symbol_manual boolean not null default false;
alter table security add column is_cash boolean not null default false;