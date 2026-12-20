package com.networth.backend.dto;

import jakarta.validation.constraints.Positive;

import java.math.BigDecimal;
import java.time.LocalDate;

public final class SaleDto {

    private SaleDto() {}

    /** Body of POST /api/holdings/{id}/sales — record a sale of a position. */
    public record RecordSaleRequest(
            LocalDate saleDate,
            @Positive Double quantity,
            Double pricePerShare,
            /**
             * User-entered total sale proceeds. When set, it wins over
             * quantity × pricePerShare for the recorded proceeds AND the
             * realized P&L; pricePerShare remains as reference.
             */
            @Positive Double proceeds,
            /** "FIFO" (default) or "LIFO" — which lots the sale consumes. */
            String method,
            String note,
            /**
             * Targeted sale: consume exactly this purchase lot (partial allowed).
             * Set by the per-lot "sell" button in the purchase history; overrides
             * the FIFO/LIFO ordering. Recorded with method LOT.
             */
            Long lotId) {}

    /** One recorded sale, joined with account/security display info. */
    public record SaleView(
            Long id,
            Long holdingId,
            LocalDate saleDate,
            BigDecimal quantity,
            BigDecimal pricePerShare,
            BigDecimal proceeds,
            BigDecimal costBasis,
            BigDecimal realizedPL,
            String method,
            String note,
            Long accountId,
            String accountName,
            String accountCategory,
            String symbol,
            String securityName) {}
}