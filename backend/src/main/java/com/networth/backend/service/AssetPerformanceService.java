package com.networth.backend.service;

import com.networth.backend.domain.Account;
import com.networth.backend.domain.Holding;
import com.networth.backend.domain.HoldingPriceHistory;
import com.networth.backend.domain.MetalHolding;
import com.networth.backend.domain.MetalPurchase;
import com.networth.backend.domain.MetalSale;
import com.networth.backend.domain.Security;
import com.networth.backend.dto.PerformanceDto.DailyPoint;
import com.networth.backend.dto.PerformanceDto.DailyReport;
import com.networth.backend.repo.AccountRepository;
import com.networth.backend.repo.CryptoWatchRepository;
import com.networth.backend.repo.HoldingPriceHistoryRepository;
import com.networth.backend.repo.HoldingRepository;
import com.networth.backend.repo.MetalHoldingRepository;
import com.networth.backend.repo.MetalPurchaseRepository;
import com.networth.backend.repo.MetalSaleRepository;
import com.networth.backend.repo.SecurityRepository;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

/**
 * Asset-class daily valuation series for the precious-metals and crypto
 * pages — the same shape as the investments daily report, so the growth
 * chart and breakdown pages render all three asset classes.
 *
 *  - metals: quantity rebuilt from the purchase/sale ledger (oz-normalized),
 *    priced from the daily-refreshed metal security history
 *  - crypto: current holdings quantity (Plaid positions matching the crypto
 *    watchlist symbols), priced from the same history table
 *
 * Trading-day rule matches the investments series: weekends skipped, and
 * weekdays only where a relevant security actually has a price.
 */
@Service
public class AssetPerformanceService {

    /** Grams per troy ounce (same constant as MetalService). */
    static final BigDecimal GRAMS_PER_OZ = new BigDecimal("31.1034768");

    private final MetalHoldingRepository metalRepo;
    private final MetalPurchaseRepository purchaseRepo;
    private final MetalSaleRepository saleRepo;
    private final CryptoWatchRepository cryptoWatchRepo;
    private final SecurityRepository securityRepo;
    private final HoldingRepository holdingRepo;
    private final HoldingPriceHistoryRepository priceRepo;
    private final AccountRepository accountRepo;

    public AssetPerformanceService(MetalHoldingRepository metalRepo,
                                   MetalPurchaseRepository purchaseRepo,
                                   MetalSaleRepository saleRepo,
                                   CryptoWatchRepository cryptoWatchRepo,
                                   SecurityRepository securityRepo,
                                   HoldingRepository holdingRepo,
                                   HoldingPriceHistoryRepository priceRepo,
                                   AccountRepository accountRepo) {
        this.metalRepo = metalRepo;
        this.purchaseRepo = purchaseRepo;
        this.saleRepo = saleRepo;
        this.cryptoWatchRepo = cryptoWatchRepo;
        this.securityRepo = securityRepo;
        this.holdingRepo = holdingRepo;
        this.priceRepo = priceRepo;
        this.accountRepo = accountRepo;
    }

    /** One symbol's quantity history: cumulative events, or a constant. */
    private record SymbolQty(String symbol, List<LocalDate> eventDates, List<BigDecimal> cumQty,
                             BigDecimal constantQty) {

        BigDecimal qtyOn(LocalDate day) {
            if (constantQty != null) return constantQty;
            BigDecimal qty = BigDecimal.ZERO;
            for (int i = 0; i < eventDates.size(); i++) {
                if (!eventDates.get(i).isAfter(day)) {
                    qty = cumQty.get(i);
                } else {
                    break;
                }
            }
            return qty;
        }
    }

    @Transactional(readOnly = true)
    public DailyReport report(Long userId, String asset, LocalDate from, LocalDate to, String symbolFilter) {
        String a = asset == null ? "" : asset.trim().toLowerCase(Locale.ROOT);
        if (!a.equals("metals") && !a.equals("crypto")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Asset must be metals or crypto");
        }

        List<SymbolQty> symbols = a.equals("metals") ? metalQuantities(userId) : cryptoQuantities(userId);
        if (symbolFilter != null && !symbolFilter.isBlank()) {
            String want = symbolFilter.trim();
            symbols = symbols.stream().filter(s -> s.symbol().equalsIgnoreCase(want)).toList();
        }
        if (symbols.isEmpty()) {
            return emptyReport(from, to);
        }

        // Prices per symbol (security history), forward-filled per day
        Map<String, List<HoldingPriceHistory>> pricesBySymbol = new HashMap<>();
        Map<Long, List<HoldingPriceHistory>> bySecurity = new HashMap<>();
        for (SymbolQty s : symbols) {
            Security security = securityRepo.findBySymbolIgnoreCase(s.symbol()).orElse(null);
            if (security == null) continue;
            List<HoldingPriceHistory> history =
                    priceRepo.findBySecurityIdInOrderByPriceDateDesc(List.of(security.getId()));
            List<HoldingPriceHistory> sorted = new ArrayList<>(history);
            sorted.sort(Comparator.comparing(HoldingPriceHistory::getPriceDate));
            pricesBySymbol.put(s.symbol().toUpperCase(Locale.ROOT), sorted);
            bySecurity.put(security.getId(), sorted);
        }
        if (pricesBySymbol.isEmpty()) {
            return emptyReport(from, to);
        }

        // Trading days (weekends skipped, data-driven) — shared rule with investments
        Set<LocalDate> tradingDays = PortfolioPerformanceService.dataDays(bySecurity, from, to);

        List<DailyPoint> points = new ArrayList<>();
        BigDecimal prevValue = null;
        LocalDate firstDay = null;
        LocalDate lastDay = null;
        for (LocalDate day : rangeDays(from, to)) {
            if (!tradingDays.contains(day)) continue;
            BigDecimal value = BigDecimal.ZERO;
            for (SymbolQty s : symbols) {
                BigDecimal qty = s.qtyOn(day);
                if (qty == null || qty.signum() == 0) continue;
                BigDecimal price = priceOn(pricesBySymbol.get(s.symbol().toUpperCase(Locale.ROOT)), day);
                if (price == null) continue;
                value = value.add(qty.multiply(price));
            }
            BigDecimal change = prevValue == null ? null : value.subtract(prevValue);
            points.add(new DailyPoint(day.toString(),
                    value.setScale(2, RoundingMode.HALF_UP),
                    change == null ? null : change.setScale(2, RoundingMode.HALF_UP),
                    BigDecimal.ZERO.setScale(2), BigDecimal.ZERO.setScale(2),
                    value.setScale(2, RoundingMode.HALF_UP))); // no contribution ledger for these classes
            prevValue = value;
            if (firstDay == null) firstDay = day;
            lastDay = day;
        }

        List<String> symbolsWithPrices = new ArrayList<>();
        for (SymbolQty s : symbols) {
            List<HoldingPriceHistory> hist = pricesBySymbol.get(s.symbol().toUpperCase(Locale.ROOT));
            boolean hasData = hist != null && hist.stream().anyMatch(
                    p -> p.getPriceDate() != null
                            && !p.getPriceDate().isBefore(from) && !p.getPriceDate().isAfter(to));
            if (hasData) symbolsWithPrices.add(s.symbol());
        }

        BigDecimal startValue = firstDay != null ? valueOn(symbols, pricesBySymbol, firstDay) : BigDecimal.ZERO;
        BigDecimal endValue = lastDay != null ? valueOn(symbols, pricesBySymbol, lastDay) : startValue;
        BigDecimal growth = endValue.subtract(startValue);
        return new DailyReport(from.toString(), to.toString(),
                startValue.setScale(2, RoundingMode.HALF_UP),
                endValue.setScale(2, RoundingMode.HALF_UP),
                BigDecimal.ZERO.setScale(2), BigDecimal.ZERO.setScale(2),
                BigDecimal.ZERO.setScale(2),
                growth.setScale(2, RoundingMode.HALF_UP),
                growth.setScale(2, RoundingMode.HALF_UP), // no contributions tracked → same as growth
                points, symbolsWithPrices);
    }

    // ==================== quantity sources ====================

    /** Metals: oz held per day from the purchase/sale ledger (g normalized). */
    private List<SymbolQty> metalQuantities(Long userId) {
        List<SymbolQty> out = new ArrayList<>();
        for (MetalHolding metal : metalRepo.findByUserIdOrderByIdAsc(userId)) {
            Security security = securityRepo.findById(metal.getSecurityId()).orElse(null);
            if (security == null || security.getSymbol() == null || security.getSymbol().isBlank()) continue;

            List<LocalDate> dates = new ArrayList<>();
            List<BigDecimal> deltas = new ArrayList<>();
            for (MetalPurchase p : purchaseRepo.findByMetalIdOrderByPurchaseDateDesc(metal.getId())) {
                if (p.getPurchaseDate() == null || p.getQuantity() == null) continue;
                dates.add(p.getPurchaseDate());
                deltas.add(toOz(p.getQuantity(), p.getUnit()));
            }
            for (MetalSale s : saleRepo.findByMetalIdOrderBySaleDateDesc(metal.getId())) {
                if (s.getSaleDate() == null || s.getQuantity() == null) continue;
                dates.add(s.getSaleDate());
                deltas.add(toOz(s.getQuantity(), s.getUnit()).negate());
            }
            if (dates.isEmpty()) continue; // no ledger activity — nothing held

            // Sort by date and build cumulative quantities
            Integer[] order = new Integer[dates.size()];
            for (int i = 0; i < order.length; i++) order[i] = i;
            java.util.Arrays.sort(order, (x, y) -> dates.get(x).compareTo(dates.get(y)));
            List<LocalDate> sortedDates = new ArrayList<>();
            List<BigDecimal> cum = new ArrayList<>();
            BigDecimal running = BigDecimal.ZERO;
            for (int idx : order) {
                sortedDates.add(dates.get(idx));
                running = running.add(deltas.get(idx));
                cum.add(running);
            }
            out.add(new SymbolQty(security.getSymbol(), sortedDates, cum, null));
        }
        return out;
    }

    /** Crypto: current holdings quantity per watchlist symbol (constant-qty reconstruction). */
    private List<SymbolQty> cryptoQuantities(Long userId) {
        Set<String> watch = new java.util.TreeSet<>();
        cryptoWatchRepo.findByUserIdOrderByIdAsc(userId).forEach(w -> {
            if (w.getSymbol() != null && !w.getSymbol().isBlank()) watch.add(w.getSymbol().toUpperCase(Locale.ROOT));
        });
        if (watch.isEmpty()) return List.of();

        Map<String, BigDecimal> qtyBySymbol = new HashMap<>();
        Map<Long, String> symbolById = new HashMap<>();
        securityRepo.findBySymbolIgnoreCaseIn(watch.stream().toList()).forEach(s -> {
            if (s.getSymbol() != null) symbolById.put(s.getId(), s.getSymbol().toUpperCase(Locale.ROOT));
        });
        List<Long> accountIds = accountRepo.findByUserId(userId).stream().map(Account::getId).toList();
        for (Holding h : accountIds.isEmpty() ? List.<Holding>of() : holdingRepo.findByAccountIdIn(accountIds)) {
            String sym = symbolById.get(h.getSecurityId());
            if (sym == null || h.getQuantity() == null) continue;
            qtyBySymbol.merge(sym, h.getQuantity(), BigDecimal::add);
        }
        List<SymbolQty> out = new ArrayList<>();
        qtyBySymbol.forEach((sym, qty) -> {
            if (qty.signum() > 0) out.add(new SymbolQty(sym, List.of(), List.of(), qty));
        });
        out.sort(Comparator.comparing(SymbolQty::symbol));
        return out;
    }

    // ==================== helpers ====================

    private static BigDecimal toOz(BigDecimal quantity, String unit) {
        if ("g".equalsIgnoreCase(unit)) {
            return quantity.divide(GRAMS_PER_OZ, 8, RoundingMode.HALF_UP);
        }
        return quantity;
    }

    private static BigDecimal valueOn(List<SymbolQty> symbols,
                                      Map<String, List<HoldingPriceHistory>> pricesBySymbol,
                                      LocalDate day) {
        BigDecimal value = BigDecimal.ZERO;
        for (SymbolQty s : symbols) {
            BigDecimal qty = s.qtyOn(day);
            if (qty == null || qty.signum() == 0) continue;
            BigDecimal price = priceOn(pricesBySymbol.get(s.symbol().toUpperCase(Locale.ROOT)), day);
            if (price == null) continue;
            value = value.add(qty.multiply(price));
        }
        return value;
    }

    /** Last positive price on or before `day` (forward-filled); null before the first price. */
    private static BigDecimal priceOn(List<HoldingPriceHistory> history, LocalDate day) {
        if (history == null || history.isEmpty()) return null;
        HoldingPriceHistory found = null;
        for (HoldingPriceHistory p : history) {
            if (p.getPriceDate() == null || p.getPriceDate().isAfter(day)) break;
            if (p.getPrice() != null && p.getPrice().signum() > 0) {
                found = p;
            }
        }
        return found == null ? null : found.getPrice();
    }

    private static List<LocalDate> rangeDays(LocalDate from, LocalDate to) {
        List<LocalDate> days = new ArrayList<>();
        for (LocalDate d = from; !d.isAfter(to); d = d.plusDays(1)) {
            days.add(d);
        }
        return days;
    }

    private static DailyReport emptyReport(LocalDate from, LocalDate to) {
        return new DailyReport(from.toString(), to.toString(),
                BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO,
                BigDecimal.ZERO, BigDecimal.ZERO, List.of(), List.of());
    }
}