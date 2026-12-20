package com.networth.backend.service;

import com.networth.backend.domain.OptionTransaction;
import com.networth.backend.dto.OptionDto.AddOptionRequest;
import com.networth.backend.dto.OptionDto.OptionPositionView;
import com.networth.backend.dto.OptionDto.OptionReport;
import com.networth.backend.dto.OptionDto.OptionTxnView;
import com.networth.backend.repo.OptionTransactionRepository;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Options ledger: BUY/SELL lines for calls and puts, aggregated into open
 * positions with average-cost realized/unrealized P&L. Each contract covers
 * 100 shares; premiums are per share. Open positions are priced from the
 * market-data provider's option chains (last trade per contract).
 */
@Service
public class OptionService {

    private static final DateTimeFormatter OCC_DATE = DateTimeFormatter.ofPattern("yyMMdd");

    private final OptionTransactionRepository txnRepo;
    private final MarketDataProvider provider;

    public OptionService(OptionTransactionRepository txnRepo, MarketDataProvider provider) {
        this.txnRepo = txnRepo;
        this.provider = provider;
    }

    public OptionReport report(Long userId) {
        List<OptionTransaction> all = txnRepo.findByUserIdOrderByTradeDateDescIdDesc(userId);

        List<OptionTxnView> txns = new ArrayList<>();

        // Group by contract, process oldest-first for average-cost accounting
        Map<String, List<OptionTransaction>> byContract = new HashMap<>();
        for (OptionTransaction t : all) {
            byContract.computeIfAbsent(contractKey(t), k -> new ArrayList<>()).add(t);
        }

        Map<String, Map<String, Double>> chains = new HashMap<>(); // underlying|expiry -> OCC symbol -> price
        List<OptionPositionView> positions = new ArrayList<>();
        BigDecimal totalValue = BigDecimal.ZERO;
        BigDecimal totalUnrealized = BigDecimal.ZERO;
        BigDecimal totalRealized = BigDecimal.ZERO;

        for (List<OptionTransaction> group : byContract.values()) {
            group.sort(Comparator.comparing(OptionTransaction::getTradeDate)
                    .thenComparing(OptionTransaction::getId));
            Ledger state = new Ledger();
            for (OptionTransaction t : group) {
                BigDecimal before = state.realized;
                apply(t, state);
                // Realized P&L produced by this specific line (0 for pure opens)
                txns.add(toView(t, state.realized.subtract(before)));
            }
            totalRealized = totalRealized.add(state.realized);

            OptionTransaction first = group.get(0);
            boolean fullyClosed = state.longContracts == 0 && state.shortContracts == 0;
            if (fullyClosed && state.realized.signum() == 0) continue; // nothing left to show
            boolean expired = !fullyClosed && first.getExpiration().isBefore(LocalDate.now());
            Double price = null;
            if (!expired) {
                long expiryEpoch = first.getExpiration()
                        .atStartOfDay(java.time.ZoneOffset.UTC).toEpochSecond();
                Map<String, Double> chain = chains.computeIfAbsent(
                        first.getUnderlying() + "|" + expiryEpoch,
                        k -> provider.optionQuotes(first.getUnderlying(), expiryEpoch));
                price = chain.get(occSymbol(first));
            }

            boolean longSide = state.longContracts > 0;
            int contracts = longSide ? state.longContracts : state.shortContracts;
            double avg = longSide ? state.longAvg : state.shortAvg;
            BigDecimal avgCost = contracts > 0
                    ? BigDecimal.valueOf(avg).setScale(4, RoundingMode.HALF_UP) : null;
            BigDecimal cost = contracts > 0
                    ? BigDecimal.valueOf(avg * 100L * contracts).setScale(2, RoundingMode.HALF_UP) : null;

            BigDecimal value = null;
            BigDecimal unrealized = null;
            if (fullyClosed) {
                // position fully unwound — only the realized P&L remains
            } else if (expired) {
                value = BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
                // Expired: long worthlessness is a total loss; short expires as a win
                unrealized = longSide ? cost.negate() : cost;
            } else if (price != null) {
                double signed = longSide ? 1 : -1;
                value = BigDecimal.valueOf(signed * price * 100L * contracts)
                        .setScale(2, RoundingMode.HALF_UP);
                unrealized = BigDecimal
                        .valueOf(signed * (price - avg) * 100L * contracts)
                        .setScale(2, RoundingMode.HALF_UP);
            }

            if (value != null) totalValue = totalValue.add(value);
            if (unrealized != null) totalUnrealized = totalUnrealized.add(unrealized);

            positions.add(new OptionPositionView(
                    first.getUnderlying(), first.getOptionType(), first.getStrike(),
                    first.getExpiration().toString(),
                    longSide ? contracts : -contracts,
                    avgCost, price, expired, value, unrealized, cost,
                    state.realized.setScale(2, RoundingMode.HALF_UP)));
        }

        positions.sort(Comparator
                .comparing((OptionPositionView p) -> p.openContracts() == 0) // open first
                .thenComparing(OptionPositionView::underlying)
                .thenComparing(OptionPositionView::expiration)
                .thenComparing(OptionPositionView::strike));

        txns.sort(Comparator.comparing(OptionTxnView::tradeDate, Comparator.reverseOrder())
                .thenComparing(OptionTxnView::id, Comparator.reverseOrder()));

        return new OptionReport(positions, txns,
                totalValue.setScale(2, RoundingMode.HALF_UP),
                totalUnrealized.setScale(2, RoundingMode.HALF_UP),
                totalRealized.setScale(2, RoundingMode.HALF_UP));
    }

    @Transactional
    public OptionReport add(Long userId, AddOptionRequest request) {
        String type = request.optionType().trim().toUpperCase();
        String action = request.action().trim().toUpperCase();
        if (!type.equals("CALL") && !type.equals("PUT")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "optionType must be CALL or PUT");
        }
        if (!action.equals("BUY") && !action.equals("SELL")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "action must be BUY or SELL");
        }
        OptionTransaction t = new OptionTransaction();
        t.setUserId(userId);
        t.setUnderlying(request.underlying().trim().toUpperCase());
        t.setOptionType(type);
        t.setStrike(BigDecimal.valueOf(request.strike()));
        t.setExpiration(request.expiration());
        t.setAction(action);
        t.setContracts(request.contracts());
        t.setPremium(BigDecimal.valueOf(request.premium()));
        t.setTradeDate(request.tradeDate() != null ? request.tradeDate() : LocalDate.now());
        t.setDescription(request.description() != null && !request.description().isBlank()
                ? request.description().trim() : null);
        t.setCreatedAt(Instant.now());
        txnRepo.save(t);
        return report(userId);
    }

    @Transactional
    public void delete(Long userId, Long id) {
        OptionTransaction t = txnRepo.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Transaction not found"));
        if (t.getUserId() == null || !t.getUserId().equals(userId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Transaction not found");
        }
        txnRepo.delete(t);
    }

    // ==================== helpers ====================

    private static String contractKey(OptionTransaction t) {
        return t.getUnderlying() + "|" + t.getOptionType() + "|" + t.getStrike().stripTrailingZeros().toPlainString()
                + "|" + t.getExpiration();
    }

    /** OCC root symbol, e.g. AAPL261214C00270000. */
    private static String occSymbol(OptionTransaction t) {
        long strikeUnits = t.getStrike().movePointRight(3).longValue();
        return String.format("%s%s%s%08d",
                t.getUnderlying(), t.getExpiration().format(OCC_DATE),
                t.getOptionType().charAt(0), strikeUnits);
    }

    private static OptionTxnView toView(OptionTransaction t, BigDecimal realizedPL) {
        return new OptionTxnView(t.getId(), t.getUnderlying(), t.getOptionType(), t.getStrike(),
                t.getExpiration().toString(), t.getAction(), t.getContracts(), t.getPremium(),
                t.getTradeDate().toString(), t.getDescription(),
                realizedPL.setScale(2, RoundingMode.HALF_UP));
    }

    /** Average-cost ledger state for one contract (long and short sides). */
    private static final class Ledger {
        int longContracts = 0;
        double longAvg = 0;
        int shortContracts = 0;
        double shortAvg = 0;
        BigDecimal realized = BigDecimal.ZERO;
    }

    private static void apply(OptionTransaction t, Ledger s) {
        int c = t.getContracts();
        double p = t.getPremium().doubleValue();
        if ("BUY".equals(t.getAction())) {
            if (s.shortContracts > 0) { // buy to close shorts
                int closed = Math.min(c, s.shortContracts);
                s.realized = s.realized.add(
                        BigDecimal.valueOf((s.shortAvg - p) * 100L * closed));
                s.shortContracts -= closed;
                c -= closed;
                if (s.shortContracts == 0) s.shortAvg = 0;
            }
            if (c > 0) { // open/add longs
                s.longAvg = (s.longAvg * s.longContracts + p * c) / (double) (s.longContracts + c);
                s.longContracts += c;
            }
        } else { // SELL
            if (s.longContracts > 0) { // sell to close longs
                int closed = Math.min(c, s.longContracts);
                s.realized = s.realized.add(
                        BigDecimal.valueOf((p - s.longAvg) * 100L * closed));
                s.longContracts -= closed;
                c -= closed;
                if (s.longContracts == 0) s.longAvg = 0;
            }
            if (c > 0) { // open/add shorts
                s.shortAvg = (s.shortAvg * s.shortContracts + p * c) / (double) (s.shortContracts + c);
                s.shortContracts += c;
            }
        }
    }
}