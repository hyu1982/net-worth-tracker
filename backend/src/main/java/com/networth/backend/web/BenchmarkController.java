package com.networth.backend.web;

import com.networth.backend.domain.HoldingPriceHistory;
import com.networth.backend.domain.Security;
import com.networth.backend.dto.BenchmarkDto.AddBenchmarkRequest;
import com.networth.backend.dto.BenchmarkDto.BenchmarkPerformanceView;
import com.networth.backend.dto.BenchmarkDto.BenchmarkView;
import com.networth.backend.dto.MarketDataDto.SymbolView;
import com.networth.backend.repo.HoldingPriceHistoryRepository;
import com.networth.backend.repo.SecurityRepository;
import com.networth.backend.service.MarketDataService;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

/** Index/benchmark securities for portfolio comparison. */
@RestController
@RequestMapping("/api/benchmarks")
public class BenchmarkController {

    private final SecurityRepository securityRepo;
    private final HoldingPriceHistoryRepository historyRepo;
    private final MarketDataService marketDataService;

    public BenchmarkController(SecurityRepository securityRepo,
                               HoldingPriceHistoryRepository historyRepo,
                               MarketDataService marketDataService) {
        this.securityRepo = securityRepo;
        this.historyRepo = historyRepo;
        this.marketDataService = marketDataService;
    }

    /**
     * Add an index/symbol to the daily-refresh watchlist. The symbol is
     * validated against Yahoo; price history is backfilled (2 years) so the
     * index shows data immediately. The daily scheduler then keeps it current.
     */
    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public void add(@RequestBody AddBenchmarkRequest request) {
        String symbol = request.symbol() == null ? "" : request.symbol().trim().toUpperCase();
        SymbolView info = marketDataService.lookupSymbol(symbol);
        if (!info.valid()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "'" + symbol + "' was not found on Yahoo Finance");
        }
        Security security = securityRepo.findBySymbolIgnoreCase(symbol).orElseGet(() -> {
            Security s = new Security();
            s.setSecurityId("IDX-" + symbol);
            s.setSymbol(symbol);
            s.setSecurityType("index");
            return s;
        });
        security.setIndex(true);
        if ((security.getName() == null || security.getName().isBlank()) && info.name() != null) {
            security.setName(info.name());
        }
        securityRepo.save(security);
        marketDataService.backfillSymbol(security.getSymbol(), LocalDate.now().minusYears(2));
    }

    /** Stop tracking an index (keeps its price history; it just drops off the daily refresh). */
    @DeleteMapping("/{symbol}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void remove(@PathVariable String symbol) {
        Security security = securityRepo.findBySymbolIgnoreCase(symbol.trim())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Symbol not found"));
        if (!security.isIndex()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    security.getSymbol() + " is not a tracked index");
        }
        security.setIndex(false);
        securityRepo.save(security);
    }

    @GetMapping
    public List<BenchmarkView> benchmarks() {
        List<Security> indices = securityRepo.findByIndexTrue();
        if (indices.isEmpty()) return List.of();

        List<Long> ids = indices.stream().map(Security::getId).toList();
        Map<Long, List<HoldingPriceHistory>> history =
                historyRepo.findBySecurityIdInOrderByPriceDateDesc(ids).stream()
                        .collect(Collectors.groupingBy(HoldingPriceHistory::getSecurityId))
                        .entrySet().stream()
                        .collect(Collectors.toMap(Map.Entry::getKey,
                                e -> e.getValue().stream().limit(2).toList()));

        return indices.stream()
                .map(s -> {
                    List<HoldingPriceHistory> rows = history.getOrDefault(s.getId(), List.of());
                    if (rows.isEmpty()) {
                        return new BenchmarkView(s.getSymbol(), s.getName(), null, null, null);
                    }
                    HoldingPriceHistory latest = rows.get(0);
                    BigDecimal pct = null;
                    if (rows.size() >= 2 && rows.get(1).getPrice().signum() != 0) {
                        pct = latest.getPrice().subtract(rows.get(1).getPrice())
                                .multiply(BigDecimal.valueOf(100))
                                .divide(rows.get(1).getPrice(), 2, RoundingMode.HALF_UP);
                    }
                    return new BenchmarkView(s.getSymbol(), s.getName(), latest.getPrice(),
                            latest.getPriceDate().toString(), pct);
                })
                .toList();
    }

    @GetMapping("/performance")
    public List<BenchmarkPerformanceView> performance(
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        if (from.isAfter(to)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "'from' must be on or before 'to'");
        }
        List<Security> indices = securityRepo.findByIndexTrue();
        if (indices.isEmpty()) return List.of();

        List<Long> ids = indices.stream().map(Security::getId).toList();
        Map<Long, List<HoldingPriceHistory>> history =
                historyRepo.findBySecurityIdInAndPriceDateBetweenOrderByPriceDateAsc(ids, from, to)
                        .stream()
                        .collect(Collectors.groupingBy(HoldingPriceHistory::getSecurityId));

        return indices.stream()
                .map(s -> {
                    List<HoldingPriceHistory> rows = history.getOrDefault(s.getId(), List.of());
                    if (rows.isEmpty()) return null;
                    HoldingPriceHistory start = rows.get(0);
                    HoldingPriceHistory end = rows.get(rows.size() - 1);
                    BigDecimal pct = start.getPrice().signum() != 0
                            ? end.getPrice().subtract(start.getPrice())
                                    .multiply(BigDecimal.valueOf(100))
                                    .divide(start.getPrice(), 2, RoundingMode.HALF_UP)
                            : null;
                    return new BenchmarkPerformanceView(s.getSymbol(), s.getName(), pct,
                            start.getPriceDate().toString(), start.getPrice(),
                            end.getPriceDate().toString(), end.getPrice());
                })
                .filter(java.util.Objects::nonNull)
                .toList();
    }
}