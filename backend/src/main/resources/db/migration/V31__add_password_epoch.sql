-- Password epoch: sessions (JWTs) issued before this instant are rejected, so
-- a password change or forgotten-password reset kills existing sessions.
alter table app_user add column password_changed_at timestamptz default now();