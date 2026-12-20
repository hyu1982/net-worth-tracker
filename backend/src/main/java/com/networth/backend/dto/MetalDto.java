package com.networth.backend.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Positive;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/** Precious-metals ledger (tracked separately from accounts/net worth). */
public final class MetalDto {

    private MetalDto() {}

    /** One ledger line (purchase or sale) for a metal. */
    public record MetalTransactionView(
            Long id,
            /** "purchase" or "sale". */
            String kind,
            String date,
            String description,
            BigDecimal quantity,
            String unit,
            /** Purchase: total paid. Sale: proceeds received. */
            BigDecimal amount,
            /** Purchases only: cost per troy oz. */
            BigDecimal costPerOz,
            /** Sales only: estimated realized P&L at average cost. */
            BigDecimal realizedPL) {}

    public record MetalView(
            Long id,
            Long securityId,
            String symbol,
            String name,
            /** Lifetime totals and current holdings, all in troy oz. */
            BigDecimal purchasedOz,
            BigDecimal soldOz,
            BigDecimal currentOz,
            BigDecimal avgCostPerOz,
            BigDecimal totalCost,
            /** Market data. */
            BigDecimal price,
            String priceDate,
            BigDecimal dailyChangePct,
            /** Current value and unrealized P&L vs average cost. */
            BigDecimal currentValue,
            BigDecimal unrealizedPL,
            BigDecimal unrealizedPLPct,
            /** Realized P&L from sales at average cost. */
            BigDecimal realizedPL,
            BigDecimal totalProceeds,
            List<MetalTransactionView> transactions) {}

    /** Body of POST /api/metals — track a new metal (validated against Yahoo). */
    public record AddMetalRequest(@NotBlank String symbol, String name) {}

    /** Body of POST /api/metals/{id}/purchases. */
    public record AddMetalPurchaseRequest(
            @Positive Double quantity,
            String unit,
            LocalDate purchaseDate,
            String description,
            Double purchaseTotal) {}

    /** On-demand live price snapshot for a metal (never persisted). */
    public record MetalLiveQuote(
            Long metalId,
            String symbol,
            String name,
            Double livePrice,
            Double previousClose,
            Double changePct,
            String asOf,
            BigDecimal holdingOz,
            BigDecimal valueAtLive,
            BigDecimal unrealizedVsAvgCost) {}

    /** Body of POST /api/metals/{id}/sales. */
    public record AddMetalSaleRequest(
            @Positive Double quantity,
            String unit,
            LocalDate saleDate,
            String description,
            Double proceeds) {}
}