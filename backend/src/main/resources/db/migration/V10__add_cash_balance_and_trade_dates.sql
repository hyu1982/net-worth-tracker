-- Editable cash held in an account (mainly for manual/imported accounts).
-- True account value = positions (current_balance) + cash_balance.
alter table account add column cash_balance numeric(18, 2);

-- Reference-only trade dates per position.
alter table holding add column purchase_date date;
alter table holding add column sale_date date;