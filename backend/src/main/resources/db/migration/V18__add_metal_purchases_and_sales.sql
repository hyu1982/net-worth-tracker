-- Precious-metals ledger: purchases and sales entered line by line,
-- with mixed units (troy oz or grams). Quantity held is derived from these.
alter table metal_holding drop column if exists quantity;
alter table metal_holding drop column if exists unit;

create table metal_purchase (
    id             bigserial primary key,
    metal_id       bigint        not null references metal_holding (id) on delete cascade,
    quantity       numeric(18, 6) not null,
    unit           varchar(4)    not null default 'oz',
    purchase_date  date          not null default current_date,
    description    varchar(255),
    purchase_total numeric(18, 2),
    created_at     timestamptz   not null default now()
);
create index idx_metal_purchase_metal on metal_purchase (metal_id);

create table metal_sale (
    id          bigserial primary key,
    metal_id    bigint        not null references metal_holding (id) on delete cascade,
    quantity    numeric(18, 6) not null,
    unit        varchar(4)    not null default 'oz',
    sale_date   date          not null default current_date,
    description varchar(255),
    proceeds    numeric(18, 2),
    created_at  timestamptz   not null default now()
);
create index idx_metal_sale_metal on metal_sale (metal_id);