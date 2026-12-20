package com.networth.backend.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Positive;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

public final class StockLedgerDto {

    private StockLedgerDto() {}

    /** Body of POST /api/stock-ledger — track a stock in the manual ledger. */
    public record AddStockRequest(@NotBlank String symbol, String name) {}

    /** Body of POST /api/stock-ledger/{securityId}/entries — one ledger line. */
    public record AddEntryRequest(
            /** PURCHASE or SALE. */
            String side,
            LocalDate entryDate,
            @Positive Double quantity,
            Double pricePerShare,
            String description) {}

    /** One manual ledger line. */
    public record EntryView(
            Long id,
            String side,
            LocalDate entryDate,
            BigDecimal quantity,
            BigDecimal pricePerShare,
            BigDecimal total,
            String description) {}

    /**
     * One tracked stock with ledger-derived totals: average cost, holdings,
     * realized/unrealized P&L, current market value (shared price history),
     * and the full manual entry list.
     */
    public record StockView(
            Long securityId,
            String symbol,
            String name,
            BigDecimal purchasedQty,
            BigDecimal soldQty,
            BigDecimal currentQty,
            BigDecimal avgCost,
            BigDecimal totalCost,
            BigDecimal price,
            String priceDate,
            BigDecimal dayPct,
            BigDecimal currentValue,
            BigDecimal unrealizedPL,
            BigDecimal unrealizedPLPct,
            BigDecimal realizedPL,
            BigDecimal totalProceeds,
            List<EntryView> entries) {}
}