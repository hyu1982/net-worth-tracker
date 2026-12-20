-- V38: Manual stock purchase ledger — a reference journal like the
-- precious-metals ledger, independent of Plaid accounts/holdings/lots.
-- Users record stock purchases/sales (date, qty, price, note); the app
-- derives average cost, holdings, and realized/unrealized P&L from the
-- entries plus the existing shared price history (Yahoo backfill on add,
-- daily refresh keeps prices current).

create table stock_tracking (
    id           bigserial primary key,
    user_id      bigint      not null references app_user (id) on delete cascade,
    security_id  bigint      not null references security (id) on delete cascade,
    created_at   timestamptz not null default now(),
    constraint uq_stock_tracking unique (user_id, security_id)
);

create table stock_entry (
    id               bigserial primary key,
    user_id          bigint        not null references app_user (id) on delete cascade,
    security_id      bigint        not null references security (id) on delete cascade,
    side             varchar(7)    not null,             -- PURCHASE or SALE
    entry_date       date          not null,
    quantity         numeric(18,6) not null,
    price_per_share  numeric(18,4),
    description      varchar(255),
    created_at       timestamptz   not null default now()
);

create index idx_stock_tracking_user on stock_tracking (user_id);
create index idx_stock_entry_user_sec on stock_entry (user_id, security_id);
create index idx_stock_entry_date on stock_entry (entry_date);