-- Crypto price watchlist (Yahoo-powered snapshots; unrelated to Plaid).
create table crypto_watch (
    id         bigserial primary key,
    symbol     varchar(16) not null unique,
    name       varchar(255),
    created_at timestamptz not null default now()
);

-- Sensible defaults; edit freely on the Crypto page.
insert into crypto_watch (symbol, name) values
    ('BTC-USD', 'Bitcoin'),
    ('ETH-USD', 'Ethereum');