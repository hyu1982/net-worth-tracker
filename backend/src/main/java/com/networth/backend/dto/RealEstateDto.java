package com.networth.backend.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Positive;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/**
 * Real estate holdings: manually tracked properties with an improvements
 * ledger. Values are user-entered estimates; optionally included in net
 * worth as equity (estimated value − mortgage remaining).
 */
public final class RealEstateDto {

    private RealEstateDto() {}

    /** One improvement/upgrade expense line on a property. */
    public record ExpenseView(
            Long id,
            String date,
            String category,
            String description,
            BigDecimal amount) {}

    public record PropertyView(
            Long id,
            String nickname,
            String address,
            String city,
            String state,
            String zipCode,
            /** Country — defaults to USA. */
            String country,
            /** "PRIMARY" or "INVESTMENT". */
            String propertyType,
            BigDecimal estimatedValue,
            BigDecimal purchasePrice,
            String purchaseDate,
            BigDecimal mortgageRemaining,
            boolean includeInNetWorth,
            /** Sum of all improvement expense lines. */
            BigDecimal totalImprovements,
            /** estimatedValue − mortgageRemaining (null when either side is unknown). */
            BigDecimal equity,
            List<ExpenseView> expenses) {}

    /** Body of POST /api/real-estate and PUT /api/real-estate/{id}. */
    public record UpsertPropertyRequest(
            String nickname,
            @NotBlank String address,
            String city,
            String state,
            String zipCode,
            /** Country — defaults to USA when blank. */
            String country,
            /** "PRIMARY" or "INVESTMENT" (defaults to PRIMARY). */
            String propertyType,
            BigDecimal estimatedValue,
            BigDecimal purchasePrice,
            LocalDate purchaseDate,
            BigDecimal mortgageRemaining,
            /** null = leave unchanged on update; ignored default true on create. */
            Boolean includeInNetWorth) {}

    /** Body of POST /api/real-estate/{id}/expenses. */
    public record AddExpenseRequest(
            @NotBlank String description,
            String category,
            LocalDate expenseDate,
            @Positive BigDecimal amount) {}

    /** Body of PUT /api/real-estate/expenses/{expenseId} — null fields unchanged. */
    public record UpdateExpenseRequest(
            String description,
            String category,
            LocalDate expenseDate,
            BigDecimal amount) {}

    /** Whether real estate equity counts toward net worth, and what it adds. */
    public record RealEstateSettings(
            boolean includeInNetWorth,
            BigDecimal equityIncluded) {}

    /** Body of PUT /api/real-estate/settings — null leaves the flag unchanged. */
    public record UpdateRealEstateSettingsRequest(Boolean includeInNetWorth) {}
}