-- Net Worth Tracker schema

create table app_user (
    id            bigserial primary key,
    email         varchar(255) not null unique,
    password_hash varchar(255) not null,
    created_at    timestamptz  not null default now()
);

-- One row per Plaid connection (created when user links accounts)
create table plaid_item (
    id           bigserial primary key,
    user_id      bigint       not null references app_user (id) on delete cascade,
    item_id      varchar(64)  not null unique,
    access_token varchar(255) not null,
    cursor       varchar(512),
    created_at   timestamptz  not null default now()
);

-- Bank / credit / investment accounts pulled from Plaid
create table account (
    id                bigserial primary key,
    item_id           bigint       not null references plaid_item (id) on delete cascade,
    plaid_account_id  varchar(64)  not null unique,
    name              varchar(255),
    official_name     varchar(255),
    mask              varchar(8),
    account_type      varchar(32),
    subtype           varchar(64),
    currency          varchar(8) default 'USD',
    current_balance   numeric(14, 2),
    available_balance numeric(14, 2),
    credit_limit      numeric(14, 2),
    updated_at        timestamptz
);

create table account_transaction (
    id                  bigserial primary key,
    account_id          bigint        not null references account (id) on delete cascade,
    plaid_transaction_id varchar(64)  not null unique,
    amount              numeric(14, 2) not null,
    txn_date            date          not null,
    name                varchar(255),
    merchant_name       varchar(255),
    category            varchar(255),
    pending             boolean       not null default false
);

create index idx_txn_account_date on account_transaction (account_id, txn_date desc);

-- Daily net worth snapshots for the history chart
create table net_worth_snapshot (
    id               bigserial primary key,
    user_id          bigint         not null references app_user (id) on delete cascade,
    snapshot_date    date           not null,
    total_assets     numeric(14, 2) not null,
    total_liabilities numeric(14, 2) not null,
    net_worth        numeric(14, 2) not null,
    constraint uq_snapshot unique (user_id, snapshot_date)
);