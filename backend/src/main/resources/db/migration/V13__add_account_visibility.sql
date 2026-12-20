-- Per-account visibility: hidden accounts keep their data but are excluded
-- from the dashboard account lists and net-worth totals.
alter table account add column is_visible boolean not null default true;