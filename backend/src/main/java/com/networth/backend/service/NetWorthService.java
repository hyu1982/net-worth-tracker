package com.networth.backend.service;

import com.networth.backend.domain.Account;
import com.networth.backend.domain.AppUser;
import com.networth.backend.domain.NetWorthSnapshot;
import com.networth.backend.dto.AccountDto.AccountView;
import com.networth.backend.dto.NetWorthDto.Point;
import com.networth.backend.dto.NetWorthDto.Summary;
import com.networth.backend.repo.AccountRepository;
import com.networth.backend.repo.NetWorthSnapshotRepository;
import com.networth.backend.repo.PlaidItemRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Set;

@Service
public class NetWorthService {

    private static final Set<String> ASSET_TYPES = Set.of("depository", "investment", "broker");
    private static final Set<String> LIABILITY_TYPES = Set.of("credit", "loan", "student");

    private final AccountRepository accountRepo;
    private final PlaidItemRepository itemRepo;
    private final NetWorthSnapshotRepository snapshotRepo;
    private final RealEstateService realEstateService;
    private final OtherAssetService otherAssetService;
    private final LedgerService ledgerService;
    private final MetalService metalService;
    private final com.networth.backend.repo.AppUserRepository userRepo;

    public NetWorthService(AccountRepository accountRepo,
                           PlaidItemRepository itemRepo,
                           NetWorthSnapshotRepository snapshotRepo,
                           RealEstateService realEstateService,
                           OtherAssetService otherAssetService,
                           LedgerService ledgerService,
                           MetalService metalService,
                           com.networth.backend.repo.AppUserRepository userRepo) {
        this.accountRepo = accountRepo;
        this.itemRepo = itemRepo;
        this.snapshotRepo = snapshotRepo;
        this.realEstateService = realEstateService;
        this.otherAssetService = otherAssetService;
        this.ledgerService = ledgerService;
        this.metalService = metalService;
        this.userRepo = userRepo;
    }

    /** Record today's snapshot (total + investment net worth) for EVERY user.
     *  Called by the nightly 9 PM scheduler pass after the Plaid/price syncs so the
     *  dashboard history fills in without anyone visiting the page. Same
     *  per-user upsert as the visit-time path — idempotent. */
    @Transactional
    public int recordAllSnapshots() {
        int count = 0;
        for (AppUser user : userRepo.findAll()) {
            summary(user);
            count++;
        }
        return count;
    }

    /** Current totals; also upserts today's snapshot for the history chart. */
    @Transactional
    public Summary summary(AppUser user) {
        // All of this user's accounts (Plaid + manual); hidden ones are
        // excluded from totals (data kept).
        List<Account> accounts = accountRepo.findByUserId(user.getId()).stream()
                .filter(Account::isVisible)
                .toList();

        BigDecimal assets = accounts.stream()
                .filter(a -> ASSET_TYPES.contains(a.getAccountType()))
                .map(this::effectiveBalance)
                .filter(java.util.Objects::nonNull)
                .reduce(BigDecimal.ZERO, BigDecimal::add);

        // Precious metals count toward net worth at the current value of the
        // holdings (same figures the Metals page shows).
        BigDecimal metals = metalService.totalValueForNetWorth(user.getId());

        // Crypto-exchange accounts carry their own total on the Crypto page —
        // tracked separately so "investment net worth" can exclude them.
        BigDecimal crypto = accounts.stream()
                .filter(a -> "crypto exchange".equals(a.getSubtype())
                        || "Crypto".equalsIgnoreCase(a.getInvestmentCategory()))
                .map(this::effectiveBalance)
                .filter(java.util.Objects::nonNull)
                .reduce(BigDecimal.ZERO, BigDecimal::add);

        // Real estate equity (estimated value − mortgage) counts only when the
        // net-worth.real-estate setting is on and the property is flagged included;
        // other assets count when individually flagged included.
        BigDecimal totalAssets = assets
                .add(metals)
                .add(realEstateService.equityForNetWorth(user.getId()))
                .add(otherAssetService.totalForNetWorth(user.getId()))
                .add(ledgerService.totalForNetWorth(user.getId()));

        BigDecimal liabilities = accounts.stream()
                .filter(a -> LIABILITY_TYPES.contains(a.getAccountType()))
                .map(this::effectiveBalance)
                .filter(java.util.Objects::nonNull)
                .map(b -> b.abs())
                .reduce(BigDecimal.ZERO, BigDecimal::add);

        BigDecimal netWorth = totalAssets.subtract(liabilities);
        // Investment net worth: everything EXCEPT precious metals and crypto.
        BigDecimal investmentNetWorth = netWorth.subtract(metals).subtract(crypto);

        LocalDate today = LocalDate.now();
        NetWorthSnapshot snapshot = snapshotRepo.findByUserIdAndSnapshotDate(user.getId(), today)
                .orElseGet(() -> {
                    NetWorthSnapshot s = new NetWorthSnapshot();
                    s.setUserId(user.getId());
                    s.setSnapshotDate(today);
                    return s;
                });
        snapshot.setTotalAssets(totalAssets);
        snapshot.setTotalLiabilities(liabilities);
        snapshot.setNetWorth(netWorth);
        snapshot.setInvestmentNetWorth(investmentNetWorth);
        snapshotRepo.save(snapshot);

        return new Summary(totalAssets, liabilities, netWorth, investmentNetWorth);
    }

    /** True value: positions balance plus any editable cash held in the account. */
    private BigDecimal effectiveBalance(Account a) {
        if (a.getCurrentBalance() == null && a.getCashBalance() == null) return null;
        BigDecimal balance = a.getCurrentBalance() != null ? a.getCurrentBalance() : BigDecimal.ZERO;
        return balance.add(a.getCashBalance() != null ? a.getCashBalance() : BigDecimal.ZERO);
    }

    public List<Point> history(AppUser user) {
        return snapshotRepo.findByUserIdOrderBySnapshotDate(user.getId()).stream()
                .map(s -> new Point(s.getSnapshotDate(), s.getNetWorth(), s.getInvestmentNetWorth()))
                .toList();
    }
}