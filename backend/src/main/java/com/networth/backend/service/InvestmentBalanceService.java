package com.networth.backend.service;

import com.networth.backend.domain.Account;
import com.networth.backend.domain.Holding;
import com.networth.backend.domain.Security;
import com.networth.backend.repo.AccountRepository;
import com.networth.backend.repo.HoldingRepository;
import com.networth.backend.repo.SecurityRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * True-value balances for Plaid investment accounts (user decision
 * 2026-12-24: "I want it accurate everywhere").
 *
 * Plaid's balance endpoint values investment accounts at the INSTITUTION's
 * own quotes, which are routinely stale (Fidelity echoes an old close, Wells
 * lags two sessions — both verified 2026-12-24). The account balance is
 * therefore recomputed from what the user actually holds:
 *
 *   balance = Σ(quantity × corrected price)  +  the account's cash portion
 *
 * with the cash portion = the LARGEST of (cash-equivalent positions,
 * reported available balance, settlement cash implied by the report) —
 * equivalently max(total positions, available + stocks, reported). This
 * covers both institution conventions without double-counting: Fidelity
 * counts money-market funds inside `available`, Schwab counts them as
 * invested (a Fidelity-only formula zeroed Schwab's MMF-heavy accounts in
 * the first verified pass — see recalculate()).
 *
 * The recomputation is idempotent and conservative: accounts with no
 * holdings, or with any position missing a quantity or price, are SKIPPED
 * (the institution's figure is kept rather than guessing). Bank/credit/loan
 * accounts and manual accounts are untouched — this only re-prices what
 * Plaid holdings prove.
 *
 * Runs after every holdings sync and after every market-data refresh, so
 * balances, the dashboard, net worth and the nightly snapshots all reflect
 * real prices without waiting for the institution's feed to settle.
 */
@Service
public class InvestmentBalanceService {

    private static final Logger log = LoggerFactory.getLogger(InvestmentBalanceService.class);

    private static final Set<String> INVESTMENT_TYPES = Set.of("investment", "broker");

    private final AccountRepository accountRepo;
    private final HoldingRepository holdingRepo;
    private final SecurityRepository securityRepo;

    public InvestmentBalanceService(AccountRepository accountRepo,
                                    HoldingRepository holdingRepo,
                                    SecurityRepository securityRepo) {
        this.accountRepo = accountRepo;
        this.holdingRepo = holdingRepo;
        this.securityRepo = securityRepo;
    }

    /** Recompute every Plaid investment account. Returns how many changed. */
    @Transactional
    public int recalculateAllPlaidInvestmentAccounts() {
        int changed = 0;
        for (Account a : accountRepo.findAll()) {
            if (recalculate(a)) changed++;
        }
        return changed;
    }

    /**
     * Recompute one account's current balance from its positions. No-op
     * (false) for non-Plaid / non-investment accounts, accounts without
     * holdings, and accounts with incomplete position data.
     */
    @Transactional
    public boolean recalculate(Account account) {
        if (account == null || !"PLAID".equals(account.getSource())) return false;
        if (account.getAccountType() == null
                || !INVESTMENT_TYPES.contains(account.getAccountType().toLowerCase(Locale.ROOT))) {
            return false;
        }
        List<Holding> holdings = holdingRepo.findByAccountIdIn(List.of(account.getId()));
        if (holdings.isEmpty()) return false; // nothing proven — keep Plaid's figure

        BigDecimal total = BigDecimal.ZERO;
        BigDecimal cashEquiv = BigDecimal.ZERO;
        for (Holding h : holdings) {
            if (h.getQuantity() == null || h.getPrice() == null) {
                // A position without qty/price would be silently valued at $0
                // and eat the account's value — refuse to guess.
                log.info("Balance recalculation skipped for account {} — position {} has no price/quantity yet",
                        account.getId(), h.getId());
                return false;
            }
            BigDecimal value = h.getQuantity().multiply(h.getPrice());
            total = total.add(value);
            if (isCashLike(h.getSecurityId())) cashEquiv = cashEquiv.add(value);
        }
        BigDecimal stockValue = total.subtract(cashEquiv).max(BigDecimal.ZERO);

        BigDecimal available = account.getAvailableBalance();
        BigDecimal reported = account.getCurrentBalance();
        // Cash portion = the LARGEST of the three cash candidates, added to
        // the stock value — equivalently
        //   balance = max(total positions, available + stocks, reported).
        // Candidates:
        //  - cash-equivalent positions (MMFs, sweeps, CUR:USD rows): Fidelity
        //    counts these inside `available`, Schwab counts them as invested
        //    — taking the position value covers both without double-counting;
        //  - the reported available balance: real cash Plaid says is there
        //    (may exceed the cash-like positions when the institution sweeps
        //    extra cash invisibly);
        //  - settlement cash implied by the report (whatever the reported
        //    balance exceeds in positions, never negative) — with no report
        //    at all this candidate is zero and positions are the whole value.
        // The first verified pass (2026-12-24) used a Fidelity-ONLY branch
        // and zeroed Schwab's MMF-heavy accounts — this formulation was
        // validated against all 10 Plaid investment accounts the same day.
        BigDecimal cashPortion = cashEquiv;
        if (available != null) cashPortion = cashPortion.max(available);
        if (reported != null) cashPortion = cashPortion.max(reported.subtract(total));
        BigDecimal newBalance = stockValue.add(cashPortion.max(BigDecimal.ZERO))
                .setScale(2, RoundingMode.HALF_UP);

        if (reported == null || reported.compareTo(newBalance) != 0) {
            log.info("Account {} ({}): balance {} -> {} (positions {}, cash-equiv {}, available {})",
                    account.getId(), account.getName(), reported, newBalance,
                    total.setScale(2, RoundingMode.HALF_UP),
                    cashEquiv.setScale(2, RoundingMode.HALF_UP), available);
            account.setCurrentBalance(newBalance);
            account.setUpdatedAt(Instant.now());
            accountRepo.save(account);
            return true;
        }
        return false;
    }

    /**
     * Cash-equivalent position (money market fund, cash sweep, settlement,
     * flagged cash): excluded from the stock value because the institution's
     * `available` figure already counts it (Fidelity convention) or the
     * position IS the cash (CUR:USD-style rows). Mirrors
     * HoldingsService.isCashPosition + the page's securityType check.
     */
    private boolean isCashLike(Long securityId) {
        Security s = securityRepo.findById(securityId).orElse(null);
        if (s == null) return false;
        if ("cash".equalsIgnoreCase(s.getSecurityType())) return true;
        return HoldingService.isCashPosition(s);
    }
}