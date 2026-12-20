-- Raw Plaid response audit log: every sync/balance/holdings call stores the
-- unprocessed payload so parsing errors can be reviewed after the fact.
-- Secrets are never stored (request bodies are not logged; only endpoint + response).

create table sync_payload_log (
    id            bigserial primary key,
    item_id       varchar(64),
    endpoint      varchar(128) not null,          -- e.g. /transactions/sync
    http_status   varchar(32),                    -- OK | HTTP 4xx/5xx | PARSE_ERROR | ERROR
    response_body text,
    error_message varchar(2048),
    created_at    timestamptz  not null default now()
);

create index idx_sync_payload_created on sync_payload_log (created_at desc);