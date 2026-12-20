package com.networth.backend.dto;

import java.math.BigDecimal;

/**
 * Money-weighted performance: contribution-aware returns per portfolio and
 * overall. Dietz = Modified Dietz approximation; TWR = time-weighted
 * (contribution-timing-free); IRR = money-weighted internal rate of return.
 */
public final class PerformanceDto {

    private PerformanceDto() {}

    public record AccountPerformance(
            Long accountId,
            String accountName,
            BigDecimal startValue,
            BigDecimal endValue,
            /** Deposits (money in) within the window, positive. */
            BigDecimal depositsIn,
            /** Withdrawals (money out) within the window, positive. */
            BigDecimal withdrawalsOut,
            /** depositsIn − withdrawalsOut. */
            BigDecimal netContributions,
            int flowCount,
            /** Modified Dietz return %, null when undefined. */
            BigDecimal modifiedDietzPct,
            /** Time-weighted return %, null when undefined. */
            BigDecimal twrPct,
            /** Money-weighted IRR %, null when undefined. */
            BigDecimal irrPct) {}

    public record MoneyWeightedReport(
            String from,
            String to,
            /** Aggregated across all portfolios (flows netted by date). */
            AccountPerformance total,
            java.util.List<AccountPerformance> accounts) {}

    /** One day of the daily valuation series. */
    public record DailyPoint(
            String date,
            /** Reconstructed portfolio value that day. */
            BigDecimal value,
            /** Value change vs the previous day (null on the first day). */
            BigDecimal change,
            BigDecimal depositsIn,
            BigDecimal withdrawalsOut,
            /** value − cumulative net contributions from the range start. */
            BigDecimal exContributions) {}

    public record DailyReport(
            String from,
            String to,
            BigDecimal startValue,
            BigDecimal endValue,
            BigDecimal depositsIn,
            BigDecimal withdrawalsOut,
            BigDecimal netContributions,
            /** endValue − startValue. */
            BigDecimal growth,
            /** growth − netContributions: profit/loss without contributions. */
            BigDecimal growthExContributions,
            java.util.List<DailyPoint> points,
            /** Symbols with price data in the range (asset-class pages use them as chips). */
            java.util.List<String> symbols) {}
}