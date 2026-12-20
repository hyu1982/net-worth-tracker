-- Other assets: a general manual ledger (vehicles, collectibles, life
-- insurance cash value, loans receivable, tax refunds, business interests, …).
-- Estimated values, user-entered; included assets count toward net worth.
create table other_asset (
    id                   bigserial primary key,
    name                 varchar(160) not null,
    category             varchar(60)  not null default 'Other',
    estimated_value      numeric(14, 2),
    notes                varchar(500),
    include_in_net_worth boolean      not null default true,
    created_at           timestamptz  not null default now(),
    updated_at           timestamptz  not null default now()
);