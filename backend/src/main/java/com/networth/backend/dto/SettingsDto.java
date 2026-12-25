package com.networth.backend.dto;

/** Daily automation settings (nightly ET scheduler — see HoldingsScheduler:
 *  4:05 PM Robinhood, 5 PM main pass, 7/9 PM retries). Plaid sync is per-connection. */
public final class SettingsDto {

    private SettingsDto() {}

    /** Current state of the daily scheduled jobs. */
    public record DailySyncSettings(Boolean marketData) {}

    /** Body of PUT /api/settings/daily — null fields are left unchanged. */
    public record UpdateDailySyncRequest(Boolean marketData) {}

    /** Data retention. retentionDays = 0 means discarding is OFF (keep
     *  everything); payloadDays is the global sync-payload-log cap, same
     *  0 = keep-forever semantics (default 0 — nothing is auto-pruned). */
    public record RetentionSettings(int retentionDays, int payloadDays) {}

    /** Body of PUT /api/settings/retention — null fields are left unchanged. */
    public record UpdateRetentionRequest(Integer retentionDays, Integer payloadDays) {}

    /** Outcome of a retention cleanup run. */
    public record PruneResult(long payloadsDeleted, long transactionsDeleted) {}

    /** Masked view of the Finnhub live-quote settings — the key itself is
     *  never returned to the client (only a ••••tail for confirmation). */
    public record FinnhubSettings(boolean configured, String maskedKey) {}

    /** Body of PUT /api/settings/finnhub — blank/null clears the key. */
    public record UpdateFinnhubRequest(String apiKey) {}

    /** Result of a live test quote against Finnhub (proves the key works). */
    public record FinnhubTestResult(
            boolean ok,
            String message,
            String symbol,
            java.math.BigDecimal price,
            java.math.BigDecimal changePct,
            Long latencyMs) {}
}