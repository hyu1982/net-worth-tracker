-- User-entered TOTAL cost for a purchase lot. When set, it takes precedence
-- over quantity × price_per_share everywhere cost basis is derived: the lot
-- view, position re-aggregation (recalcFromLots / sync-from-lots), and the
-- cost side of sale allocations (prorated across the lot's quantity).
ALTER TABLE holding_lot ADD COLUMN total_cost numeric(18,2);