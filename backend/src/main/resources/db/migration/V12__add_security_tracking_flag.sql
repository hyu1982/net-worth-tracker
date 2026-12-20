-- Per-symbol tracking preference: which investments take part in the daily
-- market-data refresh, live snapshots, and price displays.
alter table security add column is_tracked boolean not null default true;