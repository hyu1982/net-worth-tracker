package com.networth.backend.service;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

/**
 * Abstraction over market data sources so providers (Yahoo, Alpha Vantage, ...)
 * can be swapped without touching the rest of the app.
 */
public interface MarketDataProvider {

    String name();

    /** Daily closes + dividend payouts + split events for one symbol within [from, to] inclusive. */
    MarketData fetch(String symbol, LocalDate from, LocalDate to);

    record PricePoint(LocalDate date, BigDecimal close) {}

    record DividendPoint(LocalDate exDate, BigDecimal amountPerShare) {}

    /**
     * Stock split or reverse split. Forward 10:1 -> numerator 10, denominator 1
     * (shares multiply by 10). Reverse 1:10 -> numerator 1, denominator 10
     * (shares divide by 10).
     */
    record SplitPoint(LocalDate exDate, BigDecimal numerator, BigDecimal denominator, String ratio) {}

    record MarketData(String symbol, List<PricePoint> prices, List<DividendPoint> dividends,
                      List<SplitPoint> splits) {}

    /** Symbol validation result: whether the symbol exists + basic info. */
    record SymbolInfo(boolean valid, String name, java.math.BigDecimal lastPrice, String exchange) {}

    /** One search result (name or ticker query). */
    record SearchHit(String symbol, String name, String exchange, String type) {}

    /** Current quote snapshot: latest price, previous close, and market time (epoch seconds). */
    record Quote(java.math.BigDecimal price, Long asOfEpochSecond, java.math.BigDecimal previousClose) {}

    /** Current quote for one symbol. Default: unavailable (provider can't quote). */
    default Quote quote(String symbol) {
        return null;
    }

    /** Free-text search for symbols. Default: no results (provider can't search). */
    default List<SearchHit> search(String query) {
        return List.of();
    }

    /**
     * Last-traded price per contract symbol for an underlying's option chain
     * (keys are OCC contract symbols, e.g. AAPL261214C00270000).
     * `expirationEpoch` (seconds, UTC) targets a specific expiry; null = nearest.
     * Empty map on failure — callers treat missing entries as "unpriced".
     */
    default Map<String, Double> optionQuotes(String underlying, Long expirationEpoch) {
        return Map.of();
    }

    /**
     * Validate a symbol and return basic info. Default implementation checks
     * via fetch(); providers with richer metadata should override.
     */
    default SymbolInfo lookup(String symbol) {
        try {
            MarketData data = fetch(symbol, LocalDate.now().minusDays(10), LocalDate.now());
            java.math.BigDecimal last = data.prices().isEmpty() ? null
                    : data.prices().get(data.prices().size() - 1).close();
            return new SymbolInfo(!data.prices().isEmpty(), null, last, null);
        } catch (RuntimeException e) {
            return new SymbolInfo(false, null, null, null);
        }
    }
}