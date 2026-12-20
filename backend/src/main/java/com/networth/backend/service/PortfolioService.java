package com.networth.backend.service;

import com.networth.backend.domain.Account;
import com.networth.backend.domain.Holding;
import com.networth.backend.domain.HoldingLot;
import com.networth.backend.domain.HoldingPriceHistory;
import com.networth.backend.domain.Security;
import com.networth.backend.dto.PortfolioDto.AddHoldingRequest;
import com.networth.backend.dto.PortfolioDto.CreateRequest;
import com.networth.backend.dto.PortfolioDto.PortfolioView;
import com.networth.backend.dto.PortfolioDto.UpdateHoldingRequest;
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
import java.util.List;
import java.util.UUID;

/**
 * Manual (non-Plaid) portfolios: create them, manage positions, and let the
 * daily price/import machinery track them like any Plaid investment account.
 */
@Service
public class PortfolioService {

    private final AccountRepository accountRepo;
    private final SecurityRepository securityRepo;
    private final HoldingRepository holdingRepo;
    private final HoldingPriceHistoryRepository historyRepo;
    private final HoldingLotRepository lotRepo;
    private final HoldingService holdingService;

    public PortfolioService(AccountRepository accountRepo,
                            SecurityRepository securityRepo,
                            HoldingRepository holdingRepo,
                            HoldingPriceHistoryRepository historyRepo,
                            HoldingLotRepository lotRepo,
                            HoldingService holdingService) {
        this.accountRepo = accountRepo;
        this.securityRepo = securityRepo;
        this.holdingRepo = holdingRepo;
        this.historyRepo = historyRepo;
        this.lotRepo = lotRepo;
        this.holdingService = holdingService;
    }

    public List<PortfolioView> listManual(Long userId) {
        // Management page: list ALL of this user's manual portfolios, including
        // ones hidden from the dashboard/holdings via the Tracking page.
        return accountRepo.findByUserIdAndSource(userId, "MANUAL").stream()
                .sorted(java.util.Comparator.comparing(Account::getId))
                .map(this::toView)
                .toList();
    }

    @Transactional
    public PortfolioView create(Long userId, CreateRequest request) {
        Account account = new Account();
        account.setUserId(userId);
        account.setPlaidAccountId("MANUAL-" + UUID.randomUUID());
        account.setName(request.name().trim());
        account.setOfficialName(request.name().trim() + " (manual)");
        account.setAccountType("investment");
        account.setSubtype("brokerage");
        account.setCurrency("USD");
        account.setSource("MANUAL");
        account.setAccountGroup("Investments");
        account.setInvestmentCategory(request.investmentCategory() != null
                && !request.investmentCategory().isBlank()
                ? request.investmentCategory().trim()
                : "Brokerage (Taxable)");
        account.setCurrentBalance(BigDecimal.ZERO);
        account.setUpdatedAt(Instant.now());
        return toView(accountRepo.save(account));
    }

    @Transactional
    public void delete(Long userId, Long accountId) {
        Account account = requireManual(userId, accountId);
        accountRepo.delete(account); // holdings + transactions cascade
    }

    @Transactional
    public PortfolioView addHolding(Long userId, Long accountId, AddHoldingRequest request) {
        Account account = requireManual(userId, accountId);
        String symbol = request.symbol().trim().toUpperCase();
        if (request.purchaseDate() != null && request.saleDate() != null
                && request.purchaseDate().isAfter(request.saleDate())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Purchase date must be on or before sale date");
        }

        Security security = securityRepo.findBySymbolIgnoreCase(symbol).orElseGet(() -> {
            Security ns = new Security();
            ns.setSecurityId("MAN-" + symbol);
            ns.setSymbol(symbol);
            ns.setName(request.name() != null && !request.name().isBlank() ? request.name().trim() : symbol);
            ns.setSecurityType("eq");
            return securityRepo.save(ns);
        });

        Holding holding = holdingRepo.findByAccountIdAndSecurityId(account.getId(), security.getId())
                .orElseGet(() -> {
                    Holding nh = new Holding();
                    nh.setAccountId(account.getId());
                    nh.setSecurityId(security.getId());
                    return nh;
                });
        // Record this as a purchase lot; the holding's quantity and cost
        // basis are aggregated from all of the symbol's lots.
        BigDecimal quantity = BigDecimal.valueOf(request.quantity());
        BigDecimal pricePerShare = request.price() != null
                ? BigDecimal.valueOf(request.price())
                : request.costBasis() != null
                        ? BigDecimal.valueOf(request.costBasis()).divide(quantity, 6, RoundingMode.HALF_UP)
                        : null;
        HoldingLot lot = new HoldingLot();
        lot.setAccountId(account.getId());
        lot.setSecurityId(security.getId());
        lot.setPurchaseDate(request.purchaseDate() != null ? request.purchaseDate() : LocalDate.now());
        lot.setQuantity(quantity);
        lot.setPricePerShare(pricePerShare);
        lot.setCreatedAt(Instant.now());
        lotRepo.save(lot);

        applyPrice(holding, request.price());
        // Only overwrite reference dates when provided (re-adding keeps them)
        if (request.purchaseDate() != null) {
            holding.setPurchaseDate(request.purchaseDate());
        }
        if (request.saleDate() != null) {
            holding.setSaleDate(request.saleDate());
        }
        holdingRepo.save(holding);
        holdingService.recalcFromLots(account.getId(), security.getId());

        recalcBalance(account);
        return toView(accountRepo.findById(account.getId()).orElseThrow());
    }

    @Transactional
    public PortfolioView updateHolding(Long userId, Long holdingId, UpdateHoldingRequest request) {
        Holding holding = holdingRepo.findById(holdingId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Holding not found"));
        Account account = requireManual(userId, holding.getAccountId());

        if (request.symbol() != null && !request.symbol().isBlank()) {
            changeSymbol(account, holding, request.symbol());
        }

        if (request.quantity() != null) {
            if (request.quantity() <= 0) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Quantity must be positive");
            }
            holding.setQuantity(BigDecimal.valueOf(request.quantity()));
        }
        if (request.costBasis() != null) {
            holding.setCostBasis(BigDecimal.valueOf(request.costBasis()));
        }
        if (request.price() != null) {
            applyPrice(holding, request.price());
        }
        holdingRepo.save(holding);

        recalcBalance(account);
        return toView(account);
    }

    /**
     * Re-point a manual position (and all its purchase lots) at another
     * symbol, creating the security if needed. Quantity/cost basis carry over.
     */
    private void changeSymbol(Account account, Holding holding, String newSymbol) {
        String symbol = newSymbol.trim().toUpperCase();
        Security current = securityRepo.findById(holding.getSecurityId()).orElse(null);
        if (current == null || symbol.equalsIgnoreCase(current.getSymbol())) return;

        Security target = securityRepo.findBySymbolIgnoreCase(symbol).orElseGet(() -> {
            Security ns = new Security();
            ns.setSecurityId("MAN-" + symbol);
            ns.setSymbol(symbol);
            ns.setName(symbol);
            ns.setSecurityType("eq");
            return securityRepo.save(ns);
        });
        if (holdingRepo.findByAccountIdAndSecurityId(account.getId(), target.getId()).isPresent()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "This portfolio already has a position in " + symbol);
        }

        Long oldSecurityId = holding.getSecurityId();
        holding.setSecurityId(target.getId());
        holdingRepo.save(holding);
        for (HoldingLot lot : lotRepo.findByAccountIdAndSecurityIdOrderByPurchaseDateAsc(
                account.getId(), oldSecurityId)) {
            lot.setSecurityId(target.getId());
            lotRepo.save(lot);
        }
    }

    @Transactional
    public void deleteHolding(Long userId, Long holdingId) {
        Holding holding = holdingRepo.findById(holdingId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Holding not found"));
        Account account = requireManual(userId, holding.getAccountId());
        lotRepo.deleteByAccountIdAndSecurityId(account.getId(), holding.getSecurityId());
        holdingRepo.delete(holding);
        recalcBalance(account);
    }

    // ==================== helpers ====================

    private void applyPrice(Holding holding, Double price) {
        if (price == null) return;
        BigDecimal value = BigDecimal.valueOf(price);
        holding.setPrice(value);
        holding.setPriceAsOf(LocalDate.now());
        holding.setUpdatedAt(Instant.now());
        HoldingPriceHistory php = historyRepo
                .findBySecurityIdAndPriceDate(holding.getSecurityId(), LocalDate.now())
                .orElseGet(() -> {
                    HoldingPriceHistory np = new HoldingPriceHistory();
                    np.setSecurityId(holding.getSecurityId());
                    np.setPriceDate(LocalDate.now());
                    return np;
                });
        php.setPrice(value);
        historyRepo.save(php);
    }

    private void recalcBalance(Account account) {
        BigDecimal total = holdingRepo.findByAccountIdIn(List.of(account.getId())).stream()
                .map(h -> h.getQuantity() != null && h.getPrice() != null
                        ? h.getQuantity().multiply(h.getPrice())
                        : BigDecimal.ZERO)
                .reduce(BigDecimal.ZERO, BigDecimal::add)
                .setScale(2, RoundingMode.HALF_UP);
        account.setCurrentBalance(total);
        account.setUpdatedAt(Instant.now());
        accountRepo.save(account);
    }

    private PortfolioView toView(Account account) {
        List<Holding> holdings = holdingRepo.findByAccountIdIn(List.of(account.getId()));
        BigDecimal value = holdings.stream()
                .map(h -> h.getQuantity() != null && h.getPrice() != null
                        ? h.getQuantity().multiply(h.getPrice())
                        : BigDecimal.ZERO)
                .reduce(BigDecimal.ZERO, BigDecimal::add)
                // True value includes any editable cash held in the account
                .add(account.getCashBalance() != null ? account.getCashBalance() : BigDecimal.ZERO)
                .setScale(2, RoundingMode.HALF_UP);
        return new PortfolioView(
                account.getId(),
                account.getName(),
                account.getNickname(),
                account.getInvestmentCategory(),
                holdings.size(),
                value,
                account.getCashBalance(),
                account.isVisible());
    }

    private Account requireManual(Long userId, Long accountId) {
        Account account = accountRepo.findByIdAndUserId(accountId, userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Portfolio not found"));
        if (!"MANUAL".equals(account.getSource())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Only manual portfolios can be edited here (this one is Plaid-managed)");
        }
        return account;
    }
}