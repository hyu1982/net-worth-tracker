-- Real estate holdings: manual properties with an improvements/expenses ledger.
-- Values are user-entered estimates (no market feed). Net worth may optionally
-- include each property's equity (estimated value - mortgage remaining) via
-- the app_setting KV flag net-worth.real-estate plus a per-property flag.
create table real_estate_property (
    id                   bigserial primary key,
    nickname             varchar(120),
    address              varchar(255) not null,
    city                 varchar(120),
    state                varchar(60),
    zip_code             varchar(20),
    property_type        varchar(16)  not null default 'PRIMARY',  -- PRIMARY / INVESTMENT
    estimated_value      numeric(14, 2),
    purchase_price       numeric(14, 2),
    purchase_date        date,
    mortgage_remaining   numeric(14, 2),
    include_in_net_worth boolean      not null default true,
    created_at           timestamptz  not null default now(),
    updated_at           timestamptz  not null default now()
);

create table real_estate_expense (
    id           bigserial primary key,
    property_id  bigint        not null references real_estate_property (id) on delete cascade,
    expense_date date          not null default current_date,
    category     varchar(60),
    description  varchar(255)  not null,
    amount       numeric(12, 2) not null,
    created_at   timestamptz   not null default now()
);

create index idx_re_expense_property on real_estate_expense (property_id);