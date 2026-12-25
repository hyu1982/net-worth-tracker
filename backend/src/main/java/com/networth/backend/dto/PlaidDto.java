package com.networth.backend.dto;

import com.fasterxml.jackson.annotation.JsonProperty;

import java.time.OffsetDateTime;

public final class PlaidDto {

    private PlaidDto() {}

    /** Response from POST /api/plaid/link-token */
    public record LinkTokenResponse(String linkToken) {}

    /** One linked institution connection (GET /api/plaid/connections). */
    public record PlaidConnectionView(
            Long id,
            String itemId,
            String label,
            /** User-defined nickname (null when not set); wins over the derived label. */
            String nickname,
            boolean dailySync,
            /** Plaid consent expiration (null = no expiry reported); re-link before this date. */
            OffsetDateTime consentExpiration) {}

    /** Body of PUT /api/plaid/connections/{id}/daily-sync. */
    public record UpdateConnectionRequest(boolean dailySync) {}

    /** Body of PUT /api/plaid/connections/{id}/nickname — blank/null clears it. */
    public record NicknameRequest(String nickname) {}

    /** Body of POST /api/plaid/exchange */
    public record ExchangeRequest(String publicToken) {}

    /** Result of a transactions-sync run; errors lists per-item failures (e.g. re-link required). */
    public record SyncResult(int added, int modified, int removed, int accountsUpdated,
                             java.util.List<String> errors) {
        public SyncResult(int added, int modified, int removed, int accountsUpdated) {
            this(added, modified, removed, accountsUpdated, java.util.List.of());
        }
    }

    // ---- Plaid API payload records ----

    public record LinkTokenCreateResponse(@JsonProperty("link_token") String linkToken) {}

    public record ExchangeResponse(
            @JsonProperty("access_token") String accessToken,
            @JsonProperty("item_id") String itemId,
            ExchangeMetadata metadata) {}

    /** Link metadata returned by /item/public_token/exchange (includes the institution). */
    public record ExchangeMetadata(InstitutionInfo institution) {}

    public record InstitutionInfo(
            @JsonProperty("institution_id") String institutionId,
            String name) {}

    /**
     * Response of /transactions/sync. NOTE: Plaid's real payload carries
     * added/modified/removed at the TOP LEVEL — the old nested
     * "transactions" mapping parsed them as null, so incremental
     * transaction syncs silently applied nothing (data only arrived via
     * the /transactions/get bootstrap path). Verified against captured
     * production payloads in sync_payload_log.
     */
    public record SyncResponse(
            java.util.List<PlaidAccount> accounts,
            java.util.List<PlaidTransaction> added,
            java.util.List<PlaidTransaction> modified,
            java.util.List<RemovedTransaction> removed,
            @JsonProperty("next_cursor") String nextCursor,
            @JsonProperty("has_more") Boolean hasMore) {}

    public record PlaidAccount(
            @JsonProperty("account_id") String accountId,
            Balances balances,
            String mask,
            String name,
            @JsonProperty("official_name") String officialName,
            String type,
            String subtype,
            @JsonProperty("iso_currency_code") String currency) {}

    public record Balances(String current, String available, String limit) {}

    public record PlaidTransaction(
            @JsonProperty("transaction_id") String transactionId,
            @JsonProperty("account_id") String accountId,
            Double amount,
            String date,
            String name,
            @JsonProperty("merchant_name") String merchantName,
            java.util.List<String> category,
            Boolean pending,
            /**
             * For a POSTED transaction that settles an earlier pending one,
             * the pending transaction's id. Some institutions (Robinhood
             * credit-card payments) hand pending -> posted over this way and
             * send NO `removed` update, so the app must drop the stale
             * pending row itself or the payment shows twice.
             */
            @JsonProperty("pending_transaction_id") String pendingTransactionId) {}

    public record TransactionsGetResponse(java.util.List<PlaidTransaction> transactions) {}

    /**
     * Body of POST /api/plaid/import-history. An explicit ISO date range
     * (startDate + endDate, yyyy-MM-dd) takes priority over `months` — handy
     * for testing the import over a few dates first. Null months defaults to 24.
     */
    public record ImportHistoryRequest(Integer months, String startDate, String endDate) {}

    /** Result of the deep /transactions/get history import. */
    public record HistoryImportResult(int imported, String from, String to) {}

    public record BalanceGetResponse(java.util.List<PlaidAccount> accounts) {}

    /**
     * Result of POST /api/plaid/retry-failed — re-runs the full sync for every
     * connection that has failed entries in sync_payload_log (treated as if
     * fresh Plaid updates had just arrived). One row per retried connection.
     */
    public record RetryResult(
            int itemsRetried,
            java.util.List<String> items,
            int added,
            int modified,
            int removed,
            int accountsUpdated,
            java.util.List<String> errors) {}

    public record RemovedTransaction(
            @JsonProperty("transaction_id") String transactionId,
            @JsonProperty("account_id") String accountId) {}
}