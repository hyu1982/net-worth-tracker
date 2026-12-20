-- Per-connection control of the daily investments-only Plaid sync.
alter table plaid_item add column daily_sync boolean not null default true;