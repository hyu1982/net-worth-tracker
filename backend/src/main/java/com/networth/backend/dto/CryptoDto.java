package com.networth.backend.dto;

import jakarta.validation.constraints.NotBlank;

import java.math.BigDecimal;
import java.util.List;

/** Crypto price watchlist + Plaid crypto holdings valuation (Yahoo snapshots). */
public final class CryptoDto {

    private CryptoDto() {}

    public record CryptoCoinView(Long id, String symbol, String name) {}

    /** One on-demand price snapshot (never persisted). */
    public record CryptoPriceView(
            String symbol,
            Double price,
            Double previousClose,
            Double changePct,
            String asOf) {}

    /** One Plaid-reported crypto holding valued at the live price. */
    public record CryptoHoldingView(
            String accountName,
            String securityName,
            /** Matched watchlist/Yahoo symbol (e.g. BTC-USD). */
            String symbol,
            BigDecimal quantity,
            /** Total cost basis as reported by Plaid. */
            BigDecimal costBasis,
            Double livePrice,
            BigDecimal value,
            BigDecimal unrealizedPL) {}

    /** On-demand report: watchlist prices + Plaid crypto holdings valuation. */
    public record CryptoPricesReport(
            List<CryptoPriceView> prices,
            List<CryptoHoldingView> holdings) {}

    /** Body of POST /api/crypto — add a coin (validated against Yahoo). */
    public record AddCryptoRequest(@NotBlank String symbol) {}
}