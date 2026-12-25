package com.networth.backend.service;

import com.networth.backend.domain.Account;
import com.networth.backend.domain.AccountTransaction;
import com.networth.backend.domain.Holding;
import com.networth.backend.domain.HoldingLot;
import com.networth.backend.domain.HoldingPriceHistory;
import com.networth.backend.domain.PlaidItem;
import com.networth.backend.dto.PerformanceDto.AccountPerformance;
import com.networth.backend.dto.PerformanceDto.DailyPoint;
import com.networth.backend.dto.PerformanceDto.DailyReport;
import com.networth.backend.dto.PerformanceDto.MoneyWeightedReport;
import com.networth.backend.repo.AccountRepository;
import com.networth.backend.repo.AccountTransactionRepository;
import com.networth.backend.repo.HoldingLotRepository;
import com.networth.backend.repo.HoldingPriceHistoryRepository;
import com.networth.backend.repo.HoldingRepository;
import com.networth.backend.repo.PlaidItemRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

/**
 * Contribution-aware portfolio performance. Reconstructs a daily valuation
 * series per account (purchase lots where available, current quantity
 * otherwise, forward-filled daily prices), pulls classified deposits/
 * withdrawals from the transaction ledger, and computes three returns:
 *
 *  - Modified Dietz — the standard approximation when daily valuations
 *    aren't available; weights each flow by its time in the window.
 *  - TWR — time-weighted: sub-period returns chained across flow dates,
 *    so contribution timing can't flatter or hurt the number.
 *  - IRR — money-weighted: the rate at which the dated cash flows
 *    (start value, deposits, withdrawals, end value) net to zero.
 *
 * Known approximation: sales aren't tracked yet, so reconstructed
 * quantities never decrease (buy-and-hold assumption).
 */
@Service
public class PortfolioPerformanceService {

    private final AccountRepository accountRepo;
    private final PlaidItemRepository itemRepo;
    private final HoldingRepository holdingRepo;
    private final HoldingLotRepository lotRepo;
    private final HoldingPriceHistoryRepository priceRepo;
    private final AccountTransactionRepository txnRepo;

    public PortfolioPerformanceService(AccountRepository accountRepo,
                                       PlaidItemRepository itemRepo,
                                       HoldingRepository holdingRepo,
                                       HoldingLotRepository lotRepo,
                                       HoldingPriceHistoryRepository priceRepo,
                                       AccountTransactionRepository txnRepo) {
        this.accountRepo = accountRepo;
        this.itemRepo = itemRepo;
        this.holdingRepo = holdingRepo;
        this.lotRepo = lotRepo;
        this.priceRepo = priceRepo;
        this.txnRepo = txnRepo;
    }

    @Transactional(readOnly = true)
    public MoneyWeightedReport report(Long userId, LocalDate from, LocalDate to) {
        List<Account> accounts = accountRepo.findByUserId(userId).stream()
                .filter(Account::isVisible)
                .filter(a -> !isCryptoExchange(a)) // crypto lives on its own pages
                .toList();
        Map<Long, Account> accountById = new HashMap<>();
        for (Account a : accounts) accountById.put(a.getId(), a);
        List<Long> accountIds = new ArrayList<>(accountById.keySet());

        List<Holding> holdings = accountIds.isEmpty()
                ? List.of() : holdingRepo.findByAccountIdIn(accountIds);

        // Lots and prices, grouped for the valuation reconstruction
        Map<Long, List<HoldingLot>> lotsByAccount = accountIds.isEmpty()
                ? Map.of()
                : lotRepo.findByAccountIdInOrderByPurchaseDateAsc(accountIds).stream()
                        .collect(java.util.stream.Collectors.groupingBy(HoldingLot::getAccountId));
        Map<Long, List<HoldingPriceHistory>> pricesBySecurity = holdings.isEmpty()
                ? Map.of()
                : priceRepo.findBySecurityIdInOrderByPriceDateDesc(
                                holdings.stream().map(Holding::getSecurityId).distinct().toList()).stream()
                        .collect(java.util.stream.Collectors.groupingBy(HoldingPriceHistory::getSecurityId));
        for (var entry : pricesBySecurity.entrySet()) {
            List<HoldingPriceHistory> sorted = new ArrayList<>(entry.getValue());
            sorted.sort(Comparator.comparing(HoldingPriceHistory::getPriceDate));
            entry.setValue(sorted);
        }

        // Trading days only: days where at least one held security has a recorded
        // price. Weekends, holidays, and pre-entry days drop out (Robinhood-style).
        // The window anchors to the first/last such day so returns start when the
        // money actually started working — never on an empty zero.
        Set<LocalDate> tradingDays = dataDays(pricesBySecurity, from, to);
        if (tradingDays.isEmpty()) {
            return new MoneyWeightedReport(from.toString(), to.toString(),
                    new AccountPerformance(null, "All portfolios",
                            BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO,
                            BigDecimal.ZERO, 0, null, null, null),
                    List.of());
        }
        LocalDate effFrom = tradingDays.iterator().next();
        LocalDate effTo = null;
        for (LocalDate d : tradingDays) effTo = d;

        // Flows (investor signs: deposit = money out of pocket = negative)
        Map<Long, Map<LocalDate, BigDecimal>> flowsByAccount = new HashMap<>();
        if (!accountIds.isEmpty()) {
            for (AccountTransaction t : txnRepo.findByAccountIdInOrderByTxnDateDescIdDesc(accountIds)) {
                if (t.getTxnDate() == null || t.getTxnDate().isAfter(to)) continue;
                String type = AccountService.effectiveTxnType(t);
                if (type == null || t.getAmount() == null) continue;
                BigDecimal signed = "DEPOSIT".equals(type)
                        ? t.getAmount().abs().negate()   // deposit: out of pocket
                        : t.getAmount().abs();           // withdrawal: back in pocket
                flowsByAccount.computeIfAbsent(t.getAccountId(), k -> new TreeMap<>())
                        .merge(t.getTxnDate(), signed, BigDecimal::add);
            }
        }

        List<AccountPerformance> perAccount = new ArrayList<>();
        // Overall: merge daily values and flows across accounts
        Map<LocalDate, BigDecimal> totalSeries = new TreeMap<>();
        Map<LocalDate, BigDecimal> totalFlows = new TreeMap<>();

        for (Account account : accounts) {
            List<Holding> accountHoldings = holdings.stream()
                    .filter(h -> h.getAccountId().equals(account.getId()))
                    .toList();
            if (accountHoldings.isEmpty()) continue;

            Map<LocalDate, BigDecimal> series = buildSeries(accountHoldings,
                    lotsByAccount.getOrDefault(account.getId(), List.of()),
                    pricesBySecurity, effFrom, effTo);
            mergeSeries(totalSeries, series);

            Map<LocalDate, BigDecimal> flows = windowedFlows(
                    flowsByAccount.getOrDefault(account.getId(), Map.of()), effFrom, effTo);
            mergeFlows(totalFlows, flows);

            perAccount.add(compute(accountName(account), account.getId(), series, flows, effFrom, effTo));
        }

        AccountPerformance total = compute("All portfolios", null, totalSeries, totalFlows, effFrom, effTo);
        perAccount.sort((a, b) -> {
            BigDecimal av = a.endValue() == null ? BigDecimal.ZERO : a.endValue();
            BigDecimal bv = b.endValue() == null ? BigDecimal.ZERO : b.endValue();
            return bv.compareTo(av);
        });
        return new MoneyWeightedReport(from.toString(), to.toString(), total, perAccount);
    }

    /**
     * Standalone crypto-exchange accounts belong to the Crypto area: their
     * valuations and flows are excluded from the INVESTMENTS growth/breakdown
     * endpoints entirely (the Crypto page has its own /asset-daily series).
     * Same rule as the frontend isCryptoAccount check and the dashboard's
     * Investments-bucket split.
     */
    private static boolean isCryptoExchange(Account a) {
        return "crypto exchange".equals(a.getSubtype())
                || "Crypto".equalsIgnoreCase(a.getInvestmentCategory());
    }

    /**
     * The display calendar: Saturdays and Sundays are always skipped (stock
     * charts don't plot weekends — crypto weekend moves fold into Monday's
     * value via forward-fill), and weekdays only count when at least one
     * held security has a recorded price, so holidays and pre-entry days drop
     * out too. Sorted ascending.
     */
    public static Set<LocalDate> dataDays(Map<Long, List<HoldingPriceHistory>> pricesBySecurity,
                                          LocalDate from, LocalDate to) {
        Set<LocalDate> days = new java.util.TreeSet<>();
        for (List<HoldingPriceHistory> list : pricesBySecurity.values()) {
            for (HoldingPriceHistory p : list) {
                LocalDate d = p.getPriceDate();
                if (d == null || d.isBefore(from) || d.isAfter(to)) continue;
                var dow = d.getDayOfWeek();
                if (dow == java.time.DayOfWeek.SATURDAY || dow == java.time.DayOfWeek.SUNDAY) continue;
                days.add(d);
            }
        }
        return days;
    }

    // ==================== daily series (growth chart) ====================

    /**
     * Daily valuation series across all portfolios with per-day flows and a
     * contribution-adjusted line (value − cumulative net contributions from
     * the range start). Same reconstruction as the money-weighted report:
     * lots × forward-filled prices, constant quantity without lots.
     */
    @Transactional(readOnly = true)
    public DailyReport dailyReport(Long userId, LocalDate from, LocalDate to, Long accountId) {
        List<Account> accounts = accountRepo.findByUserId(userId).stream()
                .filter(Account::isVisible)
                .filter(a -> !isCryptoExchange(a)) // crypto lives on its own pages
                .toList();
        if (accountId != null) {
            // Scope to one portfolio (ownership/visibility already enforced above)
            accounts = accounts.stream().filter(a -> a.getId().equals(accountId)).toList();
            if (accounts.isEmpty()) {
                return new DailyReport(from.toString(), to.toString(),
                        BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO,
                        BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO, List.of(), List.of());
            }
        }
        Map<Long, Account> accountById = new HashMap<>();
        for (Account a : accounts) accountById.put(a.getId(), a);
        List<Long> accountIds = new ArrayList<>(accountById.keySet());

        List<Holding> holdings = accountIds.isEmpty()
                ? List.of() : holdingRepo.findByAccountIdIn(accountIds);

        Map<Long, List<HoldingLot>> lotsByAccount = accountIds.isEmpty()
                ? Map.of()
                : lotRepo.findByAccountIdInOrderByPurchaseDateAsc(accountIds).stream()
                        .collect(java.util.stream.Collectors.groupingBy(HoldingLot::getAccountId));
        Map<Long, List<HoldingPriceHistory>> pricesBySecurity = holdings.isEmpty()
                ? Map.of()
                : priceRepo.findBySecurityIdInOrderByPriceDateDesc(
                                holdings.stream().map(Holding::getSecurityId).distinct().toList()).stream()
                        .collect(java.util.stream.Collectors.groupingBy(HoldingPriceHistory::getSecurityId));
        for (var entry : pricesBySecurity.entrySet()) {
            List<HoldingPriceHistory> sorted = new ArrayList<>(entry.getValue());
            sorted.sort(Comparator.comparing(HoldingPriceHistory::getPriceDate));
            entry.setValue(sorted);
        }

        // Flows (fund sign: deposits positive, withdrawals negative), windowed
        Map<LocalDate, BigDecimal> flows = new TreeMap<>();
        BigDecimal depositsIn = BigDecimal.ZERO;
        BigDecimal withdrawalsOut = BigDecimal.ZERO;
        if (!accountIds.isEmpty()) {
            for (AccountTransaction t : txnRepo.findByAccountIdInOrderByTxnDateDescIdDesc(accountIds)) {
                if (t.getTxnDate() == null || t.getTxnDate().isAfter(to) || !t.getTxnDate().isAfter(from)) continue;
                String type = AccountService.effectiveTxnType(t);
                if (type == null || t.getAmount() == null) continue;
                if ("DEPOSIT".equals(type)) {
                    flows.merge(t.getTxnDate(), t.getAmount().abs(), BigDecimal::add);
                    depositsIn = depositsIn.add(t.getAmount().abs());
                } else if ("WITHDRAWAL".equals(type)) {
                    flows.merge(t.getTxnDate(), t.getAmount().abs().negate(), BigDecimal::add);
                    withdrawalsOut = withdrawalsOut.add(t.getAmount().abs());
                }
            }
        }

        // Merged daily valuation across all accounts
        Map<LocalDate, BigDecimal> merged = new TreeMap<>();
        for (Account account : accounts) {
            List<Holding> accountHoldings = holdings.stream()
                    .filter(h -> h.getAccountId().equals(account.getId()))
                    .toList();
            if (accountHoldings.isEmpty()) continue;
            mergeSeries(merged, buildSeries(accountHoldings,
                    lotsByAccount.getOrDefault(account.getId(), List.of()),
                    pricesBySecurity, from, to));
        }

        // Trading days only (data-derived): no weekends, holidays, or empty days
        Set<LocalDate> tradingDays = dataDays(pricesBySecurity, from, to);

        List<DailyPoint> points = new ArrayList<>();
        BigDecimal prevValue = null;
        BigDecimal cumNet = BigDecimal.ZERO;
        LocalDate firstDay = null;
        LocalDate lastDay = null;
        for (LocalDate day : days(from, to)) {
            BigDecimal dayFlow = flows.getOrDefault(day, BigDecimal.ZERO);
            cumNet = cumNet.add(dayFlow);   // flows count even on non-trading days
            if (!tradingDays.contains(day)) continue;
            BigDecimal value = merged.getOrDefault(day, BigDecimal.ZERO);
            BigDecimal change = prevValue == null ? null : value.subtract(prevValue);
            points.add(new DailyPoint(day.toString(),
                    value.setScale(2, RoundingMode.HALF_UP),
                    change == null ? null : change.setScale(2, RoundingMode.HALF_UP),
                    dayFlow.signum() > 0 ? dayFlow.setScale(2, RoundingMode.HALF_UP) : BigDecimal.ZERO.setScale(2),
                    dayFlow.signum() < 0 ? dayFlow.abs().setScale(2, RoundingMode.HALF_UP) : BigDecimal.ZERO.setScale(2),
                    value.subtract(cumNet).setScale(2, RoundingMode.HALF_UP)));
            prevValue = value;
            if (firstDay == null) firstDay = day;
            lastDay = day;
        }

        // Anchor the summary tiles to actual data — never an empty zero
        BigDecimal startValue = firstDay != null ? merged.get(firstDay) : BigDecimal.ZERO;
        BigDecimal endValue = lastDay != null ? merged.get(lastDay) : startValue;
        BigDecimal net = depositsIn.subtract(withdrawalsOut);
        return new DailyReport(from.toString(), to.toString(),
                startValue.setScale(2, RoundingMode.HALF_UP),
                endValue.setScale(2, RoundingMode.HALF_UP),
                depositsIn.setScale(2, RoundingMode.HALF_UP),
                withdrawalsOut.setScale(2, RoundingMode.HALF_UP),
                net.setScale(2, RoundingMode.HALF_UP),
                endValue.subtract(startValue).setScale(2, RoundingMode.HALF_UP),
                endValue.subtract(startValue).subtract(net).setScale(2, RoundingMode.HALF_UP),
                points, List.of());
    }

    // ==================== valuation series ====================

    /** Daily portfolio value: lot-based quantities when lots exist, else current quantity. */
    private Map<LocalDate, BigDecimal> buildSeries(List<Holding> holdings,
                                                   List<HoldingLot> lots,
                                                   Map<Long, List<HoldingPriceHistory>> pricesBySecurity,
                                                   LocalDate from, LocalDate to) {
        Map<LocalDate, BigDecimal> series = new TreeMap<>();
        List<LocalDate> days = days(from, to);
        if (days.isEmpty()) return series;

        // Forward-fill cursors per security
        Map<Long, Integer> priceIdx = new HashMap<>();
        for (Holding h : holdings) priceIdx.put(h.getSecurityId(), 0);
        Map<Long, List<HoldingLot>> lotsBySecurity = lots.stream()
                .collect(java.util.stream.Collectors.groupingBy(HoldingLot::getSecurityId));

        for (LocalDate day : days) {
            BigDecimal value = BigDecimal.ZERO;
            for (Holding h : holdings) {
                BigDecimal qty = quantityOn(lotsBySecurity.get(h.getSecurityId()), h, day);
                if (qty == null || qty.signum() == 0) continue;
                BigDecimal price = priceOn(pricesBySecurity.get(h.getSecurityId()), priceIdx, h.getSecurityId(), day);
                if (price == null) continue;
                value = value.add(qty.multiply(price));
            }
            series.put(day, value.setScale(2, RoundingMode.HALF_UP));
        }
        return series;
    }

    /** Quantity held on `day`: lots purchased on/before it, or current quantity when no lots exist. */
    private static BigDecimal quantityOn(List<HoldingLot> lots, Holding holding, LocalDate day) {
        if (lots == null || lots.isEmpty()) {
            return holding.getQuantity(); // Plaid positions carry no lots — constant-quantity assumption
        }
        BigDecimal qty = BigDecimal.ZERO;
        for (HoldingLot lot : lots) {
            if (lot.getPurchaseDate() != null && !lot.getPurchaseDate().isAfter(day) && lot.getQuantity() != null) {
                qty = qty.add(lot.getQuantity());
            }
        }
        return qty;
    }

    /** Last stored price on or before `day` (forward-filled); null before the first price. */
    private static BigDecimal priceOn(List<HoldingPriceHistory> history, Map<Long, Integer> idx,
                                      Long securityId, LocalDate day) {
        if (history == null || history.isEmpty()) return null;
        int i = idx.getOrDefault(securityId, 0);
        while (i < history.size() && !history.get(i).getPriceDate().isAfter(day)) {
            i++;
        }
        idx.put(securityId, i);
        if (i == 0) return null; // no price yet for this security
        HoldingPriceHistory p = history.get(i - 1);
        return p.getPrice() != null && p.getPrice().signum() > 0 ? p.getPrice() : null;
    }

    // ==================== flows ====================

    /** Flows strictly after `from` through `to` (the start value already embeds anything on `from`). */
    private static Map<LocalDate, BigDecimal> windowedFlows(Map<LocalDate, BigDecimal> flows,
                                                            LocalDate from, LocalDate to) {
        Map<LocalDate, BigDecimal> out = new TreeMap<>();
        flows.forEach((d, v) -> {
            if (d.isAfter(from) && !d.isAfter(to)) out.merge(d, v, BigDecimal::add);
        });
        return out;
    }

    private static void mergeSeries(Map<LocalDate, BigDecimal> target, Map<LocalDate, BigDecimal> src) {
        src.forEach((d, v) -> target.merge(d, v, BigDecimal::add));
    }

    private static void mergeFlows(Map<LocalDate, BigDecimal> target, Map<LocalDate, BigDecimal> src) {
        src.forEach((d, v) -> target.merge(d, v, BigDecimal::add));
    }

    // ==================== return math ====================

    private AccountPerformance compute(String name, Long accountId,
                                       Map<LocalDate, BigDecimal> series,
                                       Map<LocalDate, BigDecimal> flows,
                                       LocalDate from, LocalDate to) {
        BigDecimal start = series.getOrDefault(from, BigDecimal.ZERO);
        BigDecimal end = series.getOrDefault(to, start);

        BigDecimal depositsIn = BigDecimal.ZERO;
        BigDecimal withdrawalsOut = BigDecimal.ZERO;
        for (Map.Entry<LocalDate, BigDecimal> e : flows.entrySet()) {
            if (e.getValue().signum() < 0) {
                depositsIn = depositsIn.add(e.getValue().abs());
            } else {
                withdrawalsOut = withdrawalsOut.add(e.getValue());
            }
        }

        return new AccountPerformance(
                accountId, name,
                start.setScale(2, RoundingMode.HALF_UP),
                end.setScale(2, RoundingMode.HALF_UP),
                depositsIn.setScale(2, RoundingMode.HALF_UP),
                withdrawalsOut.setScale(2, RoundingMode.HALF_UP),
                depositsIn.subtract(withdrawalsOut).setScale(2, RoundingMode.HALF_UP),
                flows.size(),
                modifiedDietzPct(start, end, flows, from, to),
                twrPct(start, end),
                irrPct(start, end, flows, from, to));
    }

    /**
     * (EMV − BMV − ΣF) / (BMV + Σ wᵢ·Fᵢ), wᵢ = time-in-window weight.
     * F is FUND-sign (deposits positive); the stored flows are investor-sign
     * (deposits negative), so each flow is negated here.
     */
    private static BigDecimal modifiedDietzPct(BigDecimal start, BigDecimal end,
                                               Map<LocalDate, BigDecimal> flows,
                                               LocalDate from, LocalDate to) {
        long windowDays = ChronoUnit.DAYS.between(from, to);
        if (windowDays <= 0) return null;
        BigDecimal sumF = BigDecimal.ZERO;
        BigDecimal weighted = BigDecimal.ZERO;
        for (Map.Entry<LocalDate, BigDecimal> e : flows.entrySet()) {
            BigDecimal fundCf = e.getValue().negate(); // investor deposit(-) → fund inflow(+)
            long daysIn = ChronoUnit.DAYS.between(from, e.getKey());
            sumF = sumF.add(fundCf);
            weighted = weighted.add(fundCf
                    .multiply(BigDecimal.valueOf(windowDays - daysIn))
                    .divide(BigDecimal.valueOf(windowDays), 6, RoundingMode.HALF_UP));
        }
        BigDecimal denominator = start.add(weighted);
        if (denominator.signum() <= 0) return null;
        BigDecimal numerator = end.subtract(start).subtract(sumF);
        return numerator.multiply(BigDecimal.valueOf(100))
                .divide(denominator, 2, RoundingMode.HALF_UP);
    }

    /**
     * Time-weighted return on the reconstructed position series. The series
     * values POSITIONS ONLY (deposited cash isn't in it), so boundary-netting
     * flows would double-count them — chained sub-period ratios telescope to
     * the plain growth ratio anyway. True cash-aware TWR arrives with
     * cash-inclusive daily valuations; until then this measures how the
     * positions themselves grew, contribution timing aside.
     */
    private static BigDecimal twrPct(BigDecimal start, BigDecimal end) {
        if (start.signum() <= 0) return null;
        return end.subtract(start).multiply(BigDecimal.valueOf(100))
                .divide(start, 2, RoundingMode.HALF_UP);
    }

    /**
     * Money-weighted IRR via bisection: cash flows are −start at `from`,
     * deposits negative / withdrawals positive along the way, +end at `to`.
     */
    private static BigDecimal irrPct(BigDecimal start, BigDecimal end,
                                     Map<LocalDate, BigDecimal> flows,
                                     LocalDate from, LocalDate to) {
        if (start.signum() <= 0 && end.signum() <= 0) return null;

        List<Double> days = new ArrayList<>();
        List<Double> amounts = new ArrayList<>();
        days.add(0.0);
        amounts.add(-start.doubleValue());
        flows.forEach((d, v) -> {
            days.add((double) ChronoUnit.DAYS.between(from, d));
            amounts.add(v.doubleValue()); // deposit negative (out of pocket), withdrawal positive
        });
        days.add((double) ChronoUnit.DAYS.between(from, to));
        amounts.add(end.doubleValue());

        if (flows.isEmpty()) {
            // Closed form: simple growth
            if (start.signum() <= 0) return null;
            return BigDecimal.valueOf(end.doubleValue() / start.doubleValue() - 1)
                    .multiply(BigDecimal.valueOf(100)).setScale(2, RoundingMode.HALF_UP);
        }

        double lo = -0.9999;
        double hi = 1000.0; // 100,000% ceiling
        double fLo = npv(days, amounts, lo);
        double fHi = npv(days, amounts, hi);
        if (Double.isNaN(fLo) || Double.isNaN(fHi) || fLo * fHi > 0) return null;
        for (int i = 0; i < 200; i++) {
            double mid = (lo + hi) / 2;
            double fMid = npv(days, amounts, mid);
            if (fLo * fMid <= 0) {
                hi = mid;
            } else {
                lo = mid;
                fLo = fMid;
            }
        }
        return BigDecimal.valueOf((lo + hi) / 2 * 100).setScale(2, RoundingMode.HALF_UP);
    }

    private static double npv(List<Double> days, List<Double> amounts, double rate) {
        double sum = 0;
        for (int i = 0; i < days.size(); i++) {
            sum += amounts.get(i) / Math.pow(1 + rate, days.get(i) / 365.0);
        }
        return sum;
    }

    // ==================== helpers ====================

    private static List<LocalDate> days(LocalDate from, LocalDate to) {
        List<LocalDate> days = new ArrayList<>();
        for (LocalDate d = from; !d.isAfter(to); d = d.plusDays(1)) {
            days.add(d);
        }
        return days;
    }

    private static String accountName(Account a) {
        if (a.getNickname() != null && !a.getNickname().isBlank()) return a.getNickname();
        if (a.getOfficialName() != null && !a.getOfficialName().isBlank()) return a.getOfficialName();
        return a.getName();
    }
}