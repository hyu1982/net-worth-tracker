-- Manual deposits/withdrawals + cash-flow classification on transactions.
-- txn_type: explicit DEPOSIT/WITHDRAWAL (manual rows always; Plaid rows only
-- when the user overrides the automatic name-based classification).
-- plaid_transaction_id becomes nullable so manual rows can coexist.
alter table account_transaction add column txn_type varchar(12);
alter table account_transaction add column manual boolean not null default false;
alter table account_transaction add column description varchar(255);
alter table account_transaction alter column plaid_transaction_id drop not null;