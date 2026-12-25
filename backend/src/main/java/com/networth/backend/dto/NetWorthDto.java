package com.networth.backend.dto;

import java.math.BigDecimal;
import java.time.LocalDate;

public final class NetWorthDto {

    private NetWorthDto() {}

    /**
     * Current totals. `investmentNetWorth` is the net worth EXCLUDING
     * precious metals and crypto-exchange accounts — the pure investments
     * picture shown alongside the headline number on the dashboard.
     */
    public record Summary(
            BigDecimal assets,
            BigDecimal liabilities,
            BigDecimal netWorth,
            BigDecimal investmentNetWorth) {}

    /** One history point. `investmentNetWorth` (net worth minus metals and
     *  crypto) is null on snapshots recorded before V43 — never backfilled. */
    public record Point(LocalDate date, BigDecimal netWorth, BigDecimal investmentNetWorth) {}
}