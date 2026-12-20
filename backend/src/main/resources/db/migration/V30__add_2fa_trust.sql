-- 2FA device trust: tokens issued after a trusted 2FA login skip the code
-- for 30 days. two_factor_trust_after invalidates older trust tokens (set on
-- every 2FA enable/setup change).
alter table app_user add column two_factor_trust_after timestamptz;