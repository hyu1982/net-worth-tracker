package com.networth.backend.dto;

import java.math.BigDecimal;

public final class BenchmarkDto {

    private BenchmarkDto() {}

    /** Body of POST /api/benchmarks — add an index to the daily-refresh watchlist. */
    public record AddBenchmarkRequest(String symbol) {}

    /** Latest known price + day change for an index/benchmark security. */
    public record BenchmarkView(
            String symbol,
            String name,
            BigDecimal price,
            String priceDate,
            BigDecimal dailyChangePct) {}

    /** Performance of an index over a date range. */
    public record BenchmarkPerformanceView(
            String symbol,
            String name,
            BigDecimal changePct,
            String startDate,
            BigDecimal startPrice,
            String endDate,
            BigDecimal endPrice) {}
}