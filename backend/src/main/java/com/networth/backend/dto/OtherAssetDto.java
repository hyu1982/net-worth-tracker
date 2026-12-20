package com.networth.backend.dto;

import jakarta.validation.constraints.NotBlank;

import java.math.BigDecimal;

/**
 * Other assets — a general manual ledger for anything that isn't an account
 * position, metal, or property (vehicles, collectibles, cash-value policies,
 * loans receivable, …). Included assets count toward net worth.
 */
public final class OtherAssetDto {

    private OtherAssetDto() {}

    public record AssetView(
            Long id,
            String name,
            String category,
            BigDecimal estimatedValue,
            String notes,
            boolean includeInNetWorth) {}

    /** Body of POST /api/other-assets and PUT /api/other-assets/{id}. */
    public record UpsertAssetRequest(
            @NotBlank String name,
            /** Free-form category; defaults to "Other" when blank. */
            String category,
            BigDecimal estimatedValue,
            String notes,
            /** null = leave unchanged on update; defaults true on create. */
            Boolean includeInNetWorth) {}
}