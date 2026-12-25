package com.networth.backend.service;

import com.networth.backend.config.PlaidProperties;
import com.networth.backend.domain.Account;
import com.networth.backend.domain.AccountTransaction;
import com.networth.backend.domain.PlaidItem;
import com.networth.backend.dto.PlaidDto.BalanceGetResponse;
import com.networth.backend.dto.PlaidDto.ExchangeResponse;
import com.networth.backend.dto.PlaidDto.HistoryImportResult;
import com.networth.backend.dto.PlaidDto.ImportHistoryRequest;
import com.networth.backend.dto.PlaidDto.LinkTokenCreateResponse;
import com.networth.backend.dto.PlaidDto.PlaidAccount;
import com.networth.backend.domain.SyncPayloadLog;
import com.networth.backend.dto.PlaidDto.PlaidConnectionView;
import com.networth.backend.dto.PlaidDto.PlaidTransaction;
import com.networth.backend.dto.PlaidDto.RemovedTransaction;
import com.networth.backend.dto.PlaidDto.RetryResult;
import com.networth.backend.dto.SyncLogDto;
import com.networth.backend.dto.PlaidDto.SyncResponse;
import com.networth.backend.dto.PlaidDto.SyncResult;
import com.networth.backend.dto.PlaidDto.TransactionsGetResponse;
import com.networth.backend.repo.AccountRepository;
import com.networth.backend.repo.AccountTransactionRepository;
import com.networth.backend.repo.PlaidItemRepository;
import com.networth.backend.repo.SyncPayloadLogRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Async;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.client.RestClient;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;

/**
 * Talks to the Plaid REST API using Spring's RestClient.
 * Endpoints used: /link/token/create, /item/public_token/exchange, /transactions/sync
 */
@Service
public class PlaidService {

    private static final Logger log = LoggerFactory.getLogger(PlaidService.class);

    private final RestClient http;
    private final PlaidProperties props;
    private final PlaidItemRepository itemRepo;
    private final AccountRepository accountRepo;
    private final AccountTransactionRepository txnRepo;
    private final com.networth.backend.repo.HoldingRepository holdingRepo;
    private final com.networth.backend.repo.HoldingLotRepository lotRepo;
    private final PlaidHoldingsService holdingsService;
    private final PlaidAudit audit;
    private final SyncPayloadLogRepository logRepo;
    private final InvestmentBalanceService investmentBalances;
    /**
     * Self-reference through the Spring proxy so retry-failed can call the
     * per-connection sync through the @Transactional interceptor — each
     * retried item then runs in its OWN transaction and one broken item
     * cannot poison the others.
     */
    private final ObjectProvider<PlaidService> self;

    public PlaidService(PlaidProperties props,
                        PlaidItemRepository itemRepo,
                        AccountRepository accountRepo,
                        AccountTransactionRepository txnRepo,
                        com.networth.backend.repo.HoldingRepository holdingRepo,
                        com.networth.backend.repo.HoldingLotRepository lotRepo,
                        PlaidHoldingsService holdingsService,
                        PlaidAudit audit,
                        SyncPayloadLogRepository logRepo,
                        InvestmentBalanceService investmentBalances,
                        ObjectProvider<PlaidService> self) {
        this.props = props;
        this.itemRepo = itemRepo;
        this.accountRepo = accountRepo;
        this.txnRepo = txnRepo;
        this.holdingRepo = holdingRepo;
        this.lotRepo = lotRepo;
        this.holdingsService = holdingsService;
        this.audit = audit;
        this.logRepo = logRepo;
        this.investmentBalances = investmentBalances;
        this.self = self;
        this.http = RestClient.builder().baseUrl(props.getBaseUrl()).build();
    }

    /**
     * Full sync of ONE connection (the id from /api/plaid/connections):
     * transactions + balances + holdings, with the same bootstrap fallback
     * the daily job uses. Runs in its own transaction (called via the proxy
     * from the controller), so a failing item never affects other items.
     */
    public SyncResult syncConnection(Long userId, Long connectionId) {
        PlaidItem item = itemRepo.findById(connectionId)
                .filter(i -> i.getUserId().equals(userId))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Connection not found"));
        return syncSingleItem(item);
    }

    /**
     * Full single-item sync orchestration. Deliberately NOT one big
     * transaction: each phase runs through the proxy in its own transaction
     * and COMMITS before the next phase starts. This matters because the
     * holdings sync (REQUIRES_NEW) can only see COMMITTED accounts — with a
     * single wrapping transaction, a freshly linked item's accounts were
     * invisible to it and every holding was silently skipped (Robinhood bug).
     */
    private SyncResult syncSingleItem(PlaidItem item) {
        int added = 0, modified = 0, removed = 0, accountsUpdated = 0;
        List<String> errors = new ArrayList<>();
        try {
            SyncResult res = self.getObject().syncItem(item); // commits on return
            added = res.added();
            modified = res.modified();
            removed = res.removed();
            accountsUpdated = res.accountsUpdated();
            if (added + modified + removed == 0) {
                self.getObject().bootstrapIfEmpty(item);
            }
        } catch (Exception e) {
            String msg = describePlaidError(item, e);
            log.warn("Manual sync failed for item {}: {}", item.getItemId(), msg);
            errors.add(msg);
        }
        // Holdings run AFTER the account upserts committed — best-effort,
        // own transaction, cannot taint anything above
        try {
            holdingsService.syncForItem(item);
        } catch (Exception e) {
            log.warn("Holdings sync failed for item {}: {}", item.getItemId(), e.getMessage());
        }
        recalcInvestmentBalances();
        return new SyncResult(added, modified, removed, accountsUpdated, errors);
    }

    /**
     * True-value balances after every holdings apply (user decision
     * 2026-12-24): the balance upsert just wrote the institution's (often
     * stale) figure, so recompute each Plaid investment account from
     * positions × prices + cash. Best-effort — a failure here must never
     * fail the sync itself.
     */
    private void recalcInvestmentBalances() {
        try {
            int changed = investmentBalances.recalculateAllPlaidInvestmentAccounts();
            if (changed > 0) {
                log.info("Recomputed true balances for {} Plaid investment account(s)", changed);
            }
        } catch (Exception e) {
            log.warn("Investment balance recalculation failed: {}", e.getMessage());
        }
    }

    /** Failed payload-log entries belonging to this user's connections, newest first. */
    public List<SyncLogDto.SummaryView> recentFailedLogs(Long userId, int limit) {
        Set<String> myItemIds = itemRepo.findByUserId(userId).stream()
                .map(PlaidItem::getItemId)
                .filter(Objects::nonNull)
                .collect(java.util.stream.Collectors.toSet());
        if (myItemIds.isEmpty()) return List.of();
        return failedEntries().stream()
                .filter(l -> l.getItemId() != null && myItemIds.contains(l.getItemId()))
                .limit(Math.max(1, limit))
                .map(l -> new SyncLogDto.SummaryView(
                        l.getId(),
                        l.getCreatedAt(),
                        l.getItemId(),
                        l.getEndpoint(),
                        l.getHttpStatus(),
                        l.getErrorMessage(),
                        l.getResponseBody() != null ? l.getResponseBody().length() : 0))
                .toList();
    }

    /**
     * Retry-as-if-arrived: treat every failed payload-log entry as a fresh
     * Plaid update for that item and re-run the full sync — exactly what a
     * webhook notification would trigger. Only the caller's own connections
     * are retried; other users' items in the log are ignored.
     */
    public RetryResult retryFailedFromLogs(Long userId) {
        Set<String> failedItemIds = failedEntries().stream()
                .map(SyncPayloadLog::getItemId)
                .filter(Objects::nonNull)
                .collect(java.util.stream.Collectors.toCollection(LinkedHashSet::new));

        int a = 0, m = 0, r = 0, accts = 0;
        List<String> labels = new ArrayList<>();
        List<String> errors = new ArrayList<>();
        for (PlaidItem item : itemRepo.findByUserId(userId)) {
            if (item.getItemId() == null || !failedItemIds.contains(item.getItemId())) continue;
            // Through the proxy: one transaction per item, failures stay isolated
            SyncResult res = self.getObject().syncConnection(userId, item.getId());
            labels.add(connectionLabel(item));
            a += res.added();
            m += res.modified();
            r += res.removed();
            accts += res.accountsUpdated();
            errors.addAll(res.errors());
        }
        log.info("Retry-failed for user {}: {} connection(s) re-synced", userId, labels.size());
        return new RetryResult(labels.size(), labels, a, m, r, accts, errors);
    }

    /**
     * Recent payload-log entries for this user's connections, newest first.
     * `since` (nullable) limits the window — the Plaid page passes a rolling
     * 72h cutoff; older entries stay available on the Sync Logs page.
     */
    public List<SyncLogDto.SummaryView> payloadLogs(Long userId, int limit, Instant since) {
        Set<String> myItemIds = itemRepo.findByUserId(userId).stream()
                .map(PlaidItem::getItemId)
                .filter(Objects::nonNull)
                .collect(java.util.stream.Collectors.toSet());
        if (myItemIds.isEmpty()) return List.of();
        List<SyncPayloadLog> all = since != null
                ? logRepo.findByCreatedAtAfterOrderByIdDesc(since, PageRequest.of(0, 500))
                : logRepo.findAllByOrderByIdDesc(PageRequest.of(0, 500));
        return all.stream()
                .filter(l -> l.getItemId() != null && myItemIds.contains(l.getItemId()))
                .limit(Math.max(1, limit))
                .map(l -> new SyncLogDto.SummaryView(
                        l.getId(),
                        l.getCreatedAt(),
                        l.getItemId(),
                        l.getEndpoint(),
                        l.getHttpStatus(),
                        l.getErrorMessage(),
                        l.getResponseBody() != null ? l.getResponseBody().length() : 0))
                .toList();
    }

    /** One payload entry with its raw response body — ownership-checked. */
    public SyncLogDto.DetailView payloadDetail(Long userId, Long logId) {
        SyncPayloadLog l = logRepo.findById(logId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Log entry not found"));
        boolean owned = l.getItemId() != null && itemRepo.findByItemId(l.getItemId())
                .map(i -> userId.equals(i.getUserId()))
                .orElse(false);
        if (!owned) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Log entry not found");
        }
        return new SyncLogDto.DetailView(l.getId(), l.getCreatedAt(), l.getItemId(), l.getEndpoint(),
                l.getHttpStatus(), l.getErrorMessage(), l.getResponseBody());
    }

    /** Failed audit entries within the payload retention window, newest first. */
    private List<SyncPayloadLog> failedEntries() {
        Instant since = Instant.now().minus(30, ChronoUnit.DAYS);
        return logRepo.findByHttpStatusNotAndCreatedAtAfterOrderByIdDesc("OK", since, PageRequest.of(0, 500));
    }

    /**
     * Unlink a Plaid connection: removes the item, its accounts, their
     * transactions, positions, and purchase lots. Securities and price history
     * are kept (other accounts may reference them). Manual accounts/ledger
     * data are untouched.
     */
    @Transactional
    public void unlinkConnection(Long userId, Long itemId) {
        PlaidItem item = itemRepo.findByUserId(userId).stream()
                .filter(i -> i.getId().equals(itemId))
                .findFirst()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Connection not found"));
        List<Long> accountIds = accountRepo.findByItemIdIn(List.of(item.getId())).stream()
                .map(Account::getId)
                .toList();
        if (!accountIds.isEmpty()) {
            txnRepo.deleteByAccountIdIn(accountIds);
            lotRepo.deleteByAccountIdIn(accountIds);
            holdingRepo.deleteByAccountIdIn(accountIds);
            accountRepo.deleteAllById(accountIds);
        }
        itemRepo.delete(item);
        log.info("Unlinked Plaid item {} for user {} (removed {} accounts)",
                item.getItemId(), userId, accountIds.size());
    }

    public String createLinkToken(String userId) {
        Map<String, Object> body = Map.of(
                "client_id", props.getClientId(),
                "secret", props.getClientSecret(),
                "user", Map.of("client_user_id", userId),
                "client_name", props.getClientName(),
                "products", List.of(props.getProducts().split(",")),
                "country_codes", List.of("US"),
                "language", "en");
        LinkTokenCreateResponse resp = http.post()
                .uri("/link/token/create")
                .body(body)
                .retrieve()
                .body(LinkTokenCreateResponse.class);
        if (resp == null || resp.linkToken() == null) {
            throw new IllegalStateException("Plaid returned no link_token");
        }
        return resp.linkToken();
    }

    @Transactional
    public PlaidItem exchangeAndSave(Long userId, String publicToken) {
        Map<String, Object> body = Map.of(
                "client_id", props.getClientId(),
                "secret", props.getClientSecret(),
                "public_token", publicToken);
        ExchangeResponse resp = http.post()
                .uri("/item/public_token/exchange")
                .body(body)
                .retrieve()
                .body(ExchangeResponse.class);
        if (resp == null || resp.accessToken() == null) {
            throw new IllegalStateException("Plaid token exchange failed");
        }
        PlaidItem existing = itemRepo.findByItemId(resp.itemId()).orElse(null);
        PlaidItem item;
        if (existing == null) {
            item = new PlaidItem();
            item.setUserId(userId);
            item.setItemId(resp.itemId());
        } else {
            item = existing;
        }
        item.setAccessToken(resp.accessToken());
        if (resp.metadata() != null && resp.metadata().institution() != null
                && resp.metadata().institution().name() != null
                && !resp.metadata().institution().name().isBlank()) {
            item.setInstitutionName(resp.metadata().institution().name().trim());
        }
        return itemRepo.save(item);
    }

    @Transactional
    public SyncResult syncItem(PlaidItem item) {
        String cursor = item.getCursor();
        int added = 0, modified = 0, removed = 0, accountsUpdated = 0;

        while (true) {
            Map<String, Object> body = Map.of(
                    "client_id", props.getClientId(),
                    "secret", props.getClientSecret(),
                    "access_token", item.getAccessToken(),
                    "cursor", cursor == null ? "" : cursor);

            SyncResponse resp = audit.post(http, "/transactions/sync", item.getItemId(), body, SyncResponse.class);
            if (resp == null) break;

            if (resp.accounts() != null && !resp.accounts().isEmpty()) {
                upsertAccounts(item, resp.accounts());
                accountsUpdated += resp.accounts().size();
            }
            added += applyTransactions(item, resp.added());
            modified += applyTransactions(item, resp.modified());
            removed += removeTransactions(resp.removed(), item.getUserId());
            cursor = resp.nextCursor();
            if (!Boolean.TRUE.equals(resp.hasMore())) break;
        }

        item.setCursor(cursor);
        itemRepo.save(item);

        // /transactions/sync only returns accounts with transaction data —
        // investment accounts (IRA/401k) and HSAs are missing there, so also
        // pull the full account list + balances via /accounts/balance/get.
        int balanceAccounts = fetchAndUpsertBalances(item);

        log.debug("Synced item {}: +{} ~{} -{} txns, {} accounts (balance/get: {})",
                item.getItemId(), added, modified, removed, accountsUpdated, balanceAccounts);
        return new SyncResult(added, modified, removed, Math.max(accountsUpdated, balanceAccounts));
    }

    private int fetchAndUpsertBalances(PlaidItem item) {
        Map<String, Object> body = Map.of(
                "client_id", props.getClientId(),
                "secret", props.getClientSecret(),
                "access_token", item.getAccessToken());
        BalanceGetResponse resp = audit.post(http, "/accounts/balance/get", item.getItemId(), body, BalanceGetResponse.class);
        if (resp == null || resp.accounts() == null || resp.accounts().isEmpty()) return 0;
        upsertAccounts(item, resp.accounts());
        return resp.accounts().size();
    }

    /**
     * Sync every connection. Per-item transactions via the proxy (a broken
     * item rolls back only itself), and holdings run after each item's
     * accounts committed — see syncSingleItem for why that ordering matters.
     */
    public SyncResult syncUser(Long userId) {
        int a = 0, m = 0, r = 0, accts = 0;
        List<String> errors = new java.util.ArrayList<>();
        for (PlaidItem item : itemRepo.findByUserId(userId)) {
            try {
                SyncResult res = self.getObject().syncItem(item); // own transaction, commits
                a += res.added(); m += res.modified(); r += res.removed(); accts += res.accountsUpdated();
                if (res.added() == 0 && res.modified() == 0 && res.removed() == 0) {
                    self.getObject().bootstrapIfEmpty(item);
                }
            } catch (Exception e) {
                // One broken item (e.g. ITEM_LOGIN_REQUIRED) must not kill the whole sync
                String msg = describePlaidError(item, e);
                log.warn("Sync failed for item {}: {}", item.getItemId(), msg);
                errors.add(msg);
            }
            // Holdings: after the item's accounts committed, own transaction
            try {
                holdingsService.syncForItem(item);
            } catch (Exception e) {
                log.warn("Holdings sync failed for item {}: {}", item.getItemId(), e.getMessage());
            }
        }
        return new SyncResult(a, m, r, accts, errors);
    }

    private static String describePlaidError(PlaidItem item, Exception e) {
        String body = e instanceof HttpClientErrorException hce ? hce.getResponseBodyAsString() : String.valueOf(e.getMessage());
        if (body != null && body.contains("ITEM_LOGIN_REQUIRED")) {
            return "Item " + item.getItemId() + ": re-link required (ITEM_LOGIN_REQUIRED)";
        }
        String shortMsg = body == null ? "unknown error" : body.replaceAll("\\s+", " ");
        return "Item " + item.getItemId() + ": " + shortMsg.substring(0, Math.min(160, shortMsg.length()));
    }

    /**
     * Deep-import past transaction history for every connected item via
     * /transactions/get. Idempotent — upserts are keyed on the Plaid
     * transaction id, and manual rows/type overrides are untouched. How far
     * back Plaid actually has data is institution-dependent.
     *
     * Range: an explicit startDate/endDate (ISO, yyyy-MM-dd) wins when both
     * are given — use it to test the import over a few dates first — otherwise
     * the last `months` (default 24, capped at 120). Plaid itself limits a
     * single /transactions/get window to ~24 months and rejects future dates.
     */
    @Transactional
    public HistoryImportResult importHistory(Long userId, ImportHistoryRequest request) {
        List<PlaidItem> items = itemRepo.findByUserId(userId);
        LocalDate end = LocalDate.now();
        LocalDate start;
        String from = request != null && notBlank(request.startDate())
                && request.endDate() != null && !request.endDate().isBlank()
                ? request.startDate().trim() : null;
        if (from != null) {
            try {
                start = LocalDate.parse(from);
                end = LocalDate.parse(request.endDate().trim());
            } catch (java.time.format.DateTimeParseException e) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Dates must be ISO format (yyyy-MM-dd)");
            }
            if (start.isAfter(end)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Start date must be on or before the end date");
            }
            if (end.isAfter(LocalDate.now())) end = LocalDate.now();
            if (java.time.temporal.ChronoUnit.DAYS.between(start, end) > 730) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Plaid limits one import window to ~24 months — pick a shorter range");
            }
        } else {
            int months = request != null && request.months() != null
                    ? Math.max(1, Math.min(120, request.months())) : 24;
            start = LocalDate.now().minusMonths(months);
        }
        int total = 0;
        for (PlaidItem item : items) {
            // NOTE: current Plaid /transactions/get returns the whole window in
            // one response and REJECTS the old count/offset pagination fields
            // (400 UNKNOWN_FIELDS) — hence a single call per item, no loop.
            Map<String, Object> body = Map.of(
                    "client_id", props.getClientId(),
                    "secret", props.getClientSecret(),
                    "access_token", item.getAccessToken(),
                    "start_date", start.toString(),
                    "end_date", end.toString());
            TransactionsGetResponse resp;
            try {
                resp = audit.post(http, "/transactions/get", item.getItemId(), body, TransactionsGetResponse.class);
            } catch (RuntimeException e) {
                log.warn("History import stopped for item {}: {}", item.getItemId(), e.getMessage());
                continue;
            }
            if (resp == null || resp.transactions() == null) continue;
            total += applyTransactions(item, resp.transactions());
        }
        log.info("Imported {} historical transactions ({} to {}) for user {}",
                total, start, end, userId);
        return new HistoryImportResult(total, start.toString(), end.toString());
    }

    private static boolean notBlank(String s) {
        return s != null && !s.isBlank();
    }

    /**
     * Sandbox quirk fallback: /transactions/sync can return nothing for a freshly
     * linked item even though /transactions/get has data. If an item synced with no
     * changes but still has zero stored transactions, bootstrap from /transactions/get.
     * Upserts are idempotent (keyed on Plaid transaction id).
     */
    @Transactional
    public void bootstrapIfEmpty(PlaidItem item) {
        List<Account> accounts = accountRepo.findByItemIdIn(List.of(item.getId()));
        boolean anyStored = accounts.stream().anyMatch(a -> txnRepo.countByAccountId(a.getId()) > 0);
        if (anyStored) return;

        Map<String, Object> body = Map.of(
                "client_id", props.getClientId(),
                "secret", props.getClientSecret(),
                "access_token", item.getAccessToken(),
                "start_date", LocalDate.now().minusDays(90).toString(),
                "end_date", LocalDate.now().toString());
        TransactionsGetResponse resp = audit.post(http, "/transactions/get", item.getItemId(), body, TransactionsGetResponse.class);
        if (resp != null && resp.transactions() != null && !resp.transactions().isEmpty()) {
            int n = applyTransactions(item, resp.transactions());
            log.info("Bootstrapped {} transactions via /transactions/get for item {}", n, item.getItemId());
        }
    }

    private static boolean isInvestmentAccount(String type, String subtype) {
        return "investment".equals(type) || "broker".equals(type) || "hsa".equals(subtype);
    }

    /** Updates balances for INVESTMENT accounts only (banks/credit cards untouched). */
    @Transactional
    public int syncInvestmentBalances(PlaidItem item) {
        Map<String, Object> body = Map.of(
                "client_id", props.getClientId(),
                "secret", props.getClientSecret(),
                "access_token", item.getAccessToken());
        BalanceGetResponse resp = audit.post(http, "/accounts/balance/get", item.getItemId(), body, BalanceGetResponse.class);
        if (resp == null || resp.accounts() == null) return 0;
        List<PlaidAccount> investmentAccounts = resp.accounts().stream()
                .filter(a -> isInvestmentAccount(a.type(), a.subtype()))
                .toList();
        if (!investmentAccounts.isEmpty()) {
            upsertAccounts(item, investmentAccounts);
        }
        return investmentAccounts.size();
    }

    /** Investments-only sync for one user: investment balances + holdings. No bank transactions. */
    public SyncResult syncInvestmentsOnly(Long userId) {
        int accountsUpdated = 0;
        List<String> errors = new ArrayList<>();
        for (PlaidItem item : itemRepo.findByUserId(userId)) {
            boolean hasInvestments = accountRepo.findByItemIdIn(List.of(item.getId())).stream()
                    .anyMatch(a -> isInvestmentAccount(a.getAccountType(), a.getSubtype()));
            if (!hasInvestments) continue;
            try {
                accountsUpdated += self.getObject().syncInvestmentBalances(item); // commits
            } catch (Exception e) {
                String msg = describePlaidError(item, e);
                log.warn("Investments-only sync failed for item {}: {}", item.getItemId(), msg);
                errors.add(msg);
                continue;
            }
            // Holdings after balances committed (see syncSingleItem)
            try {
                holdingsService.syncForItem(item);
            } catch (Exception e) {
                log.warn("Holdings sync failed for item {}: {}", item.getItemId(), e.getMessage());
            }
        }
        recalcInvestmentBalances();
        return new SyncResult(0, 0, 0, accountsUpdated, errors);
    }

    // ==================== payload-replay hooks (offline, no Plaid calls) ==========
    // These apply ALREADY-RECEIVED Plaid payloads (from sync_payload_log) through
    // the exact same upsert pipeline as a live sync. Used by PayloadReplayService.

    /** Apply a /accounts/balance/get payload. */
    @Transactional
    public int applyAccountsPayload(PlaidItem item, List<PlaidAccount> accounts) {
        if (accounts == null || accounts.isEmpty()) return 0;
        upsertAccounts(item, accounts);
        return accounts.size();
    }

    /** Apply one /transactions/sync page: accounts + added/modified/removed + cursor. */
    @Transactional
    public SyncResult applySyncPayload(PlaidItem item, SyncResponse resp) {
        int accountsUpdated = 0;
        if (resp.accounts() != null && !resp.accounts().isEmpty()) {
            upsertAccounts(item, resp.accounts());
            accountsUpdated = resp.accounts().size();
        }
        int added = applyTransactions(item, resp.added());
        int modified = applyTransactions(item, resp.modified());
        int removed = removeTransactions(resp.removed(), item.getUserId());
        if (resp.nextCursor() != null && !resp.nextCursor().isBlank()) {
            item.setCursor(resp.nextCursor());
            itemRepo.save(item);
        }
        return new SyncResult(added, modified, removed, accountsUpdated);
    }

    /** Apply a /transactions/get page. */
    @Transactional
    public int applyTransactionsPayload(PlaidItem item, List<PlaidTransaction> txns) {
        return applyTransactions(item, txns);
    }

    /** All of the user's linked connections with their daily-sync preference. */
    public List<PlaidConnectionView> listConnections(Long userId) {
        return itemRepo.findByUserId(userId).stream()
                .map(this::connectionView)
                .toList();
    }

    /** Enable/disable the daily investments sync for one connection. */
    @Transactional
    public PlaidConnectionView setConnectionDailySync(Long userId, Long id, boolean dailySync) {
        PlaidItem item = itemRepo.findById(id)
                .filter(i -> i.getUserId().equals(userId))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Connection not found"));
        item.setDailySync(dailySync);
        itemRepo.save(item);
        return connectionView(item);
    }

    private PlaidConnectionView connectionView(PlaidItem item) {
        return new PlaidConnectionView(item.getId(), item.getItemId(),
                connectionLabel(item), item.getNickname(), item.isDailySync(),
                item.getConsentExpiration());
    }

    /** Set (or clear, with a blank) the connection's user-defined nickname. */
    @Transactional
    public PlaidConnectionView setConnectionNickname(Long userId, Long id, String nickname) {
        PlaidItem item = itemRepo.findById(id)
                .filter(i -> i.getUserId().equals(userId))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Connection not found"));
        String trimmed = nickname == null ? "" : nickname.trim();
        item.setNickname(trimmed.isEmpty() ? null : trimmed);
        itemRepo.save(item);
        return connectionView(item);
    }

    /**
     * Friendly label: the user's nickname when set, else the institution name
     * when known (captured at link time), else the connection's account names
     * (max 3), else a trimmed item id.
     */
    private String connectionLabel(PlaidItem item) {
        if (item.getNickname() != null && !item.getNickname().isBlank()) {
            return item.getNickname();
        }
        if (item.getInstitutionName() != null && !item.getInstitutionName().isBlank()) {
            long count = accountRepo.findByItemIdIn(List.of(item.getId())).size();
            return count > 0
                    ? item.getInstitutionName() + " · " + count + (count == 1 ? " account" : " accounts")
                    : item.getInstitutionName();
        }
        List<String> names = accountRepo.findByItemIdIn(List.of(item.getId())).stream()
                .map(a -> {
                    if (a.getNickname() != null && !a.getNickname().isBlank()) return a.getNickname();
                    if (a.getOfficialName() != null && !a.getOfficialName().isBlank()) return a.getOfficialName();
                    return a.getName();
                })
                .filter(n -> n != null && !n.isBlank())
                .distinct()
                .toList();
        if (names.isEmpty()) {
            String id = item.getItemId();
            return "Connection \u2026" + (id != null && id.length() > 4 ? id.substring(id.length() - 4) : id);
        }
        return names.size() > 3
                ? String.join(", ", names.subList(0, 3)) + " +" + (names.size() - 3)
                : String.join(", ", names);
    }

    /**
     * Daily transactions pass: EVERY connected item gets its transactions
     * pulled (when the institution provides them) — regardless of the
     * per-connection investments toggle or account visibility. Hidden and
     * "inactive" connections still need their transactions in the ledger;
     * balances refresh as a side effect of the same call. Per-item error
     * containment: one broken item (re-link required, no product consent)
     * never stops the others.
     */
    public void syncTransactionsDaily() {
        for (PlaidItem item : itemRepo.findAll()) {
            try {
                SyncResult res = self.getObject().syncItem(item);
                if (res.added() == 0 && res.modified() == 0 && res.removed() == 0) {
                    self.getObject().bootstrapIfEmpty(item);
                }
                log.info("Daily transaction sync: item {} +{} ~{} -{}", item.getItemId(),
                        res.added(), res.modified(), res.removed());
            } catch (Exception e) {
                log.warn("Daily transaction sync failed for item {}: {}",
                        item.getItemId(), describePlaidError(item, e));
            }
        }
    }

    /**
     * True when this connection belongs to Robinhood. Robinhood's Plaid feed
     * starts reporting EXTENDED-HOURS prices shortly after 4 PM ET instead of
     * the 4:00 PM close (user decision 2026-12-25), so its daily sync runs at
     * 4:05 PM ET (see HoldingsScheduler) and is EXCLUDED from the 5 PM pass —
     * otherwise the later sync would overwrite the closing prices with
     * extended-hours quotes. Matched case-insensitively on the institution
     * name Plaid reports in item metadata.
     */
    public static boolean isRobinhoodItem(PlaidItem item) {
        String name = item.getInstitutionName();
        return name != null && name.toLowerCase(java.util.Locale.ROOT).contains("robinhood");
    }

    /** Daily job: investments-only sync across every enabled item that has
     *  investment accounts, EXCEPT Robinhood — those sync in the earlier
     *  4:05 PM ET pass because their feed drifts to extended-hours prices
     *  after the close. */
    public void syncInvestmentsDaily() {
        for (PlaidItem item : itemRepo.findAll()) {
            if (!item.isDailySync()) {
                log.info("Daily investments sync skipped for connection {} (disabled on Tracking page)",
                        item.getItemId());
                continue;
            }
            if (isRobinhoodItem(item)) {
                log.info("Daily investments sync skipped for Robinhood connection {} (handled by the 4:05 PM ET pass)",
                        item.getItemId());
                continue;
            }
            boolean hasInvestments = accountRepo.findByItemIdIn(List.of(item.getId())).stream()
                    .anyMatch(a -> isInvestmentAccount(a.getAccountType(), a.getSubtype()));
            if (!hasInvestments) continue;
            syncInvestmentsForItem(item, "Daily");
        }
    }

    /**
     * 4:05 PM ET pass: investments sync for ROBINHOOD connections only
     * (user decision 2026-12-25). Robinhood shows extended-hours trading
     * prices after the close instead of the 4:00 PM close like everyone else,
     * so the sync must happen right after the close, before the feed drifts.
     * Everything else stays on the 5:00 PM schedule. The 7 PM / 9 PM retry
     * passes need no change: a successful 4:05 sync is logged as OK, so
     * Robinhood is skipped there by the same-day check.
     */
    public void syncInvestmentsRobinhoodEarly() {
        for (PlaidItem item : itemRepo.findAll()) {
            if (!item.isDailySync()) continue;
            if (!isRobinhoodItem(item)) continue;
            boolean hasInvestments = accountRepo.findByItemIdIn(List.of(item.getId())).stream()
                    .anyMatch(a -> isInvestmentAccount(a.getAccountType(), a.getSubtype()));
            if (!hasInvestments) continue;
            syncInvestmentsForItem(item, "4:05 PM Robinhood");
        }
    }

    /**
     * Follow-up pass (7 PM / 9 PM ET) of the investments sync: same work, but
     * ONLY for connections that have NOT had a SUCCESSFUL holdings sync today
     * (user decision 2026-12-24: "only call if Plaid did not sync
     * successfully for that account").
     *
     * Staleness used to be measured by holding price dates — invalid once the
     * market-data refresh can stamp holdings current on its own (Yahoo is the
     * price source of truth). The payload log is the honest signal: no OK
     * /investments/holdings/get response for this item since midnight ET →
     * the sync didn't happen (or only failed attempts were logged — HTTP
     * errors, PARSE_ERROR) → retry it. A successful earlier sync today means
     * NO Plaid call at all, however stale the vendor's data looks: prices are
     * Yahoo's job now.
     */
    public void syncInvestmentsIfStale() {
        ZoneId ny = ZoneId.of("America/New_York");
        LocalDate today = LocalDate.now(ny);
        Instant midnightEt = today.atStartOfDay(ny).toInstant();
        for (PlaidItem item : itemRepo.findAll()) {
            if (!item.isDailySync()) continue;
            List<Account> accounts = accountRepo.findByItemIdIn(List.of(item.getId()));
            boolean hasInvestments = accounts.stream()
                    .anyMatch(a -> isInvestmentAccount(a.getAccountType(), a.getSubtype()));
            if (!hasInvestments) continue;
            boolean syncedToday = logRepo.existsByItemIdAndEndpointAndCreatedAtAfterAndHttpStatus(
                    item.getItemId(), "/investments/holdings/get", midnightEt, "OK");
            if (!syncedToday) {
                syncInvestmentsForItem(item, "Stale-retry");
            } else {
                log.info("Investments retry skipped for connection {} — holdings already synced successfully today ({})",
                        item.getItemId(), today);
            }
        }
    }

    /** Balances (committed first) then holdings for one item — shared by the
     *  daily pass, the stale-retry passes, and any future caller. */
    private void syncInvestmentsForItem(PlaidItem item, String label) {
        try {
            int n = self.getObject().syncInvestmentBalances(item); // commits before holdings
            log.debug("{} investment balance sync: {} accounts for item {}", label, n, item.getItemId());
        } catch (Exception e) {
            log.warn("{} investment balance sync failed for item {}: {}", label, item.getItemId(), e.getMessage());
        }
        try {
            holdingsService.syncForItem(item);
        } catch (Exception e) {
            log.warn("{} holdings sync failed for item {}: {}", label, item.getItemId(), e.getMessage());
        }
        recalcInvestmentBalances();
    }

    /** Called from the webhook receiver; runs off the request thread. */
    @Async
    public void syncItemByItemIdAsync(String itemId) {
        itemRepo.findByItemId(itemId).ifPresentOrElse(this::syncItem,
                () -> log.warn("Webhook for unknown Plaid item {}", itemId));
    }

    private void upsertAccounts(PlaidItem item, List<PlaidAccount> accounts) {
        for (PlaidAccount pa : accounts) {
            Account account = accountRepo
                    .findByPlaidAccountIdAndUserId(pa.accountId(), item.getUserId())
                    .orElseGet(() -> {
                        Account na = new Account();
                        na.setPlaidAccountId(pa.accountId());
                        na.setUserId(item.getUserId());
                        na.setItemId(item.getId());
                        na.setSource("PLAID");   // NOT NULL column — was missing,
                        return na;               // broke every Plaid account insert
                    });
            account.setName(pa.name());
            account.setOfficialName(pa.officialName());
            account.setMask(pa.mask());
            account.setAccountType(pa.type());
            account.setSubtype(pa.subtype());
            account.setCurrency(pa.currency() != null ? pa.currency() : "USD");
            if (pa.balances() != null) {
                account.setCurrentBalance(parseMoney(pa.balances().current()));
                account.setAvailableBalance(parseMoney(pa.balances().available()));
                account.setCreditLimit(parseMoney(pa.balances().limit()));
            }
            account.setUpdatedAt(Instant.now());
            accountRepo.save(account);
        }
    }

    private int applyTransactions(PlaidItem item, List<PlaidTransaction> txns) {
        if (txns == null) return 0;
        int count = 0;
        for (PlaidTransaction t : txns) {
            if (t.transactionId() == null || t.amount() == null) continue;
            Account account = accountRepo
                    .findByPlaidAccountIdAndUserId(t.accountId(), item.getUserId())
                    .orElse(null);
            if (account == null) continue;
            AccountTransaction txn = txnRepo
                    .findByUserIdAndPlaidTransactionId(item.getUserId(), t.transactionId())
                    .orElseGet(() -> {
                        AccountTransaction nt = new AccountTransaction();
                        nt.setUserId(item.getUserId());
                        nt.setPlaidTransactionId(t.transactionId());
                        return nt;
                    });
            txn.setAccountId(account.getId());
            txn.setAmount(BigDecimal.valueOf(t.amount()));
            try {
                txn.setTxnDate(LocalDate.parse(t.date()));
            } catch (Exception e) {
                txn.setTxnDate(LocalDate.now());
            }
            txn.setName(t.name());
            txn.setMerchantName(t.merchantName());
            txn.setCategory(t.category() != null ? String.join(", ", t.category()) : null);
            txn.setPending(Boolean.TRUE.equals(t.pending()));
            txnRepo.save(txn);
            // Pending -> posted handoff: some institutions (Robinhood
            // credit-card payments, verified 2026-12-21 payload) deliver the
            // confirmed transaction under a NEW transaction_id carrying
            // pending_transaction_id = the old pending row's id, and send no
            // `removed` update for it. Drop the superseded pending row here
            // or the same payment shows twice (one pending, one posted).
            if (t.pendingTransactionId() != null
                    && !t.pendingTransactionId().equals(t.transactionId())) {
                AccountTransaction superseded = txnRepo
                        .findByUserIdAndPlaidTransactionId(item.getUserId(), t.pendingTransactionId())
                        .orElse(null);
                if (superseded != null && !superseded.getId().equals(txn.getId())) {
                    txnRepo.delete(superseded);
                    log.info("Pending transaction {} superseded by posted {} — removed the stale pending row",
                            t.pendingTransactionId(), t.transactionId());
                }
            }
            count++;
        }
        return count;
    }

    private int removeTransactions(List<RemovedTransaction> removed, Long userId) {
        if (removed == null) return 0;
        for (RemovedTransaction r : removed) {
            txnRepo.deleteByUserIdAndPlaidTransactionId(userId, r.transactionId());
        }
        return removed.size();
    }

    private static BigDecimal parseMoney(String value) {
        if (value == null || value.isBlank()) return null;
        try {
            return new BigDecimal(value);
        } catch (NumberFormatException e) {
            return null;
        }
    }
}