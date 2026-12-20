-- Precious metals positions, tracked independently of accounts/net worth.
create table metal_holding (
    id          bigserial primary key,
    security_id bigint        not null unique references security (id) on delete cascade,
    quantity    numeric(18, 6) not null default 0,
    unit        varchar(8)    not null default 'oz',
    updated_at  timestamptz   not null default now()
);

-- Seed gold and silver (Yahoo futures symbols — the reliable spot proxies).
insert into security (security_id, symbol, name, security_type, is_index, is_tracked)
values ('METAL-GC=F', 'GC=F', 'Gold', 'metal', false, true),
       ('METAL-SI=F', 'SI=F', 'Silver', 'metal', false, true);

insert into metal_holding (security_id, quantity, unit)
select id, 0, 'oz' from security where security_id in ('METAL-GC=F', 'METAL-SI=F');