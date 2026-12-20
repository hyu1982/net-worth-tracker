package com.networth.backend.service;

import com.networth.backend.domain.Account;
import com.networth.backend.domain.AccountTransaction;
import com.networth.backend.domain.PlaidItem;
import com.networth.backend.dto.AccountDto.AccountView;
import com.networth.backend.dto.AccountDto.AddTransactionRequest;
import com.networth.backend.dto.AccountDto.TransactionSummary;
import com.networth.backend.dto.AccountDto.TransactionView;
import com.networth.backend.dto.AccountDto.UpdateTransactionRequest;
import com.networth.backend.dto.AccountDto.UpdateAccountRequest;
import com.networth.backend.dto.AccountDto.UpdateCashBalanceRequest;
import com.networth.backend.dto.AccountDto.UpdateVisibilityRequest;
import com.networth.backend.repo.AccountRepository;
import com.networth.backend.repo.AccountTransactionRepository;
import com.networth.backend.repo.PlaidItemRepository;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

@Service
public class AccountService {

    private final AccountRepository accountRepo;
    private final AccountTransactionRepository txnRepo;
    private final PlaidItemRepository itemRepo;

    public AccountService(AccountRepository accountRepo,
                          AccountTransactionRepository txnRepo,
                          PlaidItemRepository itemRepo) {
        this.accountRepo = accountRepo;
        this.txnRepo = txnRepo;
        this.itemRepo = itemRepo;
    }

    /** Visible accounts only — what the dashboard shows and totals. */
    public List<AccountView> listAccounts(Long userId) {
        return accountRepo.findByUserId(userId).stream()
                .filter(Account::isVisible)
                .map(this::toView)
                .toList();
    }

    /** Every account (including hidden) — powers the Tracking settings page. */
    public List<AccountView> listAllAccounts(Long userId) {
        return accountRepo.findByUserId(userId).stream()
                .map(this::toView)
                .toList();
    }

    /** Show/hide an account (hidden = out of dashboard + net-worth totals; data kept). */
    @Transactional
    public AccountView setVisible(Long userId, Long accountId, UpdateVisibilityRequest request) {
        Account account = requireOwnedAccount(userId, accountId);
        account.setVisible(request.visible());
        account.setUpdatedAt(Instant.now());
        return toView(accountRepo.save(account));
    }

    @Transactional
    public AccountView updateAccount(Long userId, Long accountId, UpdateAccountRequest request) {
        Account account = requireOwnedAccount(userId, accountId);
        account.setNickname(blankToNull(request.nickname()));
        account.setAccountGroup(blankToNull(request.group()));
        account.setInvestmentCategory(blankToNull(request.investmentCategory()));
        return toView(accountRepo.save(account));
    }

    /** Set (or clear, with null) the editable cash balance held in an account. */
    @Transactional
    public AccountView updateCashBalance(Long userId, Long accountId, UpdateCashBalanceRequest request) {
        Account account = requireOwnedAccount(userId, accountId);
        account.setCashBalance(request.cashBalance());
        account.setUpdatedAt(Instant.now());
        return toView(accountRepo.save(account));
    }

    /**
     * Pending transactions in the user's INVESTMENT accounts only — powers
     * the "Pending trades" card on the Investments overview (same-day buys,
     * sells, and settlements still clearing).
     */
    public List<TransactionView> listPendingInvestmentTrades(Long userId) {
        List<Long> investmentAccountIds = accountRepo.findByUserId(userId).stream()
                .filter(a -> isInvestmentType(a.getAccountType(), a.getSubtype()))
                .map(Account::getId)
                .toList();
        if (investmentAccountIds.isEmpty()) return List.of();

        Map<Long, String> names = accountRepo
                .findAllById(investmentAccountIds).stream()
                .collect(Collectors.toMap(Account::getId, this::displayName, (x, y) -> x));

        return txnRepo.findByAccountIdInAndPendingTrueOrderByTxnDateDesc(
                        investmentAccountIds, PageRequest.of(0, 20)).stream()
                .map(t -> toTransactionView(t, names))
                .toList();
    }

    private static boolean isInvestmentType(String type, String subtype) {
        return "investment".equalsIgnoreCase(type)
                || "broker".equalsIgnoreCase(type)
                || "hsa".equalsIgnoreCase(subtype);
    }

    /** accountId == null -> all transactions for all of the user's accounts. */
    public List<TransactionView> listTransactions(Long userId, Long accountId, int limit) {
        List<Account> accounts = accountRepo.findByUserId(userId);

        List<Long> accountIds;
        if (accountId != null) {
            boolean owned = accounts.stream().anyMatch(a -> a.getId().equals(accountId));
            if (!owned) return List.of();
            accountIds = List.of(accountId);
        } else {
            accountIds = accounts.stream().map(Account::getId).toList();
        }
        if (accountIds.isEmpty()) return List.of();

        Map<Long, String> accountNames = accounts.stream()
                .collect(Collectors.toMap(Account::getId, this::displayName, (x, y) -> x));

        return txnRepo.findByAccountIdInOrderByTxnDateDesc(accountIds, PageRequest.of(0, limit)).stream()
                .map(t -> toTransactionView(t, accountNames))
                .toList();
    }

    private TransactionView toTransactionView(AccountTransaction t, Map<Long, String> accountNames) {
        return new TransactionView(
                t.getId(),
                t.getAccountId(),
                accountNames.get(t.getAccountId()),
                t.getAmount(),
                t.getTxnDate().toString(),
                t.getName(),
                t.getMerchantName(),
                t.getCategory(),
                t.isPending(),
                effectiveTxnType(t),
                t.getTxnType() != null && !t.getTxnType().isBlank(),
                t.isManual(),
                t.getDescription());
    }

    /** Explicit override wins; Plaid rows fall back to conservative name detection. */
    static String effectiveTxnType(AccountTransaction t) {
        if (t.getTxnType() != null && !t.getTxnType().isBlank()) return t.getTxnType();
        return autoClassify(t.getName(), t.getMerchantName());
    }

    /** Conservative cash-flow heuristics for Plaid transaction names. */
    static String autoClassify(String name, String merchant) {
        String n = ((name == null ? "" : name) + " " + (merchant == null ? "" : merchant))
                .toLowerCase(Locale.ROOT);
        // Income: deposits, credits, and earnings (dividends / interest / refunds).
        // "transfer from" = money ARRIVING in the account this row lives in (the
        // receiving leg of an internal transfer).
        if (n.contains("deposit") || n.contains("ach credit") || n.contains("wire in")
                || n.contains("transfer in") || n.contains("contribution")
                || n.contains("dividend") || n.contains("reinvestment")
                || n.contains("interest") || n.contains("refund")
                || n.contains("transfer from")) {
            return "DEPOSIT";
        }
        // Outflows: withdrawals and the sending leg ("transfer to" = money LEAVING
        // the account this row lives in).
        if (n.contains("withdraw") || n.contains("wire out") || n.contains("transfer out")
                || n.contains("distribution") || n.contains("transfer to")) {
            return "WITHDRAWAL";
        }
        return null;
    }

    // ==================== manual deposits / withdrawals ====================

    private static final Set<String> FLOW_TYPES = Set.of("DEPOSIT", "WITHDRAWAL");

    /**
     * Record a manual deposit/withdrawal. Manual accounts only. Amount is
     * entered positive; deposits store negative (Plaid convention: positive
     * amount = money out of the account).
     */
    @Transactional
    public TransactionView addManualTransaction(Long userId, AddTransactionRequest request) {
        Account account = requireOwnedAccount(userId, request.accountId());
        if (!"MANUAL".equals(account.getSource())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Manual transactions are only supported on manual accounts");
        }
        String type = normalizeFlowType(request.txnType());
        AccountTransaction t = new AccountTransaction();
        t.setUserId(userId);
        t.setAccountId(account.getId());
        t.setTxnType(type);
        t.setManual(true);
        t.setAmount(signedAmount(type, request.amount()));
        t.setTxnDate(request.date() != null ? request.date() : LocalDate.now());
        t.setName(request.description() != null && !request.description().isBlank()
                ? request.description().trim() : type.toLowerCase(Locale.ROOT));
        t.setDescription(trimToNull(request.description()));
        txnRepo.save(t);
        return toTransactionView(t, Map.of(account.getId(), displayName(account)));
    }

    /** Edit a manual row (type/amount/date/description); Plaid rows are sync-owned. */
    @Transactional
    public TransactionView updateManualTransaction(Long userId, Long txnId, UpdateTransactionRequest request) {
        AccountTransaction t = requireManualRow(userId, txnId);
        String type = request.txnType() != null ? normalizeFlowType(request.txnType()) : t.getTxnType();
        t.setTxnType(type);
        if (request.amount() != null) {
            t.setAmount(signedAmount(type, request.amount()));
        }
        if (request.date() != null) t.setTxnDate(request.date());
        if (request.description() != null) {
            t.setDescription(trimToNull(request.description()));
            t.setName(t.getDescription() != null ? t.getDescription() : type.toLowerCase(Locale.ROOT));
        }
        txnRepo.save(t);
        Map<Long, String> names = accountRepo.findById(t.getAccountId())
                .map(a -> Map.of(a.getId(), displayName(a)))
                .orElse(Map.of());
        return toTransactionView(t, names);
    }

    /** Delete a manual row. */
    @Transactional
    public void deleteManualTransaction(Long userId, Long txnId) {
        txnRepo.delete(requireManualRow(userId, txnId));
    }

    /**
     * Override the cash-flow type on any row (DEPOSIT / WITHDRAWAL / null =
     * back to automatic). Manual rows also get their amount sign re-aligned
     * with the new type.
     */
    @Transactional
    public TransactionView setTxnType(Long userId, Long txnId, String txnType) {
        AccountTransaction t = txnRepo.findById(txnId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Transaction not found"));
        requireOwnedAccount(userId, t.getAccountId());
        if (txnType != null && !txnType.isBlank()) {
            t.setTxnType(normalizeFlowType(txnType));
        } else {
            t.setTxnType(null);
        }
        if (t.isManual() && t.getTxnType() != null) {
            t.setAmount(signedAmount(t.getTxnType(), t.getAmount().abs()));
        }
        txnRepo.save(t);
        Map<Long, String> names = accountRepo.findById(t.getAccountId())
                .map(a -> Map.of(a.getId(), displayName(a)))
                .orElse(Map.of());
        return toTransactionView(t, names);
    }

    /** Cash-flow totals across the user's accounts (or one account). */
    @Transactional(readOnly = true)
    public TransactionSummary transactionSummary(Long userId, Long accountId) {
        List<Account> accounts = accountRepo.findByUserId(userId);
        List<Long> accountIds;
        if (accountId != null) {
            boolean owned = accounts.stream().anyMatch(a -> a.getId().equals(accountId));
            if (!owned) return new TransactionSummary(BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO);
            accountIds = List.of(accountId);
        } else {
            accountIds = accounts.stream().map(Account::getId).toList();
        }
        if (accountIds.isEmpty()) return new TransactionSummary(BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO);

        BigDecimal in = BigDecimal.ZERO;
        BigDecimal out = BigDecimal.ZERO;
        for (AccountTransaction t : txnRepo.findByAccountIdInOrderByTxnDateDescIdDesc(accountIds)) {
            String type = effectiveTxnType(t);
            if ("DEPOSIT".equals(type)) {
                in = in.add(t.getAmount().abs());
            } else if ("WITHDRAWAL".equals(type)) {
                out = out.add(t.getAmount().abs());
            }
        }
        return new TransactionSummary(in, out, in.subtract(out));
    }

    private static String normalizeFlowType(String txnType) {
        String t = txnType == null ? "" : txnType.trim().toUpperCase(Locale.ROOT);
        if (!FLOW_TYPES.contains(t)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Type must be DEPOSIT or WITHDRAWAL");
        }
        return t;
    }

    /** Plaid convention: positive amount = money out; deposits store negative. */
    private static BigDecimal signedAmount(String type, BigDecimal amount) {
        return "DEPOSIT".equals(type) ? amount.abs().negate() : amount.abs();
    }

    private AccountTransaction requireManualRow(Long userId, Long txnId) {
        AccountTransaction t = txnRepo.findById(txnId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Transaction not found"));
        requireOwnedAccount(userId, t.getAccountId());
        if (!t.isManual()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Only manually entered transactions can be edited or deleted");
        }
        return t;
    }

    private static String trimToNull(String value) {
        if (value == null) return null;
        String t = value.trim();
        return t.isEmpty() ? null : t;
    }

    private Account requireOwnedAccount(Long userId, Long accountId) {
        return accountRepo.findByIdAndUserId(accountId, userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Account not found"));
    }

    private AccountView toView(Account a) {
        return new AccountView(
                a.getId(),
                a.getName(),
                a.getOfficialName(),
                a.getNickname(),
                a.getAccountGroup(),
                a.getInvestmentCategory(),
                a.getMask(),
                a.getAccountType(),
                a.getSubtype(),
                effectiveBalance(a),
                a.getCurrency(),
                a.getCashBalance(),
                a.getAvailableBalance(),
                a.isVisible(),
                a.getSource());
    }

    /** True value: tracked positions balance plus any editable cash held in the account. */
    private static BigDecimal effectiveBalance(Account a) {
        if (a.getCurrentBalance() == null && a.getCashBalance() == null) return null;
        BigDecimal balance = a.getCurrentBalance() != null ? a.getCurrentBalance() : BigDecimal.ZERO;
        return balance.add(a.getCashBalance() != null ? a.getCashBalance() : BigDecimal.ZERO);
    }

    /** Display name: user nickname wins, then Plaid official name, then Plaid name. */
    private String displayName(Account a) {
        if (a.getNickname() != null && !a.getNickname().isBlank()) return a.getNickname();
        if (a.getOfficialName() != null && !a.getOfficialName().isBlank()) return a.getOfficialName();
        return a.getName();
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

}