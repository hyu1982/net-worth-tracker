package com.networth.backend.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;
import java.time.LocalDate;

public final class PortfolioDto {

    private PortfolioDto() {}

    /** Body of POST /api/portfolios — create a manual (non-Plaid) portfolio. */
    public record CreateRequest(
            @NotBlank @Size(max = 100) String name,
            @Size(max = 64) String investmentCategory) {}

    public record PortfolioView(
            Long id,
            String name,
            String nickname,
            String investmentCategory,
            int positions,
            BigDecimal value,
            BigDecimal cashBalance,
            boolean visible) {}

    /** Body of POST /api/portfolios/{id}/holdings */
    public record AddHoldingRequest(
            @NotBlank @Size(max = 16) String symbol,
            @Size(max = 255) String name,
            @NotNull @Positive Double quantity,
            Double costBasis,
            Double price,
            /** Reference-only purchase date. */
            LocalDate purchaseDate,
            /** Reference-only sale date (position already sold). */
            LocalDate saleDate) {}

    /** Body of PUT /api/holdings/{id} — all fields optional. */
    public record UpdateHoldingRequest(Double quantity, Double costBasis, Double price, String symbol) {}
}