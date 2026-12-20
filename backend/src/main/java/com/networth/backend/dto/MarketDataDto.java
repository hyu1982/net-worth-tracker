package com.networth.backend.dto;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

public final class MarketDataDto {

    private MarketDataDto() {}

    public record BackfillResult(int symbols, int pricePoints, int dividends,
                                 List<String> adjustments, List<String> errors) {}

    /** One dividend payment as it applies to one account's position. */
    public record DividendIncomeRow(
            String accountName,
            String symbol,
            String securityName,
            String exDate,
            BigDecimal amountPerShare,
            BigDecimal quantity,
            BigDecimal estimatedIncome) {}

    /** All dividend income for one investment account category (e.g. "Roth IRA"). */
    public record DividendCategoryGroup(
            String category,
            BigDecimal totalIncome,
            List<DividendIncomeRow> rows) {}

    public record DividendIncomeReport(
            String from,
            String to,
            BigDecimal totalEstimatedIncome,
            List<DividendCategoryGroup> groups) {}

    /** One on-demand quote snapshot (never persisted as a daily close).
     *  `source` is "finnhub" or "yahoo" — which feed answered. */
    public record QuoteView(
            String symbol,
            String name,
            BigDecimal price,
            BigDecimal previousClose,
            BigDecimal changePct,
            String asOf,
            String source) {}

    /** One symbol-search result (name or ticker query). */
    public record SearchHitView(
            String symbol,
            String name,
            String exchange,
            String type) {}

    /** Result of validating a symbol against the market data provider. */
    public record SymbolView(
            boolean valid,
            String symbol,
            String name,
            BigDecimal lastPrice,
            String exchange) {}

    /** One stored daily close — feeds the symbol-history page chart. */
    public record PricePointView(LocalDate date, BigDecimal price) {}
}