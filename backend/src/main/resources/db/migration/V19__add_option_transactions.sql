-- Options trade ledger (manual): calls and puts, buy/sell lines.
-- Open positions and P&L are derived from these lines; open positions are
-- priced from the market-data provider's option chains.
create table option_transaction (
    id           bigserial primary key,
    underlying   varchar(16)  not null,
    option_type  varchar(4)   not null,             -- CALL / PUT
    strike       numeric(12, 2) not null,
    expiration   date         not null,
    action       varchar(4)   not null,             -- BUY / SELL
    contracts    integer      not null,
    premium      numeric(10, 4) not null,           -- per share (x100 per contract)
    trade_date   date         not null default current_date,
    description  varchar(255),
    created_at   timestamptz  not null default now()
);

create index idx_option_txn_underlying on option_transaction (underlying);