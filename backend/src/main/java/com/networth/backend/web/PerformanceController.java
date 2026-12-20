package com.networth.backend.web;

import com.networth.backend.dto.PerformanceDto.DailyReport;
import com.networth.backend.dto.PerformanceDto.MoneyWeightedReport;
import com.networth.backend.service.AssetPerformanceService;
import com.networth.backend.service.AuthService;
import com.networth.backend.service.PortfolioPerformanceService;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDate;

/**
 * Contribution-aware performance: Modified Dietz, time-weighted (TWR) and
 * money-weighted (IRR) returns per portfolio and overall, reconstructed from
 * lots × price history plus the classified deposit/withdrawal ledger.
 */
@RestController
@RequestMapping("/api/performance")
public class PerformanceController {

    private final PortfolioPerformanceService performanceService;
    private final AssetPerformanceService assetPerformanceService;
    private final AuthService authService;

    public PerformanceController(PortfolioPerformanceService performanceService,
                                 AssetPerformanceService assetPerformanceService,
                                 AuthService authService) {
        this.performanceService = performanceService;
        this.assetPerformanceService = assetPerformanceService;
        this.authService = authService;
    }

    /** Defaults: trailing year. Range capped at 10 years. */
    @GetMapping("/money-weighted")
    public MoneyWeightedReport moneyWeighted(
            @AuthenticationPrincipal String email,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        if (!from.isBefore(to)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "'from' must be before 'to'");
        }
        if (from.plusYears(30).isBefore(to)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Range is capped at 30 years");
        }
        return performanceService.report(authService.requireUser(email).getId(), from, to);
    }

    /** Daily valuation series for the growth chart (value, change, flows, ex-contributions). */
    @GetMapping("/daily")
    public DailyReport daily(
            @AuthenticationPrincipal String email,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
            @RequestParam(required = false) Long accountId) {
        if (!from.isBefore(to)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "'from' must be before 'to'");
        }
        if (from.plusYears(30).isBefore(to)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Range is capped at 30 years");
        }
        return performanceService.dailyReport(authService.requireUser(email).getId(), from, to, accountId);
    }

    /**
     * Asset-class daily series (metals ledger quantities / crypto holdings ×
     * prices). Same DailyReport shape as the investments series; `symbol`
     * optionally scopes to one metal/coin. Scoped to the calling user.
     */
    @GetMapping("/asset-daily")
    public DailyReport assetDaily(
            @AuthenticationPrincipal String email,
            @RequestParam String asset,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
            @RequestParam(required = false) String symbol) {
        if (!from.isBefore(to)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "'from' must be before 'to'");
        }
        if (from.plusYears(30).isBefore(to)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Range is capped at 30 years");
        }
        return assetPerformanceService.report(authService.requireUser(email).getId(), asset, from, to, symbol);
    }
}