-- Purchase lots: multiple purchases per symbol for manual accounts.
-- The aggregated holding row keeps total quantity + cost basis; lots are
-- the per-purchase detail (date bought, qty, price/share) shown in the UI.
create table holding_lot (
    id               bigserial primary key,
    account_id       bigint        not null references account (id) on delete cascade,
    security_id      bigint        not null references security (id) on delete cascade,
    purchase_date    date          not null default current_date,
    quantity         numeric(18, 6) not null,
    price_per_share  numeric(18, 4),
    created_at       timestamptz   not null default now()
);

create index idx_holding_lot_acct_sec on holding_lot (account_id, security_id);

-- Seed one lot per existing manual holding so lot aggregation matches
-- the currently imported/entered positions.
insert into holding_lot (account_id, security_id, purchase_date, quantity, price_per_share)
select h.account_id,
       h.security_id,
       coalesce(h.price_as_of, current_date),
       h.quantity,
       h.price
from holding h
join account a on a.id = h.account_id
where a.source = 'MANUAL'
  and h.quantity is not null
  and h.quantity > 0;