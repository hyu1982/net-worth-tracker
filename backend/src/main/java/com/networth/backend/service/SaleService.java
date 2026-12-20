package com.networth.backend.service;

import com.networth.backend.domain.Account;
import com.networth.backend.domain.Holding;
import com.networth.backend.domain.HoldingLot;
import com.networth.backend.domain.HoldingSale;
import com.networth.backend.domain.HoldingSaleLot;
import com.networth.backend.domain.Security;
import com.networth.backend.dto.SaleDto.RecordSaleRequest;
import com.networth.backend.dto.SaleDto.SaleView;
import com.networth.backend.repo.AccountRepository;
import com.networth.backend.repo.HoldingLotRepository;
import com.networth.backend.repo.HoldingRepository;
import com.networth.backend.repo.HoldingSaleLotRepository;
import com.networth.backend.repo.HoldingSaleRepository;
import com.networth.backend.repo.SecurityRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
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
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * Sale tracking with FIFO/LIFO lot matching for realized gain/loss.
 *
 * A sale is an EVENT: it never mutates purchase lots. Instead each sale
 * records which lots (and how many shares of each) it consumed — matched
 * FIFO (oldest purchase first, the default) or LIFO (newest first). The
 * original purchase history therefore stays intact and accurate, while the
 * remaining-held per lot is lot.quantity - allocations. Deleting a sale
 * releases its allocations.
 *
 * Cost-basis honesty: shares matched to lots WITHOUT a known price contribute
 * no cost, and the sale's realized P&L is then left null (proceeds may still
 * be recorded) rather than guessed.
 */
@Service
public class SaleService {

    private static final Logger log = LoggerFactory.getLogger(SaleService.class);
    private static final BigDecimal EPS = new BigDecimal("0.000001");

    private final HoldingSaleRepository saleRepo;
    private final HoldingSaleLotRepository saleLotRepo;
    private final HoldingRepository holdingRepo;
    private final HoldingLotRepository lotRepo;
    private final AccountRepository accountRepo;
    private final SecurityRepository securityRepo;

    public SaleService(HoldingSaleRepository saleRepo,
                       HoldingSaleLotRepository saleLotRepo,
                       HoldingRepository holdingRepo,
                       HoldingLotRepository lotRepo,
                       AccountRepository accountRepo,
                       SecurityRepository securityRepo) {
        this.saleRepo = saleRepo;
        this.saleLotRepo = saleLotRepo;
        this.holdingRepo = holdingRepo;
        this.lotRepo = lotRepo;
        this.accountRepo = accountRepo;
        this.securityRepo = securityRepo;
    }

    /**
     * Record a sale. Validates the user owns the position and that the sale
     * doesn't exceed what's still held (position quantity minus previously
     * recorded sales), then matches the shares against purchase lots FIFO/LIFO.
     */
    @Transactional
    public SaleView recordSale(Long userId, Long holdingId, RecordSaleRequest request) {
        Holding holding = holdingRepo.findById(holdingId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Holding not found"));
        Account account = accountRepo.findByIdAndUserId(holding.getAccountId(), userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Account not found"));

        if (request.quantity() == null || request.quantity() <= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Quantity must be positive");
        }
        BigDecimal qty = BigDecimal.valueOf(request.quantity());

        // Over-sell guard: position quantity minus everything already sold
        List<HoldingSale> past = saleRepo.findByAccountIdIn(List.of(account.getId())).stream()
                .filter(s -> s.getSecurityId().equals(holding.getSecurityId()))
                .toList();
        BigDecimal alreadySold = past.stream()
                .map(HoldingSale::getQuantity)
                .filter(java.util.Objects::nonNull)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal positionQty = holding.getQuantity() != null ? holding.getQuantity() : BigDecimal.ZERO;
        BigDecimal remaining = positionQty.subtract(alreadySold);
        if (qty.compareTo(remaining) > 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Only " + remaining.stripTrailingZeros().toPlainString() + " share(s) remain unsold");
        }

        // Lots in consumption order; available = lot quantity - prior allocations
        List<HoldingLot> lots = lotRepo
                .findByAccountIdAndSecurityIdOrderByPurchaseDateAsc(account.getId(), holding.getSecurityId());
        Map<Long, BigDecimal> allocatedByLot = new HashMap<>();
        if (!lots.isEmpty()) {
            List<Long> lotIds = lots.stream().map(HoldingLot::getId).toList();
            for (HoldingSaleLot alloc : saleLotRepo.findByLotIdIn(lotIds)) {
                allocatedByLot.merge(alloc.getLotId(), alloc.getQuantity(), BigDecimal::add);
            }
        }

        String method;
        BigDecimal toMatch = qty;
        BigDecimal cost = BigDecimal.ZERO;
        boolean costUnknown = false;
        List<HoldingSaleLot> allocations = new ArrayList<>();

        if (request.lotId() != null) {
            // TARGETED sale: consume exactly the purchase the user clicked —
            // partial allowed. This is how "I sold part of what I bought on
            // date X" gets recorded, independent of FIFO/LIFO ordering.
            HoldingLot lot = lots.stream()
                    .filter(l -> l.getId().equals(request.lotId()))
                    .findFirst()
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST,
                            "That purchase does not belong to this position"));
            BigDecimal lotQty = lot.getQuantity() != null ? lot.getQuantity() : BigDecimal.ZERO;
            BigDecimal available = lotQty.subtract(allocatedByLot.getOrDefault(lot.getId(), BigDecimal.ZERO));
            if (qty.compareTo(available) > 0) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Only " + available.stripTrailingZeros().toPlainString()
                                + " share(s) remain in that purchase");
            }
            method = "LOT";
            HoldingSaleLot alloc = new HoldingSaleLot();
            alloc.setLotId(lot.getId());
            alloc.setQuantity(qty);
            // Effective per-share cost: user-entered lot total cost (prorated)
            // wins over the stored price/share.
            BigDecimal effPps = lot.effectiveCostPerShare();
            if (effPps != null) {
                BigDecimal lotCost = qty.multiply(effPps).setScale(2, RoundingMode.HALF_UP);
                alloc.setCostBasis(lotCost);
                cost = lotCost;
            } else {
                costUnknown = true;
            }
            allocations.add(alloc);
        } else {
            method = "LIFO".equalsIgnoreCase(request.method() != null ? request.method().trim() : "")
                    ? "LIFO" : "FIFO";
            List<HoldingLot> ordered = new ArrayList<>(lots);
            ordered.sort(Comparator.comparing(HoldingLot::getPurchaseDate,
                    Comparator.nullsLast(Comparator.naturalOrder())));
            if ("LIFO".equals(method)) {
                java.util.Collections.reverse(ordered);
            }
            for (HoldingLot lot : ordered) {
                if (toMatch.signum() <= 0) break;
                BigDecimal lotQty = lot.getQuantity() != null ? lot.getQuantity() : BigDecimal.ZERO;
                BigDecimal available = lotQty.subtract(allocatedByLot.getOrDefault(lot.getId(), BigDecimal.ZERO));
                if (available.signum() <= 0) continue;
                BigDecimal take = available.min(toMatch);
                toMatch = toMatch.subtract(take);
                HoldingSaleLot alloc = new HoldingSaleLot();
                alloc.setLotId(lot.getId());
                alloc.setQuantity(take);
                // Effective per-share cost: user-entered lot total cost (prorated)
                // wins over the stored price/share.
                BigDecimal effPps = lot.effectiveCostPerShare();
                if (effPps != null) {
                    BigDecimal lotCost = take.multiply(effPps).setScale(2, RoundingMode.HALF_UP);
                    alloc.setCostBasis(lotCost);
                    cost = cost.add(lotCost);
                } else {
                    costUnknown = true; // shares with no known purchase cost
                }
                allocations.add(alloc);
            }
            // Shares beyond any recorded lot (position with no/short lot history):
            // proceeds may still be recorded, but the cost side is unknown.
            if (toMatch.signum() > 0) {
                costUnknown = true;
            }
        }

        HoldingSale sale = new HoldingSale();
        sale.setAccountId(account.getId());
        sale.setSecurityId(holding.getSecurityId());
        sale.setSaleDate(request.saleDate() != null ? request.saleDate() : LocalDate.now());
        sale.setQuantity(qty);
        if (request.pricePerShare() != null && request.pricePerShare() > 0) {
            sale.setPricePerShare(BigDecimal.valueOf(request.pricePerShare()));
        }
        // User-entered proceeds win over qty × price/share; the price-derived
        // proceeds remain the fallback when no total was given.
        if (request.proceeds() != null && request.proceeds() > 0) {
            sale.setProceeds(BigDecimal.valueOf(request.proceeds()).setScale(2, RoundingMode.HALF_UP));
        } else if (request.pricePerShare() != null && request.pricePerShare() > 0) {
            sale.setProceeds(qty.multiply(BigDecimal.valueOf(request.pricePerShare()))
                    .setScale(2, RoundingMode.HALF_UP));
        }
        if (!costUnknown && !allocations.isEmpty()) {
            sale.setCostBasis(cost.setScale(2, RoundingMode.HALF_UP));
            if (sale.getProceeds() != null) {
                sale.setRealizedPl(sale.getProceeds().subtract(sale.getCostBasis()));
            }
        }
        sale.setMethod(method);
        sale.setNote(request.note() != null && !request.note().isBlank()
                ? request.note().trim().substring(0, Math.min(255, request.note().trim().length())) : null);
        sale.setCreatedAt(Instant.now());
        saleRepo.save(sale);

        for (HoldingSaleLot alloc : allocations) {
            alloc.setSaleId(sale.getId());
            saleLotRepo.save(alloc);
        }

        log.info("Recorded {} sale: {} x {} of holding {} ({}, {} shares matched to lots)",
                sale.getMethod(), sale.getQuantity(), sale.getPricePerShare(), holdingId,
                account.getName(), allocations.stream().map(HoldingSaleLot::getQuantity)
                        .reduce(BigDecimal.ZERO, BigDecimal::add));
        return toView(sale, account, securityRepo.findById(holding.getSecurityId()).orElse(null), holding.getId());
    }

    /** All of the user's recorded sales, newest first (optionally date-bounded). */
    public List<SaleView> listSales(Long userId, LocalDate from, LocalDate to) {
        List<Account> accounts = accountRepo.findByUserId(userId);
        if (accounts.isEmpty()) return List.of();
        Map<Long, Account> accountById = accounts.stream()
                .collect(Collectors.toMap(Account::getId, Function.identity()));

        List<HoldingSale> sales = saleRepo.findByAccountIdIn(List.copyOf(accountById.keySet())).stream()
                .filter(s -> from == null || !s.getSaleDate().isBefore(from))
                .filter(s -> to == null || !s.getSaleDate().isAfter(to))
                .sorted(Comparator.comparing(HoldingSale::getSaleDate).reversed()
                        .thenComparing(HoldingSale::getId, Comparator.reverseOrder()))
                .toList();
        if (sales.isEmpty()) return List.of();

        Map<Long, Security> securityById = securityRepo
                .findAllById(sales.stream().map(HoldingSale::getSecurityId).distinct().toList()).stream()
                .collect(Collectors.toMap(Security::getId, Function.identity()));
        // holding id for linking back to the position (account+security -> holding)
        Map<String, Long> holdingKey = holdingRepo
                .findByAccountIdIn(List.copyOf(accountById.keySet())).stream()
                .collect(Collectors.toMap(h -> h.getAccountId() + ":" + h.getSecurityId(),
                        Holding::getId, (a, b) -> a));

        return sales.stream()
                .map(s -> toView(s, accountById.get(s.getAccountId()),
                        securityById.get(s.getSecurityId()),
                        holdingKey.get(s.getAccountId() + ":" + s.getSecurityId())))
                .toList();
    }

    @Transactional
    public void deleteSale(Long userId, Long saleId) {
        HoldingSale sale = saleRepo.findById(saleId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Sale not found"));
        accountRepo.findByIdAndUserId(sale.getAccountId(), userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Sale not found"));
        saleRepo.delete(sale); // allocations cascade
        log.info("Deleted sale {} for user {}", saleId, userId);
    }

    /** Sum of sold quantity per (accountId:securityId) — feeds holdings badges. */
    public Map<String, BigDecimal> soldByPosition(Set<Long> accountIds) {
        if (accountIds.isEmpty()) return Map.of();
        Map<String, BigDecimal> out = new HashMap<>();
        for (HoldingSale s : saleRepo.findByAccountIdIn(List.copyOf(accountIds))) {
            out.merge(s.getAccountId() + ":" + s.getSecurityId(), s.getQuantity(), BigDecimal::add);
        }
        return out;
    }

    /** Sum of sold quantity per lot id — feeds the per-lot "sold" display. */
    public Map<Long, BigDecimal> soldByLot(List<Long> lotIds) {
        if (lotIds == null || lotIds.isEmpty()) return Map.of();
        Map<Long, BigDecimal> out = new HashMap<>();
        for (HoldingSaleLot alloc : saleLotRepo.findByLotIdIn(lotIds)) {
            out.merge(alloc.getLotId(), alloc.getQuantity(), BigDecimal::add);
        }
        return out;
    }

    private SaleView toView(HoldingSale s, Account account, Security security, Long holdingId) {
        return new SaleView(
                s.getId(),
                holdingId,
                s.getSaleDate(),
                s.getQuantity(),
                s.getPricePerShare(),
                s.getProceeds(),
                s.getCostBasis(),
                s.getRealizedPl(),
                s.getMethod(),
                s.getNote(),
                s.getAccountId(),
                account != null ? (account.getNickname() != null && !account.getNickname().isBlank()
                        ? account.getNickname() : account.getName()) : null,
                account != null ? account.getInvestmentCategory() : null,
                security != null ? security.getSymbol() : null,
                security != null ? security.getName() : null);
    }
}