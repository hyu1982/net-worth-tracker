package com.networth.backend.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/**
 * Generic Plaid-free ledger: user-created books with a running-balance
 * register of signed income/expense entries. Included books' balances
 * count toward net worth.
 */
public final class LedgerDto {

    private LedgerDto() {}

    /** One register line. Amount is signed: income +, expense −. */
    public record EntryView(
            Long id,
            String date,
            String description,
            String category,
            BigDecimal amount) {}

    public record BookView(
            Long id,
            String name,
            String kind,
            BigDecimal openingBalance,
            String openingDate,
            String notes,
            boolean includeInNetWorth,
            /** openingBalance + Σ entries. */
            BigDecimal balance,
            List<EntryView> entries) {}

    /** Body of POST /api/ledger/books and PUT /api/ledger/books/{id}. */
    public record UpsertBookRequest(
            @NotBlank String name,
            /** Free-form: Checking / Savings / Cash / Other. */
            String kind,
            BigDecimal openingBalance,
            LocalDate openingDate,
            String notes,
            /** null = leave unchanged on update; defaults true on create. */
            Boolean includeInNetWorth) {}

    /** Body of POST /api/ledger/books/{id}/entries and PUT /api/ledger/entries/{entryId}. */
    public record UpsertEntryRequest(
            @NotBlank String description,
            String category,
            LocalDate entryDate,
            /** Signed: positive = money in, negative = money out. Zero rejected. */
            @NotNull BigDecimal amount) {}
}