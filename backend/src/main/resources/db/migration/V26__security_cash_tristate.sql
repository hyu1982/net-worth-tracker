-- Cash classification becomes tri-state: NULL = undecided (name-based
-- detection applies automatically), true = cash, false = explicitly not cash.
-- V25 defaulted every row to false; reset to undecided so existing
-- auto-detections (e.g. "U S Dollar") keep working and surface in the
-- review queue instead of being locked in.
alter table security alter column is_cash drop not null;
alter table security alter column is_cash drop default;
update security set is_cash = null;