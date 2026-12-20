package com.networth.backend.dto;

import java.math.BigDecimal;

/** One sale line across all ledgers (metals + options) for the combined history. */
public final class SalesHistoryDto {

    private SalesHistoryDto() {}

    public record SalesHistoryRow(
            /** "Metals" or "Options". */
            String source,
            /** Grouping key for the per-category areas: metal name ("Gold") or "Options". */
            String group,
            /** Human-readable item: metal name or option contract description. */
            String item,
            String date,
            String description,
            BigDecimal quantity,
            /** "oz"/"g" for metals, "ct" (contracts) for options. */
            String unit,
            /** Proceeds / premium income received. */
            BigDecimal proceeds,
            /** Realized P&L produced by this sale (null when not applicable). */
            BigDecimal realizedPL) {}
}