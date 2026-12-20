-- V37: Sale tracking for realized gain/loss.
--
-- Sales are EVENTS; lots are INVENTORY. A sale never mutates the purchase
-- lots — it consumes them through holding_sale_lot allocations matched
-- FIFO (oldest first, the default) or LIFO (newest first) at sale time.
-- That keeps the original purchase history intact and accurate, while the
-- per-lot remaining (lot quantity minus allocations) shows what is still
-- actually held. Deleting a sale releases its allocations again.

create table holding_sale (
    id              bigserial primary key,
    account_id      bigint        not null references account (id) on delete cascade,
    security_id     bigint        not null references security (id) on delete cascade,
    sale_date       date          not null,
    quantity        numeric(18,6) not null,
    price_per_share numeric(18,4),
    proceeds        numeric(18,2),
    cost_basis      numeric(18,2),
    realized_pl     numeric(18,2),
    method          varchar(4)    not null default 'FIFO',
    note            varchar(255),
    created_at      timestamptz   not null default now()
);

create index idx_holding_sale_acct_sec on holding_sale (account_id, security_id);
create index idx_holding_sale_date on holding_sale (sale_date);

create table holding_sale_lot (
    id          bigserial primary key,
    sale_id     bigint        not null references holding_sale (id) on delete cascade,
    lot_id      bigint        not null references holding_lot (id) on delete cascade,
    quantity    numeric(18,6) not null,
    cost_basis  numeric(18,2),
    constraint uq_sale_lot unique (sale_id, lot_id)
);

create index idx_holding_sale_lot_sale on holding_sale_lot (sale_id);
create index idx_holding_sale_lot_lot on holding_sale_lot (lot_id);