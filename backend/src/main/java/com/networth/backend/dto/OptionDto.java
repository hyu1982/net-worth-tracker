package com.networth.backend.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/** Options trade ledger: calls/puts, buy/sell lines, derived positions. */
public final class OptionDto {

    private OptionDto() {}

    public record OptionTxnView(
            Long id,
            String underlying,
            String optionType,
            BigDecimal strike,
            String expiration,
            String action,
            Integer contracts,
            BigDecimal premium,
            String tradeDate,
            String description,
            /** Realized P&L this line produced (closing/short-closing trades). */
            BigDecimal realizedPL) {}

    /** One aggregated open position (net contracts; negative = short). */
    public record OptionPositionView(
            String underlying,
            String optionType,
            BigDecimal strike,
            String expiration,
            Integer openContracts,
            BigDecimal avgCostPerShare,
            Double currentPrice,
            boolean expired,
            BigDecimal marketValue,
            BigDecimal unrealizedPL,
            BigDecimal costBasis,
            /** Lifetime realized P&L from this contract's own trades (closes/shorts). */
            BigDecimal realizedPL) {}

    public record OptionReport(
            List<OptionPositionView> positions,
            List<OptionTxnView> transactions,
            BigDecimal totalMarketValue,
            BigDecimal totalUnrealized,
            BigDecimal realizedPL) {}

    /** Body of POST /api/options. */
    public record AddOptionRequest(
            @NotBlank String underlying,
            @NotBlank String optionType,
            @NotNull @Positive Double strike,
            @NotNull LocalDate expiration,
            @NotBlank String action,
            @NotNull @Positive Integer contracts,
            @NotNull @Positive Double premium,
            LocalDate tradeDate,
            String description) {}
}