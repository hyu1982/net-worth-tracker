package com.networth.backend.service;

import com.networth.backend.domain.Account;
import com.networth.backend.domain.Holding;
import com.networth.backend.domain.HoldingLot;
import com.networth.backend.domain.HoldingPriceHistory;
import com.networth.backend.domain.MetalHolding;
import com.networth.backend.domain.StockTracking;
import com.networth.backend.domain.Security;
import com.networth.backend.domain.SecurityDividend;
import com.networth.backend.domain.SecuritySplit;
import com.networth.backend.domain.UserSecurityTracking;
import com.networth.backend.dto.MarketDataDto.BackfillResult;
import com.networth.backend.dto.MarketDataDto.DividendCategoryGroup;
import com.networth.backend.dto.MarketDataDto.DividendIncomeReport;
import com.networth.backend.dto.MarketDataDto.QuoteView;
import com.networth.backend.dto.TrackingDto.TrackingItemView;
import com.networth.backend.dto.MarketDataDto.SearchHitView;
import com.networth.backend.dto.MarketDataDto;
import com.networth.backend.dto.MarketDataDto.SymbolView;
import com.networth.backend.dto.MarketDataDto.DividendIncomeRow;
import com.networth.backend.repo.AccountRepository;
import com.networth.backend.repo.AppUserRepository;
import com.networth.backend.repo.HoldingLotRepository;
import com.networth.backend.repo.HoldingPriceHistoryRepository;
import com.networth.backend.repo.MetalHoldingRepository;
import com.networth.backend.repo.HoldingRepository;
import com.networth.backend.repo.SecurityDividendRepository;
import com.networth.backend.repo.SecurityRepository;
import com.networth.backend.repo.SecuritySplitRepository;
import com.networth.backend.repo.UserSecurityTrackingRepository;
import com.networth.backend.service.MarketDataProvider.DividendPoint;
import com.networth.backend.service.MarketDataProvider.MarketData;
import com.networth.backend.service.MarketDataProvider.PricePoint;
import com.networth.backend.service.MarketDataProvider.SplitPoint;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.Comparator;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Keeps holding_price_history and security_dividend up to date from the
 * configured MarketDataProvider. Tracked universe = every symbol that has a
 * position somewhere, plus all index/benchmark securities.
 */
@Service
public class MarketDataService {

    private static final Logger log = LoggerFactory.getLogger(MarketDataService.class);
    private static final long PROVIDER_THROTTLE_MS = 300;

    private final SecurityRepository securityRepo;
    private final HoldingRepository holdingRepo;
    private final HoldingPriceHistoryRepository historyRepo;
    private final SecurityDividendRepository dividendRepo;
    private final SecuritySplitRepository splitRepo;
    private final AccountRepository accountRepo;
    private final HoldingLotRepository lotRepo;
    private final MetalHoldingRepository metalRepo;
    private final com.networth.backend.repo.StockTrackingRepository stockTrackingRepo;
    private final UserSecurityTrackingRepository trackingRepo;
    private final AppUserRepository userRepo;
    private final MarketDataProvider provider;
    private final FinnhubClient finnhub;
    private final AppSettingsService appSettings;
    private final InvestmentBalanceService investmentBalances;

    /**
     * Splits whose ex-date is within this many days are auto-applied to manual
     * portfolios. Older splits (e.g. discovered during a first backfill) are
     * recorded but NOT applied, so positions bought after a historical split
     * are never wrongly multiplied.
     */
    @Value("${app.marketdata.split-window-days:30}")
    private int splitWindowDays;

    /**
     * Stored daily closes for one symbol within [from, to] — feeds the
     * symbol-history page. Symbol is NOT unique in the registry; the first
     * row wins (newest price history comes with the oldest row in practice,
     * see SecurityRepository). Unknown symbol → empty list, never an error.
     */
    public List<MarketDataDto.PricePointView> symbolHistory(String symbol, LocalDate from, LocalDate to) {
        return securityRepo.findAllBySymbolIgnoreCaseOrderByIdAsc(symbol).stream().findFirst()
                .map(sec -> historyRepo
                        .findBySecurityIdInAndPriceDateBetweenOrderByPriceDateAsc(
                                List.of(sec.getId()), from, to)
                        .stream()
                        .map(h -> new MarketDataDto.PricePointView(h.getPriceDate(), h.getPrice()))
                        .toList())
                .orElse(List.of());
    }

    public MarketDataService(SecurityRepository securityRepo,
                             HoldingRepository holdingRepo,
                             HoldingPriceHistoryRepository historyRepo,
                             SecurityDividendRepository dividendRepo,
                             SecuritySplitRepository splitRepo,
                             AccountRepository accountRepo,
                             HoldingLotRepository lotRepo,
                             MetalHoldingRepository metalRepo,
                             com.networth.backend.repo.StockTrackingRepository stockTrackingRepo,
                             UserSecurityTrackingRepository trackingRepo,
                             AppUserRepository userRepo,
                             MarketDataProvider provider,
                             FinnhubClient finnhub,
                             AppSettingsService appSettings,
                             InvestmentBalanceService investmentBalances) {
        this.securityRepo = securityRepo;
        this.holdingRepo = holdingRepo;
        this.historyRepo = historyRepo;
        this.dividendRepo = dividendRepo;
        this.splitRepo = splitRepo;
        this.accountRepo = accountRepo;
        this.lotRepo = lotRepo;
        this.provider = provider;
        this.metalRepo = metalRepo;
        this.stockTrackingRepo = stockTrackingRepo;
        this.trackingRepo = trackingRepo;
        this.userRepo = userRepo;
        this.finnhub = finnhub;
        this.appSettings = appSettings;
        this.investmentBalances = investmentBalances;
    }

    /**
     * On-demand quote snapshot for the whole tracked universe (positions +
     * daily-check indices). Display-only: nothing is written to price
     * history. Called only from the live snapshot page.
     *
     * Source order per symbol: FINNHUB first (when an API key is configured —
     * faster and more complete for US listings), Yahoo Finance as the
     * fallback for anything Finnhub cannot answer (crypto pairs, indices,
     * rate limits, bad key). Each quote is tagged with its `source`.
     *
     * `onlySymbols` (nullable, upper-case) narrows the run to specific
     * tickers — per-account refresh on the live snapshot page.
     */
    public List<QuoteView> currentQuotes(Set<String> onlySymbols) {
        List<QuoteView> out = new ArrayList<>();
        String finnhubKey = appSettings.finnhubApiKey();
        boolean finnhubDone = false; // set after a rate-limit signal: stop hitting Finnhub
        int finnhubHits = 0;
        int yahooHits = 0;
        // Crypto lives on its own page — securities held ONLY in crypto-
        // exchange accounts (BTC, ETH…) get no live quote here.
        Set<Long> cryptoAccountIds = accountRepo.findAll().stream()
                .filter(a -> "crypto exchange".equals(a.getSubtype())
                        || "Crypto".equalsIgnoreCase(a.getInvestmentCategory()))
                .map(Account::getId)
                .collect(Collectors.toSet());
        Map<Long, List<Holding>> holdingsBySecurity = holdingRepo.findAll().stream()
                .collect(Collectors.groupingBy(Holding::getSecurityId));
        for (Security security : trackedSecurities()) {
            if (onlySymbols != null && (security.getSymbol() == null
                    || !onlySymbols.contains(security.getSymbol().toUpperCase()))) {
                continue; // not part of this refresh request
            }
            // Cash-classified positions (explicitly marked by the user —
            // money-market funds, sweep balances) are not worth a live
            // quote: their value is ~$1 by definition. Skip both feeds.
            if (Boolean.TRUE.equals(security.getCash())) continue;
            List<Holding> held = holdingsBySecurity.get(security.getId());
            if (held != null && !held.isEmpty() && cryptoAccountIds.containsAll(
                    held.stream().map(Holding::getAccountId).toList())) {
                continue; // crypto-only security — the Crypto page owns it
            }
            String symbol = security.getSymbol();
            try {
                if (finnhubKey != null && !finnhubDone) {
                    FinnhubClient.Result fr = finnhub.quote(symbol, finnhubKey);
                    if (fr.rateLimited()) {
                        finnhubDone = true;
                        log.info("Finnhub rate limit hit during snapshot — remaining symbols go to Yahoo");
                    } else if (fr.quote() != null) {
                        FinnhubClient.Quote q = fr.quote();
                        String asOf = q.asOf() != null
                                ? q.asOf().atZone(java.time.ZoneId.of("America/New_York"))
                                        .toLocalDateTime().toString()
                                : null;
                        out.add(new QuoteView(symbol, security.getName(),
                                q.current(), q.previousClose(), q.changePct(), asOf, "finnhub"));
                        finnhubHits++;
                        continue;
                    }
                }
                // Yahoo fallback
                MarketDataProvider.Quote quote = provider.quote(symbol);
                if (quote != null && quote.price() != null) {
                    BigDecimal changePct = quote.previousClose() != null && quote.previousClose().signum() != 0
                            ? quote.price().subtract(quote.previousClose())
                                    .multiply(BigDecimal.valueOf(100))
                                    .divide(quote.previousClose(), 2, RoundingMode.HALF_UP)
                            : null;
                    String asOf = quote.asOfEpochSecond() != null
                            ? Instant.ofEpochSecond(quote.asOfEpochSecond())
                                    .atZone(java.time.ZoneId.of("America/New_York"))
                                    .toLocalDateTime().toString()
                            : null;
                    out.add(new QuoteView(symbol, security.getName(),
                            quote.price(), quote.previousClose(), changePct, asOf, "yahoo"));
                    yahooHits++;
                }
                Thread.sleep(PROVIDER_THROTTLE_MS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                break;
            } catch (Exception e) {
                log.warn("Quote snapshot failed for {}: {}", symbol, e.getMessage());
            }
        }
        log.info("Live snapshot quotes: {} via Finnhub, {} via Yahoo", finnhubHits, yahooHits);
        return out;
    }

    /** Free-text symbol search (name or ticker) via the market data provider. */
    public List<SearchHitView> searchSymbols(String raw) {
        String q = raw == null ? "" : raw.trim();
        if (q.isBlank() || q.length() > 40 || !q.matches("[A-Za-z0-9 .^&'\\-]+")) {
            return List.of();
        }
        return provider.search(q).stream()
                .map(h -> new SearchHitView(h.symbol(), h.name(), h.exchange(), h.type()))
                .toList();
    }

    /**
     * Bare coin roots: when someone types "BTC" they mean bitcoin (BTC-USD),
     * not the unrelated stock/ETF tickers that happen to use the same letters
     * (e.g. the Grayscale Bitcoin Mini Trust ETF). Everything else resolves
     * ticker-first.
     */
    private static final Set<String> CRYPTO_ROOTS = Set.of(
            "BTC", "ETH", "SOL", "DOGE", "XRP", "ADA", "LTC", "BNB",
            "DOT", "AVAX", "LINK", "UNI", "SHIB", "TRX", "ATOM");

    /**
     * Resolve free text to the exact Yahoo symbol: crypto roots map to their
     * -USD pairs, otherwise direct ticker lookup first, falling back to a
     * name search ("bitcoin" -> BTC-USD). Returns valid=false when nothing matches.
     */
    public SymbolView resolveSymbol(String raw) {
        String symbol = raw == null ? "" : raw.trim().toUpperCase();
        if (CRYPTO_ROOTS.contains(symbol)) {
            String pair = symbol + "-USD";
            SymbolView pairInfo = lookupSymbol(pair);
            return pairInfo.valid() ? pairInfo : new SymbolView(true, pair, null, null, null);
        }
        SymbolView direct = lookupSymbol(raw);
        if (direct.valid()) return direct;
        for (SearchHitView hit : searchSymbols(raw)) {
            return new SymbolView(true, hit.symbol(), hit.name(), null, hit.exchange());
        }
        return new SymbolView(false, symbol, null, null, null);
    }

    /**
     * Validate a ticker against the market data provider (Yahoo). Returns
     * valid=false for unknown/malformed symbols instead of throwing.
     */
    public SymbolView lookupSymbol(String raw) {
        String symbol = raw == null ? "" : raw.trim().toUpperCase();
        if (!symbol.matches("[A-Z0-9.^=\\-]{1,12}")) {
            return new SymbolView(false, symbol, null, null, null);
        }
        try {
            MarketDataProvider.SymbolInfo info = provider.lookup(symbol);
            return new SymbolView(info.valid(), symbol, info.name(), info.lastPrice(), info.exchange());
        } catch (RuntimeException e) {
            log.warn("Symbol lookup failed for {}: {}", symbol, e.getMessage());
            return new SymbolView(false, symbol, null, null, null);
        }
    }

    /**
     * Securities included in the daily refresh / snapshots: anything with a
     * position somewhere or flagged as an index, minus the ones EVERY user
     * excluded via their Tracking settings page. One fetch serves all users
     * (prices are shared global data — union semantics).
     */
    private List<Security> trackedSecurities() {
        List<Long> heldIds = holdingRepo.findAll().stream()
                .map(Holding::getSecurityId)
                .distinct()
                .toList();
        List<Security> out = new ArrayList<>();
        if (!heldIds.isEmpty()) {
            securityRepo.findAllById(heldIds).stream()
                    .filter(s -> s.getSymbol() != null && !s.getSymbol().isBlank())
                    .filter(s -> trackedByAnyUser(s.getId()))
                    .forEach(out::add);
        }
        securityRepo.findByIndexTrue().stream()
                .filter(s -> s.getSymbol() != null && !s.getSymbol().isBlank())
                .filter(s -> trackedByAnyUser(s.getId()))
                .filter(s -> out.stream().noneMatch(o -> o.getId().equals(s.getId())))
                .forEach(out::add);
        // Precious metals get the same daily treatment (respecting tracking)
        metalRepo.findAll().stream()
                .map(MetalHolding::getSecurityId)
                .filter(id -> out.stream().noneMatch(o -> o.getId().equals(id)))
                .forEach(id -> securityRepo.findById(id)
                        .filter(s -> trackedByAnyUser(s.getId()))
                        .ifPresent(out::add));
        // Manual stock-ledger symbols too — their ledger math needs live prices
        stockTrackingRepo.findAll().stream()
                .map(StockTracking::getSecurityId)
                .filter(id -> out.stream().noneMatch(o -> o.getId().equals(id)))
                .forEach(id -> securityRepo.findById(id)
                        .filter(s -> trackedByAnyUser(s.getId()))
                        .ifPresent(out::add));
        // Cash-classified symbols (user-labeled: money-market funds, sweep/
        // currency rows) are skipped by the Yahoo sync (user decision
        // 2026-12-24): their price is ~$1 by definition, Yahoo adds nothing —
        // and rows like CUR:USD 404 there every night, the sync's only
        // recurring error. Same rule the Live Snapshot quote path already
        // applies. Plaid's daily sync keeps these positions' dates fresh.
        out.removeIf(s -> Boolean.TRUE.equals(s.getCash()));
        return out;
    }

    /**
     * A symbol is refreshed when at least one user tracks it. Users without
     * an explicit row default to "tracked", so a symbol is skipped only when
     * EVERY user has explicitly excluded it.
     */
    private boolean trackedByAnyUser(Long securityId) {
        long total = userRepo.count();
        if (total == 0) return true; // fresh instance — keep legacy behavior
        return trackingRepo.countBySecurityIdAndTrackedFalse(securityId) < total;
    }

    /**
     * Everything eligible for tracking (has a position or is an index), with
     * THIS USER's include/exclude preference — powers the Tracking page.
     * A missing preference row means "tracked" (the default).
     */
    public List<TrackingItemView> listTrackable(Long userId) {
        List<Long> accountIds = accountRepo.findByUserId(userId).stream().map(Account::getId).toList();
        List<Holding> holdings = accountIds.isEmpty() ? List.of()
                : holdingRepo.findByAccountIdIn(accountIds);
        Map<Long, Long> positionCounts = holdings.stream()
                .collect(Collectors.groupingBy(Holding::getSecurityId, Collectors.counting()));
        java.util.Set<Long> metalSecurityIds = metalRepo.findByUserIdOrderByIdAsc(userId).stream()
                .map(MetalHolding::getSecurityId)
                .collect(Collectors.toSet());
        Map<Long, Boolean> prefs = trackingRepo.findByUserId(userId).stream()
                .collect(Collectors.toMap(UserSecurityTracking::getSecurityId,
                        UserSecurityTracking::isTracked));
        List<Security> candidates = new ArrayList<>(securityRepo.findAll());
        return candidates.stream()
                .filter(s -> s.getSymbol() != null && !s.getSymbol().isBlank())
                .filter(s -> s.isIndex() || positionCounts.containsKey(s.getId())
                        || metalSecurityIds.contains(s.getId()))
                .sorted(Comparator.comparing(Security::getSymbol,
                        Comparator.nullsLast(String.CASE_INSENSITIVE_ORDER)))
                .map(s -> new TrackingItemView(s.getId(), s.getSymbol(), s.getName(),
                        s.getSecurityType(), s.isIndex(), prefs.getOrDefault(s.getId(), true),
                        positionCounts.getOrDefault(s.getId(), 0L).intValue()))
                .toList();
    }

    /** Include/exclude a symbol from the daily refresh + snapshots (per user). */
    @Transactional
    public void setTracked(Long userId, Long securityId, boolean tracked) {
        securityRepo.findById(securityId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Security not found"));
        UserSecurityTracking row = trackingRepo.findByUserIdAndSecurityId(userId, securityId)
                .orElseGet(() -> {
                    UserSecurityTracking r = new UserSecurityTracking();
                    r.setUserId(userId);
                    r.setSecurityId(securityId);
                    return r;
                });
        row.setTracked(tracked);
        trackingRepo.save(row);
    }

    /** Fetch full history for all tracked symbols and upsert prices + dividends. */
    @Transactional
    public BackfillResult backfill(LocalDate from) {
        LocalDate to = LocalDate.now();
        int pricePoints = 0;
        int dividendCount = 0;
        List<String> adjustments = new ArrayList<>();
        List<String> errors = new ArrayList<>();
        List<Security> securities = trackedSecurities();
        boolean[] finnhubDone = { false };
        int finnhubFilled = 0;

        for (Security security : securities) {
            try {
                MarketData data = provider.fetch(security.getSymbol(), from, to);
                List<PricePoint> points = new ArrayList<>(data.prices());
                if (points.stream().noneMatch(p -> p.date().equals(to))) {
                    BigDecimal fh = finnhubSameDayClose(security, to, finnhubDone);
                    if (fh != null) {
                        points.add(new PricePoint(to, fh));
                        finnhubFilled++;
                        log.info("Finnhub same-day fallback filled {} = {} for {}", to, fh, security.getSymbol());
                    }
                }
                pricePoints += upsertPrices(security, points);
                dividendCount += upsertDividends(security, data.dividends());
                adjustments.addAll(applySplits(security, data.splits()));
                Thread.sleep(PROVIDER_THROTTLE_MS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                errors.add(security.getSymbol() + ": interrupted");
                break;
            } catch (Exception e) {
                String msg = security.getSymbol() + ": " + shortMessage(e);
                log.warn("Market data backfill failed for {}", security.getSymbol(), e);
                errors.add(msg);
            }
        }
        int holdingsUpdated = refreshHoldingPrices(securities);
        log.info("Market data backfill ({} -> {}): {} symbols, {} price points, {} dividends, {} adjustments, {} holdings repriced, {} errors",
                from, to, securities.size(), pricePoints, dividendCount, adjustments.size(), holdingsUpdated, errors.size());
        return new BackfillResult(securities.size(), pricePoints, dividendCount, adjustments, errors);
    }

    /**
     * After a price-history refresh, sync each holding's cached latest price.
     *
     * Price source of truth per symbol — YAHOO IS THE TRUTH for stock prices
     * (user decision 2026-12-24: "I want to use Yahoo Finance as the stock
     * price source of truth as Plaid is intentionally showing data that is a
     * day old for certain vendors"):
     *  1. PLAID-account holdings (stocks/ETFs/indices/MMFs) take the newest
     *     stored close whenever it is at least as recent as the holding's
     *     stamp — a same-day Plaid quote that differs from Yahoo's settled
     *     close LOSES, and a vendor-serving-a-day-old-price stamp is
     *     overwritten the moment Yahoo's real close lands. Only when the
     *     holding is stamped NEWER than anything stored (Yahoo missed the
     *     symbol or a night) does the Plaid quote stand.
     *     CRYPTO is exempt: Plaid's spot close is its series there (Yahoo's
     *     UTC-day crypto bars are a different convention); crypto keeps the
     *     strictly-newer correction rule.
     *  2. Any OTHER holding (manual/imported, e.g. HSBC) whose symbol is
     *     covered by a Plaid account follows that Plaid institution quote —
     *     one price per symbol across the app — UNLESS the newest stored
     *     close is newer than that quote (Yahoo truth again).
     *  3. Symbols Plaid does not cover fall back to Yahoo: the newest price
     *     history point, applied only when newer than what the holding
     *     carries (or when it has no price yet).
     *
     * Affected accounts' balances are then recalculated, so the investments
     * page, account lists and net worth reflect fresh prices without waiting
     * for the next Plaid sync.
     */
    private int refreshHoldingPrices(List<Security> securities) {
        int updated = 0;
        Set<Long> touchedAccounts = new java.util.HashSet<>();
        Map<String, Holding> plaidBySymbol = plaidInstitutionPrices();
        for (Security s : securities) {
            List<HoldingPriceHistory> hist = null; // lazily fetched for the Yahoo path
            for (Holding h : holdingRepo.findBySecurityId(s.getId())) {
                Account acct = accountRepo.findById(h.getAccountId()).orElse(null);
                if (acct != null && "PLAID".equals(acct.getSource())) {
                    // Yahoo-truth for Plaid-account positions (crypto excepted
                    // — it keeps the strictly-newer rule; see the class docs
                    // above). NOT added to touchedAccounts here: Plaid account
                    // balances are recomputed by InvestmentBalanceService
                    // right after this pass (and recalcAccountBalance would
                    // overwrite them with bare position sums, eating cash).
                    if (hist == null) {
                        hist = historyRepo.findBySecurityIdInOrderByPriceDateDesc(List.of(s.getId()));
                    }
                    boolean applied = isCrypto(s)
                            ? applyNewerHistoryPoint(h, hist)
                            : applyYahooClose(h, hist);
                    if (applied) {
                        updated++;
                    }
                    continue;
                }
                String sym = s.getSymbol() == null ? null
                        : s.getSymbol().toUpperCase(java.util.Locale.ROOT);
                Holding plaidSide = sym == null ? null : plaidBySymbol.get(sym);
                if (plaidSide != null && plaidSide.getPrice() != null) {
                    if (hist == null) {
                        hist = historyRepo.findBySecurityIdInOrderByPriceDateDesc(List.of(s.getId()));
                    }
                    // Yahoo truth: when the newest stored close is NEWER than
                    // the Plaid quote this holding would follow, the history
                    // wins (falls through to the Yahoo path below).
                    boolean yahooNewer = !isCrypto(s)
                            && !hist.isEmpty() && hist.get(0).getPrice() != null
                            && (plaidSide.getPriceAsOf() == null
                                || hist.get(0).getPriceDate().isAfter(plaidSide.getPriceAsOf()));
                    if (!yahooNewer) {
                        // Plaid covers this symbol and Yahoo has nothing newer
                        // — the institution quote is the price here.
                        boolean changed = h.getPrice() == null
                                || plaidSide.getPrice().compareTo(h.getPrice()) != 0
                                || (plaidSide.getPriceAsOf() != null
                                    && !plaidSide.getPriceAsOf().equals(h.getPriceAsOf()));
                        if (changed) {
                            h.setPrice(plaidSide.getPrice());
                            if (plaidSide.getPriceAsOf() != null) h.setPriceAsOf(plaidSide.getPriceAsOf());
                            h.setUpdatedAt(Instant.now());
                            holdingRepo.save(h);
                            updated++;
                            touchedAccounts.add(h.getAccountId());
                        }
                        continue;
                    }
                }
                // Yahoo backup path — symbols no Plaid account covers.
                if (hist == null) {
                    hist = historyRepo.findBySecurityIdInOrderByPriceDateDesc(List.of(s.getId()));
                }
                if (applyNewerHistoryPoint(h, hist)) {
                    updated++;
                    touchedAccounts.add(h.getAccountId());
                }
            }
        }
        touchedAccounts.forEach(this::recalcAccountBalance);
        // Prices are now corrected — recompute the Plaid investment accounts'
        // true balances from positions × prices + cash (user decision
        // 2026-12-24: accurate balances everywhere). Best-effort: a failure
        // here must not fail the market-data refresh.
        try {
            int rebalanced = investmentBalances.recalculateAllPlaidInvestmentAccounts();
            if (rebalanced > 0) {
                log.info("True balances recomputed for {} Plaid investment account(s) after price refresh", rebalanced);
            }
        } catch (Exception e) {
            log.warn("Investment balance recalculation after price refresh failed: {}", e.getMessage());
        }
        return updated;
    }

    private static boolean isCrypto(Security s) {
        return "cryptocurrency".equalsIgnoreCase(s.getSecurityType());
    }

    /**
     * Yahoo-as-truth application for stock prices: the newest stored close
     * wins whenever it is AT LEAST AS RECENT as the holding's stamp (or the
     * holding has no price/date yet) — a same-day Plaid quote that differs
     * from Yahoo's settled close loses, which is exactly the vendors that
     * "intentionally show a day old" price through Plaid. A holding stamped
     * newer than anything stored (Yahoo missed it) keeps its Plaid quote.
     * `histDesc` is newest-first. True when the holding changed.
     */
    private boolean applyYahooClose(Holding h, List<HoldingPriceHistory> histDesc) {
        if (histDesc.isEmpty() || histDesc.get(0).getPrice() == null) return false;
        HoldingPriceHistory latest = histDesc.get(0);
        boolean noStamp = h.getPrice() == null || h.getPriceAsOf() == null;
        if (!noStamp && h.getPriceAsOf().isAfter(latest.getPriceDate())) return false;
        if (!noStamp
                && h.getPrice().compareTo(latest.getPrice()) == 0
                && h.getPriceAsOf().isEqual(latest.getPriceDate())) return false; // already Yahoo's
        h.setPrice(latest.getPrice());
        h.setPriceAsOf(latest.getPriceDate());
        h.setUpdatedAt(Instant.now());
        holdingRepo.save(h);
        return true;
    }

    /**
     * Apply the newest stored price point to a holding when it is strictly
     * newer than what the holding carries (or the holding has no price /
     * date yet). `histDesc` is newest-first. True when the holding changed.
     */
    private boolean applyNewerHistoryPoint(Holding h, List<HoldingPriceHistory> histDesc) {
        if (histDesc.isEmpty() || histDesc.get(0).getPrice() == null) return false;
        HoldingPriceHistory latest = histDesc.get(0);
        boolean missing = h.getPrice() == null || h.getPriceAsOf() == null;
        boolean newerPoint = h.getPriceAsOf() != null
                && latest.getPriceDate().isAfter(h.getPriceAsOf());
        if (!missing && !newerPoint) return false;
        h.setPrice(latest.getPrice());
        h.setPriceAsOf(latest.getPriceDate());
        h.setUpdatedAt(Instant.now());
        holdingRepo.save(h);
        return true;
    }

    /**
     * Representative institution quote per symbol, taken from holdings in
     * PLAID accounts. Deterministic: the newest price date wins; a tie goes
     * to the oldest (first) security row, so the same quote is picked every
     * run even when institutions value a symbol slightly differently.
     */
    private Map<String, Holding> plaidInstitutionPrices() {
        Set<Long> plaidAccountIds = accountRepo.findAll().stream()
                .filter(a -> "PLAID".equals(a.getSource()))
                .map(Account::getId)
                .collect(Collectors.toSet());
        if (plaidAccountIds.isEmpty()) return Map.of();
        Map<String, Holding> best = new LinkedHashMap<>();
        for (Holding h : holdingRepo.findAll()) {
            if (!plaidAccountIds.contains(h.getAccountId()) || h.getPrice() == null) continue;
            Security s = securityRepo.findById(h.getSecurityId()).orElse(null);
            if (s == null || s.getSymbol() == null || s.getSymbol().isBlank()) continue;
            String sym = s.getSymbol().toUpperCase(java.util.Locale.ROOT);
            Holding cur = best.get(sym);
            if (cur == null || isFresherQuote(h, cur)) best.put(sym, h);
        }
        return best;
    }

    private boolean isFresherQuote(Holding candidate, Holding current) {
        LocalDate cd = candidate.getPriceAsOf();
        LocalDate ud = current.getPriceAsOf();
        if (cd == null) return false;
        if (ud == null) return true;
        int cmp = cd.compareTo(ud);
        if (cmp != 0) return cmp > 0;
        return candidate.getSecurityId() < current.getSecurityId();
    }

    /**
     * Fetch and upsert price/dividend history for a single symbol.
     * Used when a new index is added to the watchlist so it has data immediately.
     * Returns the number of price points stored.
     */
    @Transactional
    public int backfillSymbol(String symbol, LocalDate from) {
        try {
            // symbol is not globally unique — take the oldest match deterministically
            Security security = securityRepo.findAllBySymbolIgnoreCaseOrderByIdAsc(symbol)
                    .stream().findFirst().orElse(null);
            if (security == null) return 0;
            // Cash-classified symbols are not worth a Yahoo fetch (same rule
            // as the tracked-universe skip in trackedSecurities()).
            if (Boolean.TRUE.equals(security.getCash())) return 0;
            MarketData data = provider.fetch(security.getSymbol(), from, LocalDate.now());
            int points = upsertPrices(security, data.prices());
            upsertDividends(security, data.dividends());
            return points;
        } catch (Exception e) {
            log.warn("Backfill failed for watchlist symbol {}: {}", symbol, e.getMessage());
            return 0;
        }
    }

    /** Daily job: refresh the last week for every tracked symbol (idempotent upserts). */
    public void dailyUpdate() {
        LocalDate to = LocalDate.now();
        LocalDate from = to.minusDays(7);
        List<Security> securities = trackedSecurities();
        boolean[] finnhubDone = { false }; // set after a Finnhub rate-limit signal: stop for the batch
        int finnhubFilled = 0;
        for (Security security : securities) {
            try {
                MarketData data = provider.fetch(security.getSymbol(), from, to);
                List<PricePoint> points = new ArrayList<>(data.prices());
                if (points.stream().noneMatch(p -> p.date().equals(to))) {
                    BigDecimal fh = finnhubSameDayClose(security, to, finnhubDone);
                    if (fh != null) {
                        points.add(new PricePoint(to, fh));
                        finnhubFilled++;
                        log.info("Finnhub same-day fallback filled {} = {} for {}", to, fh, security.getSymbol());
                    }
                }
                upsertPrices(security, points);
                upsertDividends(security, data.dividends());
                for (String note : applySplits(security, data.splits())) {
                    log.info("Split auto-adjustment: {}", note);
                }
                Thread.sleep(PROVIDER_THROTTLE_MS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return;
            } catch (Exception e) {
                log.warn("Daily market data update failed for {}: {}", security.getSymbol(), e.getMessage());
            }
        }
        if (finnhubFilled > 0) {
            log.info("Finnhub same-day fallback filled {} symbol(s) Yahoo was missing for {}", finnhubFilled, to);
        }
        int holdingsUpdated = refreshHoldingPrices(securities);
        log.info("Daily market data update finished ({} -> {}), {} holdings repriced", from, to, holdingsUpdated);
    }

    /**
     * Finnhub fallback for a same-day close (2026-12-22): Yahoo's chart feed
     * often has no bar for the just-finished session in the early evening ET,
     * leaving the nightly refresh a day behind for stocks. When the provider's fetch
     * has no point for `day`, a Finnhub quote stands in as the close — but
     * only past the guards in {@link #sameDayCloseGuard}. Returns the close,
     * or null when unavailable/not applicable. `rateLimited[0]` is set when
     * Finnhub says stop for the rest of the batch (free tier ~60/min).
     */
    private BigDecimal finnhubSameDayClose(Security security, LocalDate day, boolean[] rateLimited) {
        if (rateLimited[0]) return null;
        // Crypto stays Yahoo-only: Finnhub's free /quote returns JUNK for
        // crypto tickers ("BTC" -> $20.79 for a ~$45K asset — the same bogus
        // ~$20/$13 values a 2026-12 import bug wrote 1,192 rows of). Yahoo
        // covers crypto 24/7 anyway, so the fallback has nothing to add there.
        if ("cryptocurrency".equalsIgnoreCase(security.getSecurityType())) return null;
        String key = appSettings.finnhubApiKey();
        if (key == null || key.isBlank()) return null;
        FinnhubClient.Result fr = finnhub.quote(security.getSymbol(), key);
        if (fr.rateLimited()) {
            rateLimited[0] = true;
            log.info("Finnhub rate limit hit during daily refresh — remaining symbols skip the same-day fallback");
            return null;
        }
        BigDecimal lastClose = historyRepo
                .findFirstBySecurityIdOrderByPriceDateDesc(security.getId())
                .map(HoldingPriceHistory::getPrice)
                .orElse(null);
        return sameDayCloseGuard(fr.quote(), day, lastClose, security.getSymbol());
    }

    /**
     * Pure decision for the Finnhub same-day fallback — is this quote
     * acceptable as `day`'s close? Guards:
     *  - quote present, timestamped, positive price;
     *  - the trade timestamp falls on `day` in America/New_York (a stale or
     *    holiday quote must never be mislabeled as today's close);
     *  - within ±50% of the last stored close, when one exists (circuit
     *    breaker against bad feeds — rejections are logged, never silent).
     */
    static BigDecimal sameDayCloseGuard(FinnhubClient.Quote q, LocalDate day,
                                        BigDecimal lastClose, String symbol) {
        if (q == null || q.asOf() == null || q.current() == null || q.current().signum() <= 0) return null;
        if (!q.asOf().atZone(ZoneId.of("America/New_York")).toLocalDate().equals(day)) {
            log.info("Finnhub same-day fallback skipped {} — quote is from {} ET, not {}",
                    symbol, q.asOf().atZone(ZoneId.of("America/New_York")).toLocalDate(), day);
            return null;
        }
        if (lastClose != null && lastClose.signum() > 0) {
            double drift = q.current().subtract(lastClose).abs()
                    .divide(lastClose, 6, RoundingMode.HALF_UP).doubleValue();
            if (drift > 0.5) {
                log.warn("Finnhub same-day fallback REJECTED {} — quote {} vs last close {} ({} drift), "
                                + "feed looks wrong; Yahoo bar may arrive on a later refresh",
                        symbol, q.current(), lastClose, String.format("%.1f%%", drift * 100));
                return null;
            }
        }
        return q.current();
    }

    /**
     * Dividend income report for a date range, broken out by investment
     * account category (e.g. "Brokerage (Taxable)", "Roth IRA"). Each row is
     * one dividend payment applied to one account's position, so the same
     * symbol held in two accounts shows up separately.
     */
    public DividendIncomeReport income(Long userId, LocalDate from, LocalDate to) {
        // Scoped to the calling user's accounts (multi-tenancy). Crypto-exchange
        // accounts stay OUT: the Crypto area owns them (user decision
        // 2026-12-24) — this is the /investments Dividends page, and Plaid's
        // ETH "staking rewards" rows surfaced there as dividend income.
        List<Long> accountIds = accountRepo.findByUserId(userId).stream()
                .filter(a -> !("crypto exchange".equals(a.getSubtype())
                        || "Crypto".equalsIgnoreCase(a.getInvestmentCategory())))
                .map(Account::getId).toList();
        List<Holding> holdings = accountIds.isEmpty() ? List.of()
                : holdingRepo.findByAccountIdIn(accountIds);
        if (holdings.isEmpty()) {
            return new DividendIncomeReport(from.toString(), to.toString(),
                    BigDecimal.ZERO, List.of());
        }
        Map<Long, Account> accountsById = accountRepo
                .findAllById(holdings.stream().map(Holding::getAccountId).distinct().toList())
                .stream()
                .filter(Account::isVisible) // hidden accounts stay out of reports
                .collect(Collectors.toMap(Account::getId, a -> a));
        Map<Long, Security> securitiesById = securityRepo
                .findAllById(holdings.stream().map(Holding::getSecurityId).distinct().toList())
                .stream()
                .collect(Collectors.toMap(Security::getId, s -> s));
        if (securitiesById.isEmpty()) {
            return new DividendIncomeReport(from.toString(), to.toString(),
                    BigDecimal.ZERO, List.of());
        }

        Map<Long, List<SecurityDividend>> dividendsBySecurity = dividendRepo
                .findBySecurityIdInAndExDateBetweenOrderByExDateDesc(
                        List.copyOf(securitiesById.keySet()), from, to)
                .stream()
                .collect(Collectors.groupingBy(SecurityDividend::getSecurityId));

        BigDecimal totalIncome = BigDecimal.ZERO;
        Map<String, List<DividendIncomeRow>> rowsByCategory = new LinkedHashMap<>();
        for (Holding h : holdings) {
            Account account = accountsById.get(h.getAccountId());
            Security s = securitiesById.get(h.getSecurityId());
            if (account == null || s == null || h.getQuantity() == null) continue;
            List<SecurityDividend> divs = dividendsBySecurity.getOrDefault(h.getSecurityId(), List.of());
            if (divs.isEmpty()) continue;

            String category = account.getInvestmentCategory() != null
                    && !account.getInvestmentCategory().isBlank()
                    ? account.getInvestmentCategory()
                    : account.getName();
            String accountName = account.getNickname() != null && !account.getNickname().isBlank()
                    ? account.getNickname()
                    : account.getName();

            List<DividendIncomeRow> rows = rowsByCategory.computeIfAbsent(category, k -> new ArrayList<>());
            for (SecurityDividend d : divs) {
                BigDecimal income = d.getAmount().multiply(h.getQuantity()).setScale(2, RoundingMode.HALF_UP);
                totalIncome = totalIncome.add(income);
                rows.add(new DividendIncomeRow(accountName, s.getSymbol(), s.getName(),
                        d.getExDate().toString(), d.getAmount(), h.getQuantity(), income));
            }
        }

        List<DividendCategoryGroup> groups = rowsByCategory.entrySet().stream()
                .map(e -> {
                    List<DividendIncomeRow> rows = e.getValue();
                    rows.sort(Comparator.comparing(DividendIncomeRow::exDate, Comparator.reverseOrder()));
                    BigDecimal groupTotal = rows.stream()
                            .map(DividendIncomeRow::estimatedIncome)
                            .reduce(BigDecimal.ZERO, BigDecimal::add)
                            .setScale(2, RoundingMode.HALF_UP);
                    return new DividendCategoryGroup(e.getKey(), groupTotal, rows);
                })
                .sorted(Comparator.comparing(DividendCategoryGroup::category, String.CASE_INSENSITIVE_ORDER))
                .toList();

        return new DividendIncomeReport(from.toString(), to.toString(),
                totalIncome.setScale(2, RoundingMode.HALF_UP), groups);
    }

    // ==================== helpers ====================

    private int upsertPrices(Security security, List<PricePoint> prices) {
        int count = 0;
        for (PricePoint p : prices) {
            HoldingPriceHistory php = historyRepo
                    .findBySecurityIdAndPriceDate(security.getId(), p.date())
                    .orElseGet(() -> {
                        HoldingPriceHistory np = new HoldingPriceHistory();
                        np.setSecurityId(security.getId());
                        np.setPriceDate(p.date());
                        return np;
                    });
            php.setPrice(p.close());
            historyRepo.save(php);
            count++;
        }
        return count;
    }

    /**
     * Records split events and auto-adjusts share counts on MANUAL portfolios
     * for recent splits (within splitWindowDays). Handles forward splits
     * (10:1 -> shares x10) and reverse splits (1:10 -> shares /10).
     * Cost basis totals are unchanged by splits, so P&L stays correct.
     */
    private List<String> applySplits(Security security, List<SplitPoint> splits) {
        List<String> notes = new ArrayList<>();
        if (splits == null || splits.isEmpty()) return notes;

        for (SplitPoint s : splits) {
            SecuritySplit row = splitRepo.findBySecurityIdAndExDate(security.getId(), s.exDate())
                    .orElseGet(() -> {
                        SecuritySplit ns = new SecuritySplit();
                        ns.setSecurityId(security.getId());
                        ns.setExDate(s.exDate());
                        return ns;
                    });
            row.setNumerator(s.numerator());
            row.setDenominator(s.denominator());
            row.setRatio(s.ratio() != null ? s.ratio()
                    : s.numerator().stripTrailingZeros().toPlainString() + ":"
                      + s.denominator().stripTrailingZeros().toPlainString());
            splitRepo.save(row);

            boolean recent = s.exDate().isAfter(LocalDate.now().minusDays(splitWindowDays));
            if (row.getAppliedAt() != null || !recent) continue;

            List<Account> manualAccounts = accountRepo.findBySourceOrderById("MANUAL");
            if (manualAccounts.isEmpty()) continue;
            Set<Long> manualIds = manualAccounts.stream().map(Account::getId)
                    .collect(Collectors.toSet());

            BigDecimal factor = s.numerator().divide(s.denominator(), 6, RoundingMode.HALF_UP);
            int adjusted = 0;
            Set<Long> touchedAccounts = new java.util.LinkedHashSet<>();
            for (Holding h : holdingRepo.findBySecurityId(security.getId())) {
                if (!manualIds.contains(h.getAccountId()) || h.getQuantity() == null) continue;
                h.setQuantity(h.getQuantity().multiply(factor).setScale(6, RoundingMode.HALF_UP));
                h.setUpdatedAt(Instant.now());
                holdingRepo.save(h);
                // Keep purchase lots in sync so re-aggregation stays correct
                for (HoldingLot lot : lotRepo.findByAccountIdAndSecurityIdOrderByPurchaseDateAsc(
                        h.getAccountId(), security.getId())) {
                    if (lot.getQuantity() != null) {
                        lot.setQuantity(lot.getQuantity().multiply(factor).setScale(6, RoundingMode.HALF_UP));
                        lotRepo.save(lot);
                    }
                }
                touchedAccounts.add(h.getAccountId());
                adjusted++;
            }
            if (adjusted > 0) {
                row.setAppliedAt(Instant.now());
                splitRepo.save(row);
                touchedAccounts.forEach(this::recalcAccountBalance);
                notes.add(security.getSymbol() + " " + row.getRatio()
                        + ": adjusted " + adjusted + " manual position(s) x"
                        + factor.stripTrailingZeros().toPlainString());
            }
        }
        return notes;
    }

    private void recalcAccountBalance(Long accountId) {
        accountRepo.findById(accountId).ifPresent(account -> {
            BigDecimal total = holdingRepo.findByAccountIdIn(List.of(accountId)).stream()
                    .map(h -> h.getQuantity() != null && h.getPrice() != null
                            ? h.getQuantity().multiply(h.getPrice())
                            : BigDecimal.ZERO)
                    .reduce(BigDecimal.ZERO, BigDecimal::add)
                    .setScale(2, RoundingMode.HALF_UP);
            account.setCurrentBalance(total);
            account.setUpdatedAt(Instant.now());
            accountRepo.save(account);
        });
    }

    private int upsertDividends(Security security, List<DividendPoint> dividends) {
        int count = 0;
        for (DividendPoint d : dividends) {
            SecurityDividend sd = dividendRepo
                    .findBySecurityIdAndExDate(security.getId(), d.exDate())
                    .orElseGet(() -> {
                        SecurityDividend ns = new SecurityDividend();
                        ns.setSecurityId(security.getId());
                        ns.setExDate(d.exDate());
                        return ns;
                    });
            sd.setAmount(d.amountPerShare());
            dividendRepo.save(sd);
            count++;
        }
        return count;
    }

    private static String shortMessage(Exception e) {
        String m = String.valueOf(e.getMessage()).replaceAll("\\s+", " ");
        return m.length() > 120 ? m.substring(0, 120) : m;
    }
}