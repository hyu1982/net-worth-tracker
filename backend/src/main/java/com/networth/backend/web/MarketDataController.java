package com.networth.backend.web;

import com.networth.backend.dto.MarketDataDto;
import com.networth.backend.dto.MarketDataDto.BackfillResult;
import com.networth.backend.dto.MarketDataDto.DividendIncomeReport;
import com.networth.backend.dto.MarketDataDto.QuoteView;
import com.networth.backend.dto.MarketDataDto.SearchHitView;
import com.networth.backend.dto.MarketDataDto.SymbolView;
import com.networth.backend.service.AuthService;
import com.networth.backend.service.MarketDataService;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;
import java.util.List;
import java.util.Set;

@RestController
@RequestMapping("/api")
public class MarketDataController {

    private final MarketDataService marketDataService;
    private final AuthService authService;

    public MarketDataController(MarketDataService marketDataService, AuthService authService) {
        this.marketDataService = marketDataService;
        this.authService = authService;
    }

    /**
     * Backfill daily price history + dividends for every tracked symbol
     * (positions + indices) from the market data provider. Idempotent.
     */
    @PostMapping("/market-data/backfill")
    public BackfillResult backfill(
            @RequestParam(defaultValue = "2025-01-01")
            @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from) {
        return marketDataService.backfill(from);
    }

    /**
     * On-demand quote snapshot. Only runs when the user asks — never polled,
     * never persisted. Optional `symbols` (comma-separated tickers) narrows
     * the run to specific symbols — powers per-account refresh on the live
     * snapshot page.
     */
    @GetMapping("/market-data/quotes")
    public List<QuoteView> quotes(@RequestParam(required = false) String symbols) {
        Set<String> only = null;
        if (symbols != null && !symbols.isBlank()) {
            only = java.util.Arrays.stream(symbols.split(","))
                    .map(String::trim)
                    .filter(s -> !s.isEmpty())
                    .map(String::toUpperCase)
                    .collect(java.util.stream.Collectors.toSet());
            if (only.isEmpty()) only = null;
        }
        return marketDataService.currentQuotes(only);
    }

    /**
     * Stored daily closes for one symbol within [from, to] — powers the
     * symbol-history page. Unknown symbols return an empty list (the page
     * shows its own empty state); no backfill is triggered here.
     */
    @GetMapping("/market-data/history")
    public List<MarketDataDto.PricePointView> symbolHistory(
            @RequestParam String symbol,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return marketDataService.symbolHistory(symbol, from, to);
    }

    /** Free-text symbol search (name or ticker) — powers the daily-check list. */
    @GetMapping("/market-data/search")
    public List<SearchHitView> searchSymbols(@RequestParam String q) {
        return marketDataService.searchSymbols(q);
    }

    /** Validate a ticker (Yahoo) — used by the manual entry forms. */
    @GetMapping("/market-data/lookup")
    public SymbolView lookupSymbol(@RequestParam String symbol) {
        return marketDataService.lookupSymbol(symbol);
    }

    /**
     * Resolve free text (ticker OR name) to the exact Yahoo symbol.
     * Used by every entry box so the field always ends up with a valid symbol.
     */
    @GetMapping("/market-data/resolve")
    public SymbolView resolveSymbol(@RequestParam String q) {
        return marketDataService.resolveSymbol(q);
    }

    /** Dividend income for a date range (defaults to year-to-date), per user. */
    @GetMapping("/dividends/income")
    public DividendIncomeReport dividendIncome(
            @AuthenticationPrincipal String email,
            @RequestParam(required = false)
            @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false)
            @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        LocalDate endDate = to != null ? to : LocalDate.now();
        LocalDate startDate = from != null ? from : endDate.withDayOfYear(1);
        return marketDataService.income(authService.requireUser(email).getId(), startDate, endDate);
    }
}