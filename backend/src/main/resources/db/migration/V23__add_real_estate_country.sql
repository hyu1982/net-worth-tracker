-- Country for real estate properties (default USA).
alter table real_estate_property
    add column country varchar(60) not null default 'USA';