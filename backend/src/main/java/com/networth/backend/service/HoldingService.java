package com.networth.backend.service;

import com.networth.backend.domain.Account;
import com.networth.backend.domain.Holding;
import com.networth.backend.domain.HoldingLot;
import com.networth.backend.domain.HoldingPriceHistory;
import com.networth.backend.domain.Security;
import com.networth.backend.dto.HoldingDto.AddLotRequest;
import com.networth.backend.dto.HoldingDto.AddPositionRequest;
import com.networth.backend.dto.HoldingDto.HoldingView;
import com.networth.backend.dto.HoldingDto.SetCashRequest;
import com.networth.backend.dto.HoldingDto.SetSymbolRequest;
import com.networth.backend.dto.MarketDataDto.SymbolView;
import com.networth.backend.dto.HoldingDto.LotView;
import com.networth.backend.dto.HoldingDto.PerformanceView;
import com.networth.backend.dto.HoldingDto.UpdateHoldingDatesRequest;
import com.networth.backend.dto.HoldingDto.UpdateLotRequest;
import com.networth.backend.repo.AccountRepository;
import com.networth.backend.repo.HoldingLotRepository;
import com.networth.backend.repo.HoldingPriceHistoryRepository;
import com.networth.backend.repo.HoldingRepository;
import com.networth.backend.repo.SecurityRepository;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.function.Function;
import java.util.stream.Collectors;

@Service
public class HoldingService {

    private final HoldingRepository holdingRepo;
    private final SecurityRepository securityRepo;
    private final HoldingPriceHistoryRepository historyRepo;
    private final AccountRepository accountRepo;
    private final HoldingLotRepository lotRepo;
    private final MarketDataService marketDataService;
    private final SaleService saleService;

    public HoldingService(HoldingRepository holdingRepo,
                          SecurityRepository securityRepo,
                          HoldingPriceHistoryRepository historyRepo,
                          AccountRepository accountRepo,
                          HoldingLotRepository lotRepo,
                          MarketDataService marketDataService,
                          SaleService saleService) {
        this.holdingRepo = holdingRepo;
        this.securityRepo = securityRepo;
        this.historyRepo = historyRepo;
        this.accountRepo = accountRepo;
        this.lotRepo = lotRepo;
        this.saleService = saleService;
        this.marketDataService = marketDataService;
    }

    public List<HoldingView> listHoldings(Long userId, boolean includeHidden) {
        // Accounts hidden on the Tracking page are excluded from displays —
        // except for management views (the Portfolios page passes includeHidden).
        List<Account> accounts = accountRepo.findByUserId(userId).stream()
                .filter(a -> includeHidden || a.isVisible())
                .toList();
        if (accounts.isEmpty()) return List.of();
        Map<Long, Account> accountById = accounts.stream()
                .collect(Collectors.toMap(Account::getId, Function.identity()));

        List<Holding> holdings = holdingRepo.findByAccountIdIn(List.copyOf(accountById.keySet()));
        if (holdings.isEmpty()) return List.of();

        List<Long> securityIds = holdings.stream().map(Holding::getSecurityId).distinct().toList();
        Map<Long, Security> securityById = securityRepo.findAllById(securityIds).stream()
                .collect(Collectors.toMap(Security::getId, Function.identity()));

        // Latest two price points per security (today + previous trading day)
        Map<Long, List<HoldingPriceHistory>> historyBySecurity =
                historyRepo.findBySecurityIdInOrderByPriceDateDesc(securityIds).stream()
                        .collect(Collectors.groupingBy(HoldingPriceHistory::getSecurityId))
                        .entrySet().stream()
                        .collect(Collectors.toMap(Map.Entry::getKey,
                                e -> e.getValue().stream().limit(2).toList()));

        Map<String, List<HoldingLot>> lotsByKey = lotRepo
                .findByAccountIdInOrderByPurchaseDateAsc(List.copyOf(accountById.keySet())).stream()
                .collect(Collectors.groupingBy(l -> l.getAccountId() + ":" + l.getSecurityId()));

        // Recorded sales: per-position and per-lot sold quantities (FIFO/LIFO
        // allocations) so the UI can show what's still actually held.
        Map<String, BigDecimal> soldByPosition = saleService.soldByPosition(accountById.keySet());
        List<Long> allLotIds = lotsByKey.values().stream().flatMap(List::stream)
                .map(HoldingLot::getId).toList();
        Map<Long, BigDecimal> soldByLot = saleService.soldByLot(allLotIds);

        return holdings.stream()
                .map(h -> toView(h, accountById.get(h.getAccountId()),
                        securityById.get(h.getSecurityId()),
                        historyBySecurity.getOrDefault(h.getSecurityId(), List.of()),
                        lotsByKey.getOrDefault(h.getAccountId() + ":" + h.getSecurityId(), List.of()),
                        soldByPosition.getOrDefault(h.getAccountId() + ":" + h.getSecurityId(), BigDecimal.ZERO),
                        soldByLot))
                .sorted(Comparator.comparing(HoldingView::totalValue,
                        Comparator.nullsLast(Comparator.reverseOrder())))
                .toList();
    }

    /**
     * Performance of each position over [from, to]: first close on/after `from`
     * as the baseline, last close on/before `to` as the endpoint.
     */
    public List<PerformanceView> performance(Long userId, LocalDate from, LocalDate to) {
        List<Account> accounts = accountRepo.findByUserId(userId).stream()
                .filter(Account::isVisible)
                // Crypto lives on the Crypto page — the /investments range and
                // single-day performance must not include crypto-exchange
                // accounts (same predicate as the dashboard/holdings views).
                .filter(a -> !("crypto exchange".equals(a.getSubtype())
                        || "Crypto".equalsIgnoreCase(a.getInvestmentCategory())))
                .toList();
        if (accounts.isEmpty()) return List.of();
        Map<Long, Account> accountById = accounts.stream()
                .collect(Collectors.toMap(Account::getId, Function.identity()));

        List<Holding> holdings = holdingRepo.findByAccountIdIn(List.copyOf(accountById.keySet()));
        if (holdings.isEmpty()) return List.of();

        List<Long> securityIds = holdings.stream().map(Holding::getSecurityId).distinct().toList();
        Map<Long, Security> securityById = securityRepo.findAllById(securityIds).stream()
                .collect(Collectors.toMap(Security::getId, Function.identity()));

        Map<Long, List<HoldingPriceHistory>> historyBySecurity =
                historyRepo.findBySecurityIdInAndPriceDateBetweenOrderByPriceDateAsc(securityIds, from, to)
                        .stream()
                        .collect(Collectors.groupingBy(HoldingPriceHistory::getSecurityId));

        return holdings.stream()
                .map(h -> toPerformanceView(h, accountById.get(h.getAccountId()),
                        securityById.get(h.getSecurityId()),
                        historyBySecurity.getOrDefault(h.getSecurityId(), List.of())))
                .sorted(Comparator.comparing(PerformanceView::valueAtEnd,
                        Comparator.nullsLast(Comparator.reverseOrder())))
                .toList();
    }

    private PerformanceView toPerformanceView(Holding h, Account account, Security security,
                                              List<HoldingPriceHistory> rows) {
        if (rows.isEmpty()) {
            return new PerformanceView(h.getId(),
                    account != null ? account.getId() : null,
                    account != null ? displayName(account) : null,
                    security != null ? security.getSymbol() : null,
                    security != null ? security.getName() : null,
                    h.getQuantity(), null, null, null, null,
                    null, null, null, null);
        }
        HoldingPriceHistory start = rows.get(0);
        HoldingPriceHistory end = rows.get(rows.size() - 1);

        BigDecimal changePerShare = end.getPrice().subtract(start.getPrice());
        BigDecimal changePct = start.getPrice().signum() != 0
                ? changePerShare.multiply(BigDecimal.valueOf(100))
                        .divide(start.getPrice(), 2, RoundingMode.HALF_UP)
                : null;
        BigDecimal positionChange = h.getQuantity() != null
                ? changePerShare.multiply(h.getQuantity()).setScale(2, RoundingMode.HALF_UP)
                : null;
        BigDecimal valueAtEnd = h.getQuantity() != null
                ? end.getPrice().multiply(h.getQuantity()).setScale(2, RoundingMode.HALF_UP)
                : null;

        return new PerformanceView(
                h.getId(),
                account != null ? account.getId() : null,
                account != null ? displayName(account) : null,
                security != null ? security.getSymbol() : null,
                security != null ? security.getName() : null,
                h.getQuantity(),
                start.getPriceDate().toString(),
                start.getPrice(),
                end.getPriceDate().toString(),
                end.getPrice(),
                changePerShare.setScale(4, RoundingMode.HALF_UP),
                changePct,
                positionChange,
                valueAtEnd);
    }

    private HoldingView toView(Holding h, Account account, Security security,
                               List<HoldingPriceHistory> history, List<HoldingLot> lots,
                               BigDecimal soldQty, Map<Long, BigDecimal> lotSold) {
        BigDecimal price = h.getPrice();
        BigDecimal quantity = h.getQuantity();
        BigDecimal costBasis = h.getCostBasis();

        BigDecimal totalValue = price != null && quantity != null
                ? price.multiply(quantity).setScale(2, RoundingMode.HALF_UP) : null;

        BigDecimal dailyChange = null;
        BigDecimal dailyChangePct = null;
        // Day change = newest close MINUS prior close — two rows of the SAME
        // (Yahoo) price-history series on adjacent trading days. It deliberately
        // does NOT use holding.price: for Plaid-covered holdings that is the
        // institution's quote — a different series with its own date — so
        // comparing it against a history close produced meaningless numbers
        // (a Fidelity quote coincidentally equal to Yahoo's prior close showed
        // 0.00; an institution price from another day mixed sources entirely).
        if (history.size() >= 2) {
            BigDecimal latest = history.get(0).getPrice();
            BigDecimal prev = history.get(1).getPrice();
            if (latest != null && prev != null && prev.signum() != 0) {
                dailyChange = latest.subtract(prev).setScale(4, RoundingMode.HALF_UP);
                dailyChangePct = dailyChange.multiply(BigDecimal.valueOf(100))
                        .divide(prev, 2, RoundingMode.HALF_UP);
            }
        }

        BigDecimal totalPL = totalValue != null && costBasis != null
                ? totalValue.subtract(costBasis) : null;
        BigDecimal totalPLPct = totalPL != null && costBasis != null && costBasis.signum() != 0
                ? totalPL.multiply(BigDecimal.valueOf(100)).divide(costBasis, 2, RoundingMode.HALF_UP)
                : null;

        return new HoldingView(
                h.getId(),
                account != null ? account.getId() : null,
                account != null ? displayName(account) : null,
                account != null ? account.getInvestmentCategory() : null,
                account != null ? account.getSource() : null,
                account != null ? account.getCashBalance() : null,
                security != null ? security.getSymbol() : null,
                security != null ? security.getName() : null,
                security != null ? security.getSecurityType() : null,
                isCashPosition(security),
                security != null && security.getCash() == null && matchesCashName(security),
                quantity,
                price,
                h.getPriceAsOf() != null ? h.getPriceAsOf().toString() : null,
                costBasis,
                totalValue,
                dailyChange,
                dailyChangePct,
                totalPL,
                totalPLPct,
                h.getPurchaseDate(),
                h.getSaleDate(),
                soldQty,
                lots.stream().map(l -> toLotView(l, lotSold.getOrDefault(l.getId(), BigDecimal.ZERO))).toList());
    }

    /**
     * Name heuristic for cash-like positions: Plaid cash sweeps, money-market
     * funds, settlement balances. Conservative on purpose — false positives
     * are fixable via the review queue, false negatives via the row toggle.
     */
    static boolean matchesCashName(Security security) {
        if (security == null || security.getName() == null) return false;
        String n = security.getName().toLowerCase(Locale.ROOT)
                .replaceAll("[.\\-/]", " ")
                .replaceAll("\\s+", " ")
                .trim();
        return n.equals("usd") || n.equals("cash") || n.endsWith(" cash")
                || n.contains("u s dollar") || n.contains("us dollar")
                || n.contains("money market") || n.contains("cash sweep")
                || n.contains("settlement fund");
    }

    /**
     * Effective cash classification: an explicit flag (true/false) always
     * wins; undecided (null) positions fall back to name detection.
     */
    static boolean isCashPosition(Security security) {
        if (security == null) return false;
        if (security.getCash() != null) return security.getCash();
        return matchesCashName(security);
    }

    // ==================== symbol / cash classification ====================

    /**
     * Manually assign a Yahoo-validated symbol to any holding (Plaid mutual
     * funds arrive without tickers). The security is flagged so Plaid syncs
     * never overwrite it, and price history backfills from the earliest known
     * acquisition (or a year back) so performance works immediately.
     */
    @Transactional
    public HoldingView setSymbol(Long userId, Long holdingId, SetSymbolRequest request) {
        Holding holding = holdingRepo.findById(holdingId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Holding not found"));
        Account account = accountRepo.findById(holding.getAccountId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Holding not found"));
        requireOwned(userId, holding, account);

        String symbol = request.symbol().trim().toUpperCase(Locale.ROOT);
        SymbolView info = marketDataService.lookupSymbol(symbol);
        if (!info.valid()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "'" + symbol + "' was not found on Yahoo Finance");
        }
        Security security = securityRepo.findById(holding.getSecurityId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Holding not found"));
        security.setSymbol(symbol);
        security.setSymbolManual(true);
        securityRepo.save(security);

        List<HoldingLot> lots = lotRepo.findByAccountIdAndSecurityIdOrderByPurchaseDateAsc(
                account.getId(), security.getId());
        LocalDate from = earliestAcquisition(holding, lots);
        marketDataService.backfillSymbol(symbol, from);

        return toView(holding, account, security, List.of(), lots, BigDecimal.ZERO, Map.of());
    }

    /**
     * Classify a position as cash (true), explicitly not cash (false), or
     * back to undecided (null — name detection applies again).
     */
    @Transactional
    public HoldingView setCash(Long userId, Long holdingId, SetCashRequest request) {
        Holding holding = holdingRepo.findById(holdingId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Holding not found"));
        Account account = accountRepo.findById(holding.getAccountId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Holding not found"));
        requireOwned(userId, holding, account);

        Security security = securityRepo.findById(holding.getSecurityId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Holding not found"));
        security.setCash(request.cash());
        securityRepo.save(security);

        List<HoldingLot> lots = lotRepo.findByAccountIdAndSecurityIdOrderByPurchaseDateAsc(
                account.getId(), security.getId());
        return toView(holding, account, security, List.of(), lots, BigDecimal.ZERO, Map.of());
    }

    private void requireOwned(Long userId, Holding holding, Account account) {
        if (account.getUserId() == null || !account.getUserId().equals(userId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Holding not found");
        }
    }

    /** Earliest known acquisition date for backfill; a year back when unknown. */
    private LocalDate earliestAcquisition(Holding holding, List<HoldingLot> lots) {
        LocalDate earliest = holding.getPurchaseDate();
        for (HoldingLot lot : lots) {
            if (lot.getPurchaseDate() != null
                    && (earliest == null || lot.getPurchaseDate().isBefore(earliest))) {
                earliest = lot.getPurchaseDate();
            }
        }
        return earliest != null ? earliest : LocalDate.now().minusYears(1);
    }

    private LotView toLotView(HoldingLot lot, BigDecimal soldQty) {
        // Effective cost: user-entered total cost wins over qty × price/share.
        BigDecimal cost = lot.effectiveCost();
        BigDecimal costBasis = cost != null ? cost.setScale(2, RoundingMode.HALF_UP) : null;
        return new LotView(lot.getId(), lot.getPurchaseDate(), lot.getQuantity(),
                lot.getPricePerShare(), lot.getTotalCost(), costBasis, soldQty);
    }

    /**
     * Set reference purchase/sale dates on a holding. Full replacement:
     * a null date clears the field. The holding must belong to the user
     * (MANUAL accounts or one of the user's Plaid items).
     */
    @Transactional
    public HoldingView updateDates(Long userId, Long holdingId, UpdateHoldingDatesRequest request) {
        Holding holding = holdingRepo.findById(holdingId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Holding not found"));
        Account account = accountRepo.findById(holding.getAccountId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Holding not found"));
        requireOwned(userId, holding, account);
        LocalDate purchase = request.purchaseDate();
        LocalDate sale = request.saleDate();
        if (purchase != null && sale != null && purchase.isAfter(sale)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Purchase date must be on or before sale date");
        }
        holding.setPurchaseDate(purchase);
        holding.setSaleDate(sale);
        holdingRepo.save(holding);

        Security security = securityRepo.findById(holding.getSecurityId()).orElse(null);
        List<HoldingLot> lots = lotRepo.findByAccountIdAndSecurityIdOrderByPurchaseDateAsc(
                account.getId(), holding.getSecurityId());
        return toView(holding, account, security, List.of(), lots, BigDecimal.ZERO, Map.of());
    }

    /**
     * Manually add a POSITION to any owned account — for institutions that
     * return no holdings through Plaid (Fidelity 401k/Roth). Validates the
     * symbol on Yahoo, reuses (or creates) the registry security so price
     * history is shared, creates the holding, and records the first lot.
     * An existing holding is never overwritten — the lot is just appended.
     */
    @Transactional
    public HoldingView addPosition(Long userId, AddPositionRequest request) {
        Account account = requireOwnedAccount(userId, request.accountId());
        String symbol = request.symbol() == null ? "" : request.symbol().trim().toUpperCase();
        com.networth.backend.dto.MarketDataDto.SymbolView info = marketDataService.lookupSymbol(symbol);
        if (!info.valid()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "'" + symbol + "' was not found on Yahoo Finance");
        }
        if (request.quantity() == null || request.quantity() <= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Quantity must be positive");
        }
        List<Security> matches = securityRepo.findAllBySymbolIgnoreCaseOrderByIdAsc(symbol);
        Security security;
        // Prefer the security that already backs a position in THIS account so
        // the manual entry merges with a Plaid-synced position instead of
        // creating a duplicate row; else the oldest registry row for the
        // symbol (shared price history).
        security = matches.stream()
                .filter(m -> holdingRepo.findByAccountIdAndSecurityId(account.getId(), m.getId()).isPresent())
                .findFirst()
                .orElseGet(() -> matches.isEmpty() ? null : matches.get(0));
        if (security == null) {
            Security s = new Security();
            s.setSecurityId("MAN-" + symbol);
            s.setSymbol(symbol);
            s.setName(info.name() != null && !info.name().isBlank() ? info.name() : symbol);
            s.setSecurityType("stock");
            security = securityRepo.save(s);
        }
        final Security resolvedSecurity = security;

        BigDecimal qty = BigDecimal.valueOf(request.quantity());
        BigDecimal pps = request.pricePerShare() != null ? BigDecimal.valueOf(request.pricePerShare()) : null;

        Holding holding = holdingRepo.findByAccountIdAndSecurityId(account.getId(), resolvedSecurity.getId())
                .orElseGet(() -> {
                    Holding h = new Holding();
                    h.setAccountId(account.getId());
                    h.setSecurityId(resolvedSecurity.getId());
                    return h;
                });
        boolean isNew = holding.getId() == null;
        if (isNew) {
            holding.setQuantity(qty);
            if (pps != null) {
                holding.setCostBasis(qty.multiply(pps).setScale(2, RoundingMode.HALF_UP));
            }
            List<HoldingPriceHistory> hist =
                    historyRepo.findBySecurityIdInOrderByPriceDateDesc(List.of(security.getId()));
            if (!hist.isEmpty() && hist.get(0).getPrice() != null) {
                holding.setPrice(hist.get(0).getPrice());
                holding.setPriceAsOf(hist.get(0).getPriceDate());
            } else if (pps != null) {
                holding.setPrice(pps);
                holding.setPriceAsOf(request.purchaseDate() != null ? request.purchaseDate() : LocalDate.now());
            }
            holding.setUpdatedAt(Instant.now());
            holdingRepo.save(holding);
            if (holding.getPrice() == null) {
                marketDataService.backfillSymbol(symbol, LocalDate.now().minusYears(1));
            }
        }

        HoldingLot lot = new HoldingLot();
        lot.setAccountId(account.getId());
        lot.setSecurityId(security.getId());
        lot.setPurchaseDate(request.purchaseDate() != null ? request.purchaseDate() : LocalDate.now());
        lot.setQuantity(qty);
        lot.setPricePerShare(pps);
        lot.setCreatedAt(Instant.now());
        lotRepo.save(lot);

        List<HoldingLot> lots = lotRepo.findByAccountIdAndSecurityIdOrderByPurchaseDateAsc(
                account.getId(), security.getId());
        List<HoldingPriceHistory> history =
                historyRepo.findBySecurityIdInOrderByPriceDateDesc(List.of(security.getId())).stream().limit(2).toList();
        return toView(holdingRepo.findByAccountIdAndSecurityId(account.getId(), security.getId()).orElse(holding),
                account, security, history, lots, BigDecimal.ZERO, Map.of());
    }

    /**
     * Manual reconciliation — "sync from lots": re-derive the position's
     * quantity and cost basis from its recorded purchase lots. For positions
     * the user manages by hand (imported tax lots, manually added entries).
     * Plaid-managed positions get re-overwritten from the institution on the
     * next sync anyway, so this is safe there too; positions with no lots
     * are rejected rather than zeroed. For MANUAL accounts the account
     * balance is re-derived too (cash balance stays separate), keeping net
     * worth correct after lot edits.
     */
    @Transactional
    public HoldingView syncFromLots(Long userId, Long holdingId) {
        Holding holding = holdingRepo.findById(holdingId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Holding not found"));
        Account account = requireOwnedAccount(userId, holding.getAccountId());
        List<HoldingLot> lots = lotRepo.findByAccountIdAndSecurityIdOrderByPurchaseDateAsc(
                account.getId(), holding.getSecurityId());
        if (lots.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "No purchase lots recorded for this position — nothing to sync from");
        }
        BigDecimal quantity = BigDecimal.ZERO;
        BigDecimal cost = BigDecimal.ZERO;
        boolean anyCost = false;
        for (HoldingLot l : lots) {
            if (l.getQuantity() == null) continue;
            quantity = quantity.add(l.getQuantity());
            // Effective cost per lot: user-entered total cost wins over qty × price.
            BigDecimal lotCost = l.effectiveCost();
            if (lotCost != null) {
                cost = cost.add(lotCost);
                anyCost = true;
            }
        }
        holding.setQuantity(quantity);
        holding.setCostBasis(anyCost ? cost.setScale(2, RoundingMode.HALF_UP) : null);
        holding.setUpdatedAt(Instant.now());
        holdingRepo.save(holding);

        if ("MANUAL".equals(account.getSource())) {
            // Manual accounts: balance = sum of position values; the editable
            // cash balance stays separate and adds on top for net worth.
            BigDecimal positions = holdingRepo.findByAccountIdIn(List.of(account.getId())).stream()
                    .map(h -> h.getQuantity() != null && h.getPrice() != null
                            ? h.getQuantity().multiply(h.getPrice())
                            : BigDecimal.ZERO)
                    .reduce(BigDecimal.ZERO, BigDecimal::add)
                    .setScale(2, RoundingMode.HALF_UP);
            account.setCurrentBalance(positions);
            account.setUpdatedAt(Instant.now());
            accountRepo.save(account);
        }

        Security security = securityRepo.findById(holding.getSecurityId()).orElse(null);
        List<HoldingPriceHistory> history =
                historyRepo.findBySecurityIdInOrderByPriceDateDesc(List.of(holding.getSecurityId())).stream().limit(2).toList();
        return toView(holdingRepo.findById(holdingId).orElse(holding), account, security, history, lots,
                BigDecimal.ZERO, Map.of());
    }

    /**
     * Record a purchase (lot) for a position. MANUAL positions are fully
     * lot-driven: quantity/cost basis re-aggregate from all lots. Plaid
     * positions keep the institution's quantity/cost basis as the truth —
     * lots there are supplementary purchase DETAIL (dates you typed in from
     * your Schwab/Fidelity cost-basis export), so they never overwrite it.
     */
    @Transactional
    public void addLot(Long userId, Long holdingId, AddLotRequest request) {
        Holding holding = requireOwnedHolding(userId, holdingId);
        if (request.quantity() == null || request.quantity() <= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Quantity must be positive");
        }
        HoldingLot lot = new HoldingLot();
        lot.setAccountId(holding.getAccountId());
        lot.setSecurityId(holding.getSecurityId());
        lot.setPurchaseDate(request.purchaseDate() != null ? request.purchaseDate() : LocalDate.now());
        lot.setQuantity(BigDecimal.valueOf(request.quantity()));
        lot.setPricePerShare(request.pricePerShare() != null
                ? BigDecimal.valueOf(request.pricePerShare()) : null);
        if (request.totalCost() != null) {
            if (request.totalCost() <= 0) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Total cost must be positive");
            }
            lot.setTotalCost(BigDecimal.valueOf(request.totalCost()));
        }
        lot.setCreatedAt(Instant.now());
        lotRepo.save(lot);
        if (isManualAccount(holding.getAccountId())) {
            recalcFromLots(holding.getAccountId(), holding.getSecurityId());
        }
    }

    /** Edit one purchase lot (date/qty/price). Null fields are left unchanged. */
    @Transactional
    public void updateLot(Long userId, Long lotId, UpdateLotRequest request) {
        HoldingLot lot = lotRepo.findById(lotId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Lot not found"));
        requireOwnedAccount(userId, lot.getAccountId());
        if (request.quantity() != null) {
            if (request.quantity() <= 0) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Quantity must be positive");
            }
            lot.setQuantity(BigDecimal.valueOf(request.quantity()));
        }
        if (request.purchaseDate() != null) {
            lot.setPurchaseDate(request.purchaseDate());
        }
        if (request.pricePerShare() != null) {
            lot.setPricePerShare(BigDecimal.valueOf(request.pricePerShare()));
        }
        if (request.totalCost() != null) {
            if (request.totalCost() <= 0) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Total cost must be positive");
            }
            lot.setTotalCost(BigDecimal.valueOf(request.totalCost()));
        }
        lotRepo.save(lot);
        if (isManualAccount(lot.getAccountId())) {
            recalcFromLots(lot.getAccountId(), lot.getSecurityId());
        }
    }

    /**
     * Delete one purchase lot. MANUAL positions: when the last lot of a
     * symbol is removed the whole position is deleted; otherwise quantity/
     * cost basis re-aggregate. Plaid positions: the lot is removed but the
     * position itself stays (the institution owns it, not the lots).
     */
    @Transactional
    public void deleteLot(Long userId, Long lotId) {
        HoldingLot lot = lotRepo.findById(lotId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Lot not found"));
        requireOwnedAccount(userId, lot.getAccountId());
        lotRepo.delete(lot);

        if (!isManualAccount(lot.getAccountId())) {
            return; // Plaid position remains — lots were supplementary detail
        }
        List<HoldingLot> remaining = lotRepo.findByAccountIdAndSecurityIdOrderByPurchaseDateAsc(
                lot.getAccountId(), lot.getSecurityId());
        if (remaining.isEmpty()) {
            holdingRepo.findByAccountIdAndSecurityId(lot.getAccountId(), lot.getSecurityId())
                    .ifPresent(holdingRepo::delete);
        } else {
            recalcFromLots(lot.getAccountId(), lot.getSecurityId());
        }
    }

    /** Re-aggregate a holding's quantity and cost basis from its purchase lots. */
    @Transactional
    public void recalcFromLots(Long accountId, Long securityId) {
        List<HoldingLot> lots = lotRepo.findByAccountIdAndSecurityIdOrderByPurchaseDateAsc(accountId, securityId);
        holdingRepo.findByAccountIdAndSecurityId(accountId, securityId).ifPresent(h -> {
            BigDecimal quantity = lots.stream()
                    .map(HoldingLot::getQuantity)
                    .filter(Objects::nonNull)
                    .reduce(BigDecimal.ZERO, BigDecimal::add);
            h.setQuantity(quantity);
            // Effective cost per lot: user-entered total cost wins over qty × price.
            List<BigDecimal> lotCosts = lots.stream()
                    .map(HoldingLot::effectiveCost)
                    .filter(Objects::nonNull)
                    .toList();
            h.setCostBasis(lotCosts.isEmpty() ? null
                    : lotCosts.stream().reduce(BigDecimal.ZERO, BigDecimal::add));
            h.setUpdatedAt(Instant.now());
            holdingRepo.save(h);
        });
    }

    /** Ownership-checked holding (any source) — used by the lot editor. */
    private Holding requireOwnedHolding(Long userId, Long holdingId) {
        Holding holding = holdingRepo.findById(holdingId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Holding not found"));
        requireOwnedAccount(userId, holding.getAccountId());
        return holding;
    }

    private Account requireOwnedAccount(Long userId, Long accountId) {
        return accountRepo.findByIdAndUserId(accountId, userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Account not found"));
    }

    private boolean isManualAccount(Long accountId) {
        return accountRepo.findById(accountId)
                .map(a -> "MANUAL".equals(a.getSource()))
                .orElse(false);
    }

    private void requireManualAccount(Long userId, Long accountId) {
        Account account = accountRepo.findByIdAndUserId(accountId, userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Account not found"));
        if (!"MANUAL".equals(account.getSource())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Only manual positions can be managed here (this one is Plaid-managed)");
        }
    }

    private static String displayName(Account a) {
        if (a.getNickname() != null && !a.getNickname().isBlank()) return a.getNickname();
        if (a.getOfficialName() != null && !a.getOfficialName().isBlank()) return a.getOfficialName();
        return a.getName();
    }
}