-- Stock split / reverse split events per security.
-- ratio like '10:1' (forward) or '1:10' (reverse).
-- applied_at: when manual-portfolio share counts were auto-adjusted (null = not applied).
create table security_split (
    id           bigserial primary key,
    security_id  bigint       not null references security (id) on delete cascade,
    ex_date      date         not null,
    numerator    numeric(12, 4) not null,
    denominator  numeric(12, 4) not null,
    ratio        varchar(16),
    applied_at   timestamptz,
    constraint uq_split unique (security_id, ex_date)
);

create index idx_split_exdate on security_split (ex_date desc);