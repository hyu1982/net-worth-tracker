-- Generic Plaid-free ledger: user-created books (checking, cash wallet,
-- side hustle, …) with a running-balance register of income/expense entries.
-- Included books' live balance (opening + entries) counts toward net worth.
create table ledger_book (
    id                   bigserial primary key,
    name                 varchar(120) not null,
    kind                 varchar(24)  not null default 'Other',   -- Checking / Savings / Cash / …
    opening_balance      numeric(14, 2) not null default 0,
    opening_date         date,
    notes                varchar(500),
    include_in_net_worth boolean      not null default true,
    created_at           timestamptz  not null default now(),
    updated_at           timestamptz  not null default now()
);

create table ledger_entry (
    id           bigserial primary key,
    book_id      bigint         not null references ledger_book (id) on delete cascade,
    entry_date   date           not null default current_date,
    description  varchar(255)   not null,
    category     varchar(60),
    amount       numeric(14, 2) not null,          -- signed: income +, expense −
    created_at   timestamptz    not null default now()
);

create index idx_ledger_entry_book on ledger_entry (book_id);