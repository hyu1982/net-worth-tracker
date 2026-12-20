-- Real estate can be anywhere in the world: widen location columns for
-- long province/region names and non-US postal codes.
alter table real_estate_property alter column state type varchar(120);
alter table real_estate_property alter column zip_code type varchar(32);