-- Profile fields + TOTP two-factor authentication on app_user.
alter table app_user add column first_name varchar(80);
alter table app_user add column last_name varchar(80);
alter table app_user add column two_factor_enabled boolean not null default false;
alter table app_user add column two_factor_secret varchar(64);