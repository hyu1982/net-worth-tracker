package com.networth.backend.service;

import com.networth.backend.domain.HoldingPriceHistory;
import com.networth.backend.domain.Security;
import com.networth.backend.domain.StockEntry;
import com.networth.backend.domain.StockTracking;
import com.networth.backend.dto.MarketDataDto.SymbolView;
import com.networth.backend.dto.StockLedgerDto.AddEntryRequest;
import com.networth.backend.dto.StockLedgerDto.AddStockRequest;
import com.networth.backend.dto.StockLedgerDto.EntryView;
import com.networth.backend.dto.StockLedgerDto.StockView;
import com.networth.backend.repo.HoldingPriceHistoryRepository;
import com.networth.backend.repo.SecurityRepository;
import com.networth.backend.repo.StockEntryRepository;
import com.networth.backend.repo.StockTrackingRepository;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * Manual stock purchase ledger — the equities twin of the precious-metals
 * ledger. Purely user-entered reference data: purchases and sales with date,
 * quantity, price, and a note. Derived figures (average cost, holdings,
 * realized/unrealized P&L) use the same formulas as the metals ledger, and
 * current prices come from the shared price history (Yahoo backfill when a
 * stock is added, daily 8:30 PM refresh keeps it current). Nothing here is
 * touched by Plaid syncs.
 */
@Service
public class StockLedgerService {

    private final StockTrackingRepository trackingRepo;
    private final StockEntryRepository entryRepo;
    private final SecurityRepository securityRepo;
    private final HoldingPriceHistoryRepository historyRepo;
    private final MarketDataService marketDataService;

    public StockLedgerService(StockTrackingRepository trackingRepo,
                              StockEntryRepository entryRepo,
                              SecurityRepository securityRepo,
                              HoldingPriceHistoryRepository historyRepo,
                              MarketDataService marketDataService) {
        this.trackingRepo = trackingRepo;
        this.entryRepo = entryRepo;
        this.securityRepo = securityRepo;
        this.historyRepo = historyRepo;
        this.marketDataService = marketDataService;
    }

    // ==================== queries ====================

    public List<StockView> list(Long userId) {
        List<StockTracking> tracked = trackingRepo.findByUserIdOrderByIdAsc(userId);
        if (tracked.isEmpty()) return List.of();

        Map<Long, Security> securities = securityRepo
                .findAllById(tracked.stream().map(StockTracking::getSecurityId).toList()).stream()
                .collect(Collectors.toMap(Security::getId, s -> s));

        Map<Long, List<HoldingPriceHistory>> history = historyRepo
                .findBySecurityIdInOrderByPriceDateDesc(
                        tracked.stream().map(StockTracking::getSecurityId).toList()).stream()
                .collect(Collectors.groupingBy(HoldingPriceHistory::getSecurityId))
                .entrySet().stream()
                .collect(Collectors.toMap(Map.Entry::getKey,
                        e -> e.getValue().stream().limit(2).toList()));

        return tracked.stream()
                .map(t -> toView(t, securities.get(t.getSecurityId()),
                        history.getOrDefault(t.getSecurityId(), List.of()),
                        entryRepo.findByUserIdAndSecurityIdOrderByEntryDateDescIdDesc(
                                userId, t.getSecurityId())))
                .toList();
    }

    // ==================== registry ====================

    @Transactional
    public StockView add(Long userId, AddStockRequest request) {
        String symbol = request.symbol().trim().toUpperCase();
        SymbolView info = marketDataService.lookupSymbol(symbol);
        if (!info.valid()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "'" + symbol + "' was not found on Yahoo Finance");
        }
        // Symbol may already exist (Plaid rows, manual imports) — reuse the
        // oldest match so its price history comes along; create only if new.
        List<Security> matches = securityRepo.findAllBySymbolIgnoreCaseOrderByIdAsc(symbol);
        Security security;
        if (!matches.isEmpty()) {
            security = matches.get(0);
        } else {
            Security s = new Security();
            s.setSecurityId("STK-" + symbol);
            s.setSymbol(symbol);
            s.setName(request.name() != null && !request.name().isBlank()
                    ? request.name().trim()
                    : info.name() != null ? info.name() : symbol);
            s.setSecurityType("stock");
            security = securityRepo.save(s);
        }
        if (trackingRepo.findByUserIdAndSecurityId(userId, security.getId()).isPresent()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    security.getSymbol() + " is already in your stock ledger");
        }

        StockTracking tracking = new StockTracking();
        tracking.setUserId(userId);
        tracking.setSecurityId(security.getId());
        tracking.setCreatedAt(Instant.now());
        trackingRepo.save(tracking);

        // A year of history so day-change and value work immediately
        marketDataService.backfillSymbol(security.getSymbol(), LocalDate.now().minusYears(1));

        return toView(tracking, security, List.of(), List.of());
    }

    @Transactional
    public void remove(Long userId, Long securityId) {
        StockTracking tracking = trackingRepo.findByUserIdAndSecurityId(userId, securityId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Stock not tracked"));
        entryRepo.deleteByUserIdAndSecurityId(userId, securityId);
        trackingRepo.delete(tracking);
    }

    // ==================== ledger entries ====================

    @Transactional
    public StockView addEntry(Long userId, Long securityId, AddEntryRequest request) {
        StockTracking tracking = trackingRepo.findByUserIdAndSecurityId(userId, securityId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Stock not tracked"));
        String raw = request.side() != null ? request.side().trim().toUpperCase() : "";
        if (!raw.isEmpty() && !"SALE".equals(raw) && !"PURCHASE".equals(raw)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Side must be PURCHASE or SALE");
        }
        String side = "SALE".equals(raw) ? "SALE" : "PURCHASE";
        if (request.quantity() == null || request.quantity() <= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Quantity must be positive");
        }
        StockEntry entry = new StockEntry();
        entry.setUserId(userId);
        entry.setSecurityId(securityId);
        entry.setSide(side);
        entry.setEntryDate(request.entryDate() != null ? request.entryDate() : LocalDate.now());
        entry.setQuantity(BigDecimal.valueOf(request.quantity()));
        entry.setPricePerShare(request.pricePerShare() != null
                ? BigDecimal.valueOf(request.pricePerShare()) : null);
        entry.setDescription(trimToNull(request.description()));
        entry.setCreatedAt(Instant.now());
        entryRepo.save(entry);

        return toView(tracking, securityRepo.findById(securityId).orElse(null),
                historyFor(securityId),
                entryRepo.findByUserIdAndSecurityIdOrderByEntryDateDescIdDesc(userId, securityId));
    }

    @Transactional
    public void deleteEntry(Long userId, Long entryId) {
        StockEntry entry = entryRepo.findById(entryId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Entry not found"));
        if (!userId.equals(entry.getUserId())) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Entry not found");
        }
        entryRepo.delete(entry);
    }

    // ==================== view math (mirrors the metals ledger) ====================

    private List<HoldingPriceHistory> historyFor(Long securityId) {
        return historyRepo.findBySecurityIdInOrderByPriceDateDesc(List.of(securityId)).stream()
                .limit(2).toList();
    }

    private StockView toView(StockTracking tracking, Security security,
                             List<HoldingPriceHistory> history, List<StockEntry> entries) {
        List<StockEntry> purchases = entries.stream()
                .filter(e -> "PURCHASE".equals(e.getSide())).toList();
        List<StockEntry> sales = entries.stream()
                .filter(e -> "SALE".equals(e.getSide())).toList();

        BigDecimal purchasedQty = sumQty(purchases);
        BigDecimal soldQty = sumQty(sales);
        BigDecimal currentQty = purchasedQty.subtract(soldQty).max(BigDecimal.ZERO);

        boolean costsKnown = !purchases.isEmpty()
                && purchases.stream().allMatch(e -> e.getPricePerShare() != null);
        BigDecimal totalCost = purchases.stream()
                .map(e -> e.getPricePerShare() != null
                        ? e.getQuantity().multiply(e.getPricePerShare())
                        : BigDecimal.ZERO)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal avgCost = costsKnown && purchasedQty.signum() > 0
                ? totalCost.divide(purchasedQty, 4, RoundingMode.HALF_UP)
                : null;

        BigDecimal price = null;
        String priceDate = null;
        BigDecimal dayPct = null;
        if (!history.isEmpty()) {
            HoldingPriceHistory latest = history.get(0);
            price = latest.getPrice();
            priceDate = latest.getPriceDate().toString();
            if (history.size() >= 2 && latest.getPrice() != null
                    && history.get(1).getPrice() != null
                    && history.get(1).getPrice().signum() != 0) {
                dayPct = latest.getPrice().subtract(history.get(1).getPrice())
                        .multiply(BigDecimal.valueOf(100))
                        .divide(history.get(1).getPrice(), 2, RoundingMode.HALF_UP);
            }
        }

        BigDecimal currentValue = price != null
                ? price.multiply(currentQty).setScale(2, RoundingMode.HALF_UP) : null;
        BigDecimal heldCost = avgCost != null ? avgCost.multiply(currentQty) : null;
        BigDecimal unrealizedPL = currentValue != null && heldCost != null
                ? currentValue.subtract(heldCost).setScale(2, RoundingMode.HALF_UP) : null;
        BigDecimal unrealizedPLPct = unrealizedPL != null && heldCost != null && heldCost.signum() > 0
                ? unrealizedPL.multiply(BigDecimal.valueOf(100)).divide(heldCost, 2, RoundingMode.HALF_UP)
                : null;

        BigDecimal totalProceeds = sales.stream()
                .map(e -> e.getPricePerShare() != null
                        ? e.getQuantity().multiply(e.getPricePerShare())
                        : BigDecimal.ZERO)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal realizedPL = avgCost != null
                ? totalProceeds.subtract(avgCost.multiply(soldQty)).setScale(2, RoundingMode.HALF_UP)
                : null;

        List<EntryView> entryViews = new ArrayList<>();
        for (StockEntry e : entries) {
            BigDecimal total = e.getPricePerShare() != null
                    ? e.getQuantity().multiply(e.getPricePerShare()).setScale(2, RoundingMode.HALF_UP)
                    : null;
            entryViews.add(new EntryView(e.getId(), e.getSide(), e.getEntryDate(),
                    e.getQuantity(), e.getPricePerShare(), total, e.getDescription()));
        }
        entryViews.sort(Comparator.comparing(EntryView::entryDate, Comparator.reverseOrder()));

        return new StockView(
                tracking.getSecurityId(),
                security != null ? security.getSymbol() : null,
                security != null ? security.getName() : null,
                purchasedQty.setScale(6, RoundingMode.HALF_UP),
                soldQty.setScale(6, RoundingMode.HALF_UP),
                currentQty.setScale(6, RoundingMode.HALF_UP),
                avgCost,
                costsKnown ? totalCost.setScale(2, RoundingMode.HALF_UP) : null,
                price, priceDate, dayPct,
                currentValue, unrealizedPL, unrealizedPLPct,
                realizedPL, totalProceeds.setScale(2, RoundingMode.HALF_UP),
                entryViews);
    }

    private static BigDecimal sumQty(List<StockEntry> entries) {
        return entries.stream()
                .map(StockEntry::getQuantity)
                .filter(java.util.Objects::nonNull)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
    }

    private static String trimToNull(String s) {
        return s != null && !s.isBlank() ? s.trim() : null;
    }
}