-- Stock/bond holdings tracking (Plaid investments product)

create table security (
    id            bigserial primary key,
    security_id   varchar(64) not null unique,   -- Plaid security id
    symbol        varchar(16),
    name          varchar(255),
    security_type varchar(32)                    -- eq, etf, mutual, fixed_income...
);

create table holding (
    id          bigserial primary key,
    account_id  bigint       not null references account (id) on delete cascade,
    security_id bigint       not null references security (id) on delete cascade,
    quantity    numeric(18, 6),
    cost_basis  numeric(14, 2),                  -- total purchase amount
    price       numeric(14, 4),                  -- latest known price per share
    price_as_of date,
    updated_at  timestamptz,
    constraint uq_holding unique (account_id, security_id)
);

-- One price point per security per trading day -> daily performance tracking
create table holding_price_history (
    id          bigserial primary key,
    security_id bigint       not null references security (id) on delete cascade,
    price_date  date         not null,
    price       numeric(14, 4) not null,
    constraint uq_price unique (security_id, price_date)
);

create index idx_holding_price_hist on holding_price_history (security_id, price_date desc);