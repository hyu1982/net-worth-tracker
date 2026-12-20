-- Simple key/value store for app-level settings (e.g. daily automation toggles).
create table app_setting (
    setting_key   varchar(64) primary key,
    setting_value varchar(255) not null,
    updated_at    timestamptz not null default now()
);