-- V39: Widen stock_entry.side — V38 declared varchar(7) but the value
-- "PURCHASE" is 8 characters ("SALE" fit, purchases were rejected).
ALTER TABLE stock_entry ALTER COLUMN side TYPE varchar(16);