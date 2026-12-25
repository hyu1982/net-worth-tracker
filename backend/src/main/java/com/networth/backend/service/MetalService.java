package com.networth.backend.service;

import com.networth.backend.domain.HoldingPriceHistory;
import com.networth.backend.domain.MetalHolding;
import com.networth.backend.domain.MetalPurchase;
import com.networth.backend.domain.MetalSale;
import com.networth.backend.domain.Security;
import com.networth.backend.dto.MarketDataDto.SymbolView;
import com.networth.backend.dto.MetalDto.AddMetalPurchaseRequest;
import com.networth.backend.dto.MetalDto.AddMetalRequest;
import com.networth.backend.dto.MetalDto.AddMetalSaleRequest;
import com.networth.backend.dto.MetalDto.MetalLiveQuote;
import com.networth.backend.dto.MetalDto.MetalTransactionView;
import com.networth.backend.dto.MetalDto.MetalView;
import com.networth.backend.repo.HoldingPriceHistoryRepository;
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
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * Precious-metals ledger: line-item purchases and sales (mixed troy-oz/gram
 * units), average-cost basis, and realized/unrealized P&L. Prices come from
 * the same market-data pipeline as equities (nightly after-close ET refresh).
 * Metals count toward net worth at their current value (see
 * NetWorthService), and are excluded from the dashboard's "investment net
 * worth" figure.
 */
@Service
public class MetalService {

    /** Grams per troy ounce. */
    static final BigDecimal GRAMS_PER_OZ = new BigDecimal("31.1034768");

    private final MetalHoldingRepository metalRepo;
    private final MetalPurchaseRepository purchaseRepo;
    private final MetalSaleRepository saleRepo;
    private final SecurityRepository securityRepo;
    private final HoldingPriceHistoryRepository historyRepo;
    private final MarketDataService marketDataService;
    private final MarketDataProvider provider;

    public MetalService(MetalHoldingRepository metalRepo,
                        MetalPurchaseRepository purchaseRepo,
                        MetalSaleRepository saleRepo,
                        SecurityRepository securityRepo,
                        HoldingPriceHistoryRepository historyRepo,
                        MarketDataService marketDataService,
                        MarketDataProvider provider) {
        this.metalRepo = metalRepo;
        this.purchaseRepo = purchaseRepo;
        this.saleRepo = saleRepo;
        this.securityRepo = securityRepo;
        this.historyRepo = historyRepo;
        this.marketDataService = marketDataService;
        this.provider = provider;
    }

    /**
     * On-demand live price snapshot for every tracked metal — display only,
     * nothing is written to price history. Includes what the holdings are
     * worth at the live price vs. average cost.
     */
    public List<MetalLiveQuote> liveQuotes(Long userId) {
        List<MetalLiveQuote> out = new ArrayList<>();
        for (MetalView v : list(userId)) {
            if (v.symbol() == null) continue;
            try {
                MarketDataProvider.Quote q = provider.quote(v.symbol());
                if (q == null || q.price() == null) continue;
                double price = q.price().doubleValue();
                Double changePct = null;
                if (q.previousClose() != null && q.previousClose().signum() != 0) {
                    changePct = BigDecimal.valueOf(
                                    (price - q.previousClose().doubleValue()) * 100
                                            / q.previousClose().doubleValue())
                            .setScale(2, RoundingMode.HALF_UP).doubleValue();
                }
                String asOf = q.asOfEpochSecond() != null
                        ? Instant.ofEpochSecond(q.asOfEpochSecond())
                                .atZone(java.time.ZoneId.of("America/New_York"))
                                .toLocalDateTime().toString()
                        : null;
                BigDecimal oz = v.currentOz() != null ? v.currentOz() : BigDecimal.ZERO;
                BigDecimal valueAtLive = oz.signum() > 0
                        ? BigDecimal.valueOf(price).multiply(oz).setScale(2, RoundingMode.HALF_UP)
                        : null;
                BigDecimal unrealized = valueAtLive != null && v.avgCostPerOz() != null
                        ? BigDecimal.valueOf(price - v.avgCostPerOz().doubleValue()).multiply(oz)
                                .setScale(2, RoundingMode.HALF_UP)
                        : null;
                out.add(new MetalLiveQuote(v.id(), v.symbol(), v.name(), price,
                        q.previousClose() != null ? q.previousClose().doubleValue() : null,
                        changePct, asOf, oz, valueAtLive, unrealized));
            } catch (RuntimeException e) {
                // Skip metals whose quote fails; the rest still render
            }
        }
        return out;
    }

    // ==================== queries ====================

    /**
     * Sum of the current values of all metal holdings — counted toward net
     * worth (same per-metal figures the Metals page shows). Metals with no
     * price yet contribute nothing until a price lands.
     */
    public BigDecimal totalValueForNetWorth(Long userId) {
        BigDecimal total = BigDecimal.ZERO;
        for (MetalView v : list(userId)) {
            if (v.currentValue() != null) total = total.add(v.currentValue());
        }
        return total;
    }

    public List<MetalView> list(Long userId) {
        List<MetalHolding> metals = metalRepo.findByUserIdOrderByIdAsc(userId);
        if (metals.isEmpty()) return List.of();

        Map<Long, Security> securities = securityRepo
                .findAllById(metals.stream().map(MetalHolding::getSecurityId).toList())
                .stream()
                .collect(Collectors.toMap(Security::getId, s -> s));

        Map<Long, List<HoldingPriceHistory>> history = historyRepo
                .findBySecurityIdInOrderByPriceDateDesc(
                        metals.stream().map(MetalHolding::getSecurityId).toList())
                .stream()
                .collect(Collectors.groupingBy(HoldingPriceHistory::getSecurityId))
                .entrySet().stream()
                .collect(Collectors.toMap(Map.Entry::getKey,
                        e -> e.getValue().stream().limit(2).toList()));

        return metals.stream()
                .map(m -> {
                    List<MetalPurchase> purchases = purchaseRepo.findByMetalIdOrderByPurchaseDateDesc(m.getId());
                    List<MetalSale> sales = saleRepo.findByMetalIdOrderBySaleDateDesc(m.getId());
                    return toView(m, securities.get(m.getSecurityId()),
                            history.getOrDefault(m.getSecurityId(), List.of()), purchases, sales);
                })
                .toList();
    }

    // ==================== ledger mutations ====================

    @Transactional
    public MetalView addPurchase(Long userId, Long metalId, AddMetalPurchaseRequest request) {
        MetalHolding metal = requireMetal(userId, metalId);
        if (request.quantity() == null || request.quantity() <= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Quantity must be positive");
        }
        MetalPurchase purchase = new MetalPurchase();
        purchase.setUserId(userId);
        purchase.setMetalId(metal.getId());
        purchase.setQuantity(BigDecimal.valueOf(request.quantity()));
        purchase.setUnit(normalizeUnit(request.unit()));
        purchase.setPurchaseDate(request.purchaseDate() != null ? request.purchaseDate() : LocalDate.now());
        purchase.setDescription(trimToNull(request.description()));
        purchase.setPurchaseTotal(request.purchaseTotal() != null
                ? BigDecimal.valueOf(request.purchaseTotal()) : null);
        purchase.setCreatedAt(Instant.now());
        purchaseRepo.save(purchase);
        return viewFor(metal);
    }

    @Transactional
    public MetalView addSale(Long userId, Long metalId, AddMetalSaleRequest request) {
        MetalHolding metal = requireMetal(userId, metalId);
        if (request.quantity() == null || request.quantity() <= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Quantity must be positive");
        }
        MetalSale sale = new MetalSale();
        sale.setUserId(userId);
        sale.setMetalId(metal.getId());
        sale.setQuantity(BigDecimal.valueOf(request.quantity()));
        sale.setUnit(normalizeUnit(request.unit()));
        sale.setSaleDate(request.saleDate() != null ? request.saleDate() : LocalDate.now());
        sale.setDescription(trimToNull(request.description()));
        sale.setProceeds(request.proceeds() != null ? BigDecimal.valueOf(request.proceeds()) : null);
        sale.setCreatedAt(Instant.now());
        saleRepo.save(sale);
        return viewFor(metal);
    }

    @Transactional
    public void deletePurchase(Long userId, Long purchaseId) {
        MetalPurchase purchase = purchaseRepo.findById(purchaseId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Purchase not found"));
        if (!userId.equals(purchase.getUserId())) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Purchase not found");
        }
        purchaseRepo.delete(purchase);
    }

    @Transactional
    public void deleteSale(Long userId, Long saleId) {
        MetalSale sale = saleRepo.findById(saleId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Sale not found"));
        if (!userId.equals(sale.getUserId())) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Sale not found");
        }
        saleRepo.delete(sale);
    }

    // ==================== metal registry ====================

    @Transactional
    public MetalView add(Long userId, AddMetalRequest request) {
        String symbol = request.symbol().trim().toUpperCase();
        SymbolView info = marketDataService.lookupSymbol(symbol);
        if (!info.valid()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "'" + symbol + "' was not found on Yahoo Finance");
        }
        // Symbol may already exist in the registry — reuse the oldest match
        // (symbol is not globally unique; findBySymbolIgnoreCase would throw).
        java.util.List<Security> matches = securityRepo.findAllBySymbolIgnoreCaseOrderByIdAsc(symbol);
        Security security;
        if (!matches.isEmpty()) {
            security = matches.get(0);
        } else {
            Security s = new Security();
            s.setSecurityId("METAL-" + symbol);
            s.setSymbol(symbol);
            s.setName(request.name() != null && !request.name().isBlank()
                    ? request.name().trim()
                    : info.name() != null ? info.name() : symbol);
            s.setSecurityType("metal");
            security = securityRepo.save(s);
        }
        if (metalRepo.findByUserIdAndSecurityId(userId, security.getId()).isPresent()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    security.getSymbol() + " is already tracked");
        }

        MetalHolding metal = new MetalHolding();
        metal.setUserId(userId);
        metal.setSecurityId(security.getId());
        metal.setUpdatedAt(Instant.now());
        metalRepo.save(metal);

        // Backfill a year of history so day-change works immediately
        marketDataService.backfillSymbol(security.getSymbol(), LocalDate.now().minusYears(1));

        return viewFor(metal);
    }

    @Transactional
    public void delete(Long userId, Long id) {
        MetalHolding metal = requireMetal(userId, id);
        purchaseRepo.deleteByMetalId(metal.getId());
        saleRepo.deleteByMetalId(metal.getId());
        metalRepo.delete(metal);
    }

    // ==================== helpers ====================

    private MetalHolding requireMetal(Long userId, Long metalId) {
        MetalHolding metal = metalRepo.findById(metalId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Metal not found"));
        if (metal.getUserId() == null || !metal.getUserId().equals(userId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Metal not found");
        }
        return metal;
    }

    private MetalView viewFor(MetalHolding metal) {
        Security security = securityRepo.findById(metal.getSecurityId()).orElse(null);
        List<HoldingPriceHistory> history = historyRepo
                .findBySecurityIdInOrderByPriceDateDesc(List.of(metal.getSecurityId())).stream()
                .limit(2).toList();
        return toView(metal, security, history,
                purchaseRepo.findByMetalIdOrderByPurchaseDateDesc(metal.getId()),
                saleRepo.findByMetalIdOrderBySaleDateDesc(metal.getId()));
    }

    /** Convert a quantity in the given unit to troy ounces. */
    private static BigDecimal toOz(BigDecimal quantity, String unit) {
        if (quantity == null) return BigDecimal.ZERO;
        if ("g".equalsIgnoreCase(unit)) {
            return quantity.divide(GRAMS_PER_OZ, 6, RoundingMode.HALF_UP);
        }
        return quantity;
    }

    private static String normalizeUnit(String unit) {
        return unit != null && "g".equalsIgnoreCase(unit.trim()) ? "g" : "oz";
    }

    private static String trimToNull(String s) {
        return s != null && !s.isBlank() ? s.trim() : null;
    }

    private MetalView toView(MetalHolding metal, Security security, List<HoldingPriceHistory> history,
                             List<MetalPurchase> purchases, List<MetalSale> sales) {
        // Quantities + cost basis (average cost per troy oz, lifetime)
        BigDecimal purchasedOz = purchases.stream()
                .map(p -> toOz(p.getQuantity(), p.getUnit()))
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal soldOz = sales.stream()
                .map(s -> toOz(s.getQuantity(), s.getUnit()))
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal currentOz = purchasedOz.subtract(soldOz).max(BigDecimal.ZERO);

        boolean costsKnown = !purchases.isEmpty()
                && purchases.stream().allMatch(p -> p.getPurchaseTotal() != null);
        BigDecimal totalCost = purchases.stream()
                .map(p -> p.getPurchaseTotal() != null ? p.getPurchaseTotal() : BigDecimal.ZERO)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal avgCostPerOz = costsKnown && purchasedOz.signum() > 0
                ? totalCost.divide(purchasedOz, 4, RoundingMode.HALF_UP)
                : null;

        // Market data
        BigDecimal price = null;
        String priceDate = null;
        BigDecimal dayPct = null;
        if (!history.isEmpty()) {
            HoldingPriceHistory latest = history.get(0);
            price = latest.getPrice();
            priceDate = latest.getPriceDate().toString();
            if (history.size() >= 2 && latest.getPrice() != null
                    && history.get(1).getPrice() != null && history.get(1).getPrice().signum() != 0) {
                dayPct = latest.getPrice().subtract(history.get(1).getPrice())
                        .multiply(BigDecimal.valueOf(100))
                        .divide(history.get(1).getPrice(), 2, RoundingMode.HALF_UP);
            }
        }

        BigDecimal currentValue = price != null
                ? price.multiply(currentOz).setScale(2, RoundingMode.HALF_UP) : null;
        BigDecimal heldCost = avgCostPerOz != null
                ? avgCostPerOz.multiply(currentOz).setScale(2, RoundingMode.HALF_UP) : null;
        BigDecimal unrealizedPL = currentValue != null && heldCost != null
                ? currentValue.subtract(heldCost).setScale(2, RoundingMode.HALF_UP) : null;
        BigDecimal unrealizedPLPct = unrealizedPL != null && heldCost != null && heldCost.signum() > 0
                ? unrealizedPL.multiply(BigDecimal.valueOf(100)).divide(heldCost, 2, RoundingMode.HALF_UP)
                : null;

        BigDecimal totalProceeds = sales.stream()
                .map(s -> s.getProceeds() != null ? s.getProceeds() : BigDecimal.ZERO)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal realizedPL = avgCostPerOz != null
                ? totalProceeds.subtract(avgCostPerOz.multiply(soldOz)).setScale(2, RoundingMode.HALF_UP)
                : null;

        // Ledger lines, newest first
        List<MetalTransactionView> txns = new ArrayList<>();
        for (MetalPurchase p : purchases) {
            BigDecimal oz = toOz(p.getQuantity(), p.getUnit());
            BigDecimal costPerOz = p.getPurchaseTotal() != null && oz.signum() > 0
                    ? p.getPurchaseTotal().divide(oz, 2, RoundingMode.HALF_UP) : null;
            txns.add(new MetalTransactionView(p.getId(), "purchase", p.getPurchaseDate().toString(),
                    p.getDescription(), p.getQuantity(), p.getUnit(), p.getPurchaseTotal(), costPerOz, null));
        }
        for (MetalSale s : sales) {
            BigDecimal oz = toOz(s.getQuantity(), s.getUnit());
            BigDecimal pl = s.getProceeds() != null && avgCostPerOz != null
                    ? s.getProceeds().subtract(avgCostPerOz.multiply(oz)).setScale(2, RoundingMode.HALF_UP)
                    : null;
            txns.add(new MetalTransactionView(s.getId(), "sale", s.getSaleDate().toString(),
                    s.getDescription(), s.getQuantity(), s.getUnit(), s.getProceeds(), null, pl));
        }
        txns.sort(Comparator.comparing(MetalTransactionView::date, Comparator.reverseOrder()));

        return new MetalView(
                metal.getId(),
                metal.getSecurityId(),
                security != null ? security.getSymbol() : null,
                security != null ? security.getName() : null,
                purchasedOz.setScale(4, RoundingMode.HALF_UP),
                soldOz.setScale(4, RoundingMode.HALF_UP),
                currentOz.setScale(4, RoundingMode.HALF_UP),
                avgCostPerOz,
                costsKnown ? totalCost.setScale(2, RoundingMode.HALF_UP) : null,
                price, priceDate, dayPct,
                currentValue, unrealizedPL, unrealizedPLPct,
                realizedPL, totalProceeds.setScale(2, RoundingMode.HALF_UP),
                txns);
    }
}