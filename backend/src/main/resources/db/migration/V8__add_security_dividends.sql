-- Dividend payouts per security (from market data providers or imports)
create table security_dividend (
    id          bigserial primary key,
    security_id bigint        not null references security (id) on delete cascade,
    ex_date     date          not null,
    amount      numeric(12, 4) not null,          -- per share
    constraint uq_div unique (security_id, ex_date)
);

create index idx_dividend_exdate on security_dividend (ex_date desc);