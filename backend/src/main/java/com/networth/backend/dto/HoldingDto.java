package com.networth.backend.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Positive;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

public final class HoldingDto {

    private HoldingDto() {}

    public record HoldingView(
            Long id,
            Long accountId,
            String accountName,
            String accountCategory,
            String accountSource,
            BigDecimal accountCashBalance,
            String symbol,
            String securityName,
            String securityType,
            /** True for cash positions: explicit flag, or undecided + cash-sweep name. */
            boolean cash,
            /** True when undecided but the name looks like cash — review-queue candidate. */
            boolean cashAuto,
            BigDecimal quantity,
            BigDecimal price,
            String priceAsOf,
            BigDecimal costBasis,
            BigDecimal totalValue,
            BigDecimal dailyChange,
            BigDecimal dailyChangePct,
            BigDecimal totalPL,
            BigDecimal totalPLPct,
            LocalDate purchaseDate,
            LocalDate saleDate,
            /** Shares of this position covered by recorded sales (FIFO/LIFO). */
            BigDecimal soldQuantity,
            List<LotView> lots) {}

    /** One purchase of a symbol: date, quantity, price paid, derived cost, and shares sold from it. */
    public record LotView(
            Long id,
            LocalDate purchaseDate,
            BigDecimal quantity,
            BigDecimal pricePerShare,
            /** User-entered total cost (null = not set); wins over qty × price for cost basis. */
            BigDecimal totalCost,
            BigDecimal costBasis,
            BigDecimal soldQuantity) {}

    /** Body of POST /api/holdings/{id}/lots — record another purchase. */
    public record AddLotRequest(
            LocalDate purchaseDate,
            @Positive Double quantity,
            Double pricePerShare,
            /** User-entered total cost; when set, wins over qty × price for cost basis. */
            @Positive Double totalCost) {}

    /**
     * Body of POST /api/holdings/positions — manually add a position to any
     * owned account (e.g. a Fidelity 401k Plaid returns nothing for).
     */
    public record AddPositionRequest(
            @jakarta.validation.constraints.NotNull Long accountId,
            @NotBlank String symbol,
            @Positive Double quantity,
            Double pricePerShare,
            LocalDate purchaseDate) {}

    /** Body of PUT /api/holdings/lots/{lotId} — null fields are left unchanged. */
    public record UpdateLotRequest(LocalDate purchaseDate, @Positive Double quantity, Double pricePerShare,
                                   @Positive Double totalCost) {}

    /** Per-position performance over a user-selected date range. */
    public record PerformanceView(
            Long holdingId,
            Long accountId,
            String accountName,
            String symbol,
            String securityName,
            BigDecimal quantity,
            String startDate,
            BigDecimal startPrice,
            String endDate,
            BigDecimal endPrice,
            BigDecimal changePerShare,
            BigDecimal changePct,
            BigDecimal positionChange,
            BigDecimal valueAtEnd) {}

    /** Body of PUT /api/holdings/{id}/dates — full replacement; null clears a date. */
    public record UpdateHoldingDatesRequest(LocalDate purchaseDate, LocalDate saleDate) {}

    /** Body of PUT /api/holdings/{id}/symbol — validated against Yahoo before saving. */
    public record SetSymbolRequest(@NotBlank String symbol) {}

    /** Body of PUT /api/holdings/{id}/cash — true/false classifies, null returns to undecided. */
    public record SetCashRequest(Boolean cash) {}
}