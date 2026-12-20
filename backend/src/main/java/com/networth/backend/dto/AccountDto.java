package com.networth.backend.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;
import java.time.LocalDate;

public final class AccountDto {

    private AccountDto() {}

    public record AccountView(
            Long id,
            String name,
            String officialName,
            String nickname,
            String group,
            String investmentCategory,
            String mask,
            String type,
            String subtype,
            BigDecimal balance,
            String currency,
            BigDecimal cashBalance,
            /** Plaid "available" — for investment accounts like Fidelity 401(k)s
             *  this is the CASH position (current - available = invested value). */
            BigDecimal availableBalance,
            boolean visible,
            String source) {}

    /** Body of PUT /api/accounts/{id}/visibility. */
    public record UpdateVisibilityRequest(boolean visible) {}

    /** Body of PUT /api/accounts/{id}/cash-balance; null clears the cash balance. */
    public record UpdateCashBalanceRequest(BigDecimal cashBalance) {}

    /** Body of PUT /api/accounts/{id}; null/blank values clear the field. */
    public record UpdateAccountRequest(
            @Size(max = 255) String nickname,
            @Size(max = 64) String group,
            @Size(max = 64) String investmentCategory) {}

    public record TransactionView(
            Long id,
            Long accountId,
            String accountName,
            BigDecimal amount,
            String date,
            String name,
            String merchantName,
            String category,
            boolean pending,
            /** Effective cash-flow type: explicit override or name-based guess (DEPOSIT / WITHDRAWAL / null). */
            String txnType,
            /** True when txnType was set explicitly (override or manual row), not guessed. */
            boolean txnTypeExplicit,
            /** True for user-entered rows (deposits/withdrawals). */
            boolean manual,
            /** Free-text note on manual rows. */
            String description) {}

    /**
     * Body of POST /api/transactions — manual deposit/withdrawal on a manual
     * account. Amount is always positive; deposits store as negative (Plaid
     * convention: positive = money out).
     */
    public record AddTransactionRequest(
            @NotNull Long accountId,
            @NotBlank String txnType,
            @Positive BigDecimal amount,
            LocalDate date,
            @Size(max = 255) String description) {}

    /** Body of PUT /api/transactions/{id} — manual rows only; null leaves unchanged. */
    public record UpdateTransactionRequest(
            String txnType,
            @Positive BigDecimal amount,
            LocalDate date,
            @Size(max = 255) String description) {}

    /** Body of PUT /api/transactions/{id}/type — DEPOSIT / WITHDRAWAL / null = back to auto. */
    public record SetTxnTypeRequest(String txnType) {}

    /** Per-account cash-flow totals (manual rows + classified Plaid rows). */
    public record TransactionSummary(
            BigDecimal depositsIn,
            BigDecimal withdrawalsOut,
            BigDecimal netContributed) {}
}