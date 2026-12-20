-- Token epoch: a random value rotated on every password change/reset.
-- Session JWTs carry it as the "pe" claim; the auth filter rejects tokens
-- whose epoch no longer matches — precise session kill, no timing windows.
alter table app_user add column token_epoch varchar(36);