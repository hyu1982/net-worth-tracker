package com.networth.backend.service;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.networth.backend.config.PlaidProperties;
import com.networth.backend.domain.Account;
import com.networth.backend.domain.Holding;
import com.networth.backend.domain.HoldingLot;
import com.networth.backend.domain.HoldingPriceHistory;
import com.networth.backend.domain.PlaidItem;
import com.networth.backend.domain.Security;
import com.networth.backend.repo.AccountRepository;
import com.networth.backend.repo.HoldingPriceHistoryRepository;
import com.networth.backend.repo.HoldingRepository;
import com.networth.backend.repo.PlaidItemRepository;
import com.networth.backend.repo.SecurityRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.client.RestClient;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Pulls stock/bond holdings + securities from Plaid's /investments/holdings/get
 * and records one price point per security per trading day (price_as_of from
 * Plaid), which powers daily performance tracking.
 */
@Service
public class PlaidHoldingsService {

    private static final Logger log = LoggerFactory.getLogger(PlaidHoldingsService.class);
    private static final Set<String> INVESTMENT_TYPES = Set.of("investment", "broker");

    private final RestClient http;
    private final PlaidProperties props;
    private final PlaidItemRepository itemRepo;
    private final AccountRepository accountRepo;
    private final SecurityRepository securityRepo;
    private final HoldingRepository holdingRepo;
    private final HoldingPriceHistoryRepository historyRepo;
    private final PlaidAudit audit;

    private final com.networth.backend.repo.HoldingLotRepository lotRepo;

    public PlaidHoldingsService(PlaidProperties props,
                                PlaidItemRepository itemRepo,
                                AccountRepository accountRepo,
                                SecurityRepository securityRepo,
                                HoldingRepository holdingRepo,
                                HoldingPriceHistoryRepository historyRepo,
                                com.networth.backend.repo.HoldingLotRepository lotRepo,
                                PlaidAudit audit) {
        this.props = props;
        this.itemRepo = itemRepo;
        this.accountRepo = accountRepo;
        this.securityRepo = securityRepo;
        this.holdingRepo = holdingRepo;
        this.historyRepo = historyRepo;
        this.lotRepo = lotRepo;
        this.audit = audit;
        this.http = RestClient.builder().baseUrl(props.getBaseUrl()).build();
    }

    public record InvestmentsHoldingsResponse(List<PlaidHolding> holdings, List<PlaidSecurity> securities) {}

    public record PlaidHolding(
            @JsonProperty("account_id") String accountId,
            @JsonProperty("security_id") String securityId,
            Double quantity,
            @JsonProperty("cost_basis") Double costBasis,
            @JsonProperty("institution_price") Double institutionPrice,
            @JsonProperty("institution_price_as_of") String priceAsOf,
            @JsonProperty("tax_lots") List<PlaidTaxLot> taxLots) {}

    /**
     * One purchase lot from Plaid's /investments/holdings/get. Robinhood and
     * some other institutions return the full per-purchase history here
     * (date + quantity + price) — that is what powers "when did I buy this"
     * views. Schwab/Fidelity/Wells currently return NO tax lots at all
     * (institution coverage), so lots stay empty for them.
     */
    public record PlaidTaxLot(
            @JsonProperty("original_purchase_datetime") String purchaseDatetime,
            @JsonProperty("acquired_date") String acquiredDate,
            Double quantity,
            @JsonProperty("purchase_price") Double purchasePrice,
            Double costBasis,
            @JsonProperty("position_type") String positionType) {}

    /**
     * Plaid names the ticker differently per institution: most send
     * ticker_exchange_symbol, Robinhood sends ticker_symbol (and uses
     * type/subtype instead of security_type). All variants are mapped;
     * resolution picks the first non-blank.
     */
    public record PlaidSecurity(
            @JsonProperty("security_id") String securityId,
            String symbol,
            @JsonProperty("ticker_exchange_symbol") String tickerExchangeSymbol,
            @JsonProperty("ticker_symbol") String tickerSymbol,
            String name,
            @JsonProperty("security_type") String securityType,
            String type,
            /**
             * Plaid's own last-close price + date. Institutions like
             * Robinhood report these for EVERY security even when no ticker
             * is exposed — recording them gives symbol-less positions a
             * daily price series (previous close vs today's institution
             * price) without Yahoo at all.
             */
            @JsonProperty("close_price") Double closePrice,
            @JsonProperty("close_price_as_of") String closePriceAsOf) {}

    /** Runs in its own transaction so a failure cannot taint the caller's. */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void syncForItem(PlaidItem item) {
        Map<String, Object> body = Map.of(
                "client_id", props.getClientId(),
                "secret", props.getClientSecret(),
                "access_token", item.getAccessToken());

        InvestmentsHoldingsResponse resp = audit.post(http, "/investments/holdings/get", item.getItemId(), body, InvestmentsHoldingsResponse.class);
        if (resp == null) return;
        applyPayload(item, resp);
    }

    /**
     * Applies an ALREADY-FETCHED holdings payload (live fetch or a replayed
     * sync_payload_log entry) through the exact same pipeline. Public +
     * transactional so other services (payload replay) can call it through
     * the proxy. IMPORTANT: account lookups here only see COMMITTED rows —
     * callers must run this AFTER the item's account upserts have committed,
     * otherwise a freshly linked item's accounts are invisible and every
     * holding is silently skipped (the Robinhood first-sync bug).
     */
    @Transactional
    public int applyPayload(PlaidItem item, InvestmentsHoldingsResponse resp) {
        Map<String, Security> securitiesByKey = new HashMap<>();
        if (resp.securities() != null) {
            for (PlaidSecurity ps : resp.securities()) {
                if (ps.securityId() == null) continue;
                Security s = securityRepo.findBySecurityId(ps.securityId()).orElseGet(() -> {
                    Security ns = new Security();
                    ns.setSecurityId(ps.securityId());
                    return ns;
                });
                String sym = firstNonBlank(ps.symbol(), ps.tickerExchangeSymbol(), ps.tickerSymbol());
                // A manually assigned symbol wins — never clobber the user's mapping
                if (sym != null && !sym.isBlank() && !s.isSymbolManual()) s.setSymbol(sym.toUpperCase());
                if (ps.name() != null) s.setName(ps.name());
                String stype = firstNonBlank(ps.securityType(), ps.type());
                if (stype != null) s.setSecurityType(stype);
                securityRepo.save(s);
                // Record Plaid's own close price as a price point (date-keyed,
                // idempotent). The holdings loop below records institution
                // prices and wins for the same date. Together the two give
                // every position a >=2-day series -> daily % moves, even with
                // no ticker and no Yahoo data.
                recordPricePoint(s, ps.closePrice() != null ? BigDecimal.valueOf(ps.closePrice()) : null,
                        parseDate(ps.closePriceAsOf()));
                securitiesByKey.put(ps.securityId(), s);
            }
        }

        if (resp.holdings() == null) return 0;
        int count = 0;
        int totalLots = 0;
        for (PlaidHolding ph : resp.holdings()) {
            if (ph.accountId() == null || ph.securityId() == null) continue;
            Account account = accountRepo
                    .findByPlaidAccountIdAndUserId(ph.accountId(), item.getUserId())
                    .orElse(null);
            Security security = securitiesByKey.get(ph.securityId());
            if (security == null) {
                security = securityRepo.findBySecurityId(ph.securityId()).orElse(null);
            }
            if (account == null || security == null) continue;

            final Account acct = account;
            // Direct match on (account, Plaid security) first. If the user
            // already tracks the SAME SYMBOL in this account under a different
            // security row (manually added position, or a Fidelity tax-lot CSV
            // import), update THAT row instead — otherwise every sync spawns a
            // duplicate holding next to the manual one.
            Holding h = holdingRepo.findByAccountIdAndSecurityId(acct.getId(), security.getId())
                    .orElse(null);
            Security sec = security;
            boolean manualRow = false;
            if (h == null) {
                ManualPosition mp = findManualPosition(acct.getId(), security.getSymbol());
                if (mp != null) {
                    h = mp.holding();
                    sec = mp.security();
                    manualRow = true;
                }
            }
            if (h == null) {
                h = new Holding();
                h.setAccountId(acct.getId());
                h.setSecurityId(sec.getId());
            }
            if (ph.quantity() != null) h.setQuantity(BigDecimal.valueOf(ph.quantity()));
            // Cost basis: the institution owns it for Plaid-managed rows, but
            // never overwrite a manually managed position's basis — that comes
            // from the user's cost-basis CSV uploads (Fidelity provides none
            // through Plaid), and the position is lot-driven by design.
            if (!manualRow && ph.costBasis() != null) h.setCostBasis(BigDecimal.valueOf(ph.costBasis()));
            if (ph.institutionPrice() != null) h.setPrice(BigDecimal.valueOf(ph.institutionPrice()));
            if (ph.priceAsOf() != null) {
                try {
                    h.setPriceAsOf(LocalDate.parse(ph.priceAsOf()));
                } catch (Exception ignored) {
                }
            }
            h.setUpdatedAt(Instant.now());
            holdingRepo.save(h);

            // Record one price point per security per trading day.
            // Plaid's price_as_of IS the trading day, so this is idempotent
            // and naturally skips weekends/holidays.
            recordPricePoint(sec, h.getPrice(), h.getPriceAsOf());

            // Purchase lots (Plaid "tax_lots"): the per-purchase date/qty/price
            // history — powers "when did I buy this" on the investments page.
            // Institutions differ: Robinhood sends the full history back to
            // 2011; Schwab/Fidelity/Wells send none at all. Manual rows skip
            // this: their lots are the user's uploaded truth.
            if (!manualRow) {
                totalLots += upsertTaxLots(acct, sec, ph.taxLots());
            }
            count++;
        }
        if (count > 0) {
            log.info("Applied {} holdings (+{} purchase lots) for Plaid item {}", count, totalLots, item.getItemId());
        }
        return count;
    }

    /**
     * Insert Plaid tax lots that aren't stored yet. Idempotent: a lot matching
     * an existing row on (date, quantity, price) is skipped, so replays and
     * daily syncs never duplicate. Manual lots are untouched unless they
     * happen to match exactly — which is the point: same purchase, same row.
     */
    private int upsertTaxLots(Account acct, Security sec, List<PlaidTaxLot> taxLots) {
        if (taxLots == null || taxLots.isEmpty()) return 0;
        List<HoldingLot> existing = new java.util.ArrayList<>(
                lotRepo.findByAccountIdAndSecurityIdOrderByPurchaseDateAsc(acct.getId(), sec.getId()));
        int added = 0;
        for (PlaidTaxLot tl : taxLots) {
            if (tl.quantity() == null || tl.quantity() <= 0) continue;
            LocalDate parsed = parseDate(tl.purchaseDatetime());
            if (parsed == null) parsed = parseDate(tl.acquiredDate());
            if (parsed == null) continue;
            final LocalDate d = parsed;
            BigDecimal qty = BigDecimal.valueOf(tl.quantity());
            BigDecimal pps = tl.purchasePrice() != null ? BigDecimal.valueOf(tl.purchasePrice()) : null;
            boolean dup = existing.stream().anyMatch(l -> l.getPurchaseDate().equals(d)
                    && l.getQuantity().compareTo(qty) == 0
                    && ((l.getPricePerShare() == null && pps == null)
                        || (l.getPricePerShare() != null && pps != null
                            && l.getPricePerShare().compareTo(pps) == 0)));
            if (dup) continue;
            HoldingLot lot = new HoldingLot();
            lot.setAccountId(acct.getId());
            lot.setSecurityId(sec.getId());
            lot.setPurchaseDate(d);
            lot.setQuantity(qty);
            lot.setPricePerShare(pps);
            lot.setCreatedAt(Instant.now());
            lotRepo.save(lot);
            existing.add(lot);
            added++;
        }
        return added;
    }

    /** A holding found via the same-symbol fallback, with its security. */
    private record ManualPosition(Holding holding, Security security) {}

    /**
     * Finds the existing position in `accountId` for `symbol` — a manually
     * added row (MAN-/demo- security) or a tax-lot CSV import (FID-).
     * Deterministic: the oldest security row with that symbol wins, matching
     * the reuse rule in the manual-entry and import paths.
     */
    private ManualPosition findManualPosition(Long accountId, String symbol) {
        if (symbol == null || symbol.isBlank()) return null;
        List<Holding> candidates = holdingRepo.findByAccountIdIn(List.of(accountId));
        if (candidates.isEmpty()) return null;
        List<Long> securityIds = candidates.stream().map(Holding::getSecurityId).distinct().toList();
        Map<Long, Security> securityById = new HashMap<>();
        for (Security s : securityRepo.findAllById(securityIds)) securityById.put(s.getId(), s);
        return candidates.stream()
                .map(h -> Map.entry(h, securityById.get(h.getSecurityId())))
                .filter(e -> e.getValue() != null && symbol.equalsIgnoreCase(e.getValue().getSymbol()))
                .min(Map.Entry.comparingByValue(
                        java.util.Comparator.comparingLong(Security::getId)))
                .map(e -> new ManualPosition(e.getKey(), e.getValue()))
                .orElse(null);
    }

    private static String firstNonBlank(String... values) {
        for (String v : values) {
            if (v != null && !v.isBlank()) return v;
        }
        return null;
    }

    private static LocalDate parseDate(String iso) {
        if (iso == null || iso.isBlank()) return null;
        try {
            // accepts both plain dates and full ISO datetimes (2025-07-31T00:00:00Z)
            return LocalDate.parse(iso.length() > 10 ? iso.substring(0, 10) : iso);
        } catch (Exception e) {
            return null;
        }
    }

    /** Upsert one (security, date) price point — idempotent, skips invalid input. */
    private void recordPricePoint(Security sec, BigDecimal price, LocalDate date) {
        if (sec == null || price == null || price.signum() <= 0 || date == null) return;
        try {
            HoldingPriceHistory php = historyRepo
                    .findBySecurityIdAndPriceDate(sec.getId(), date)
                    .orElseGet(() -> {
                        HoldingPriceHistory np = new HoldingPriceHistory();
                        np.setSecurityId(sec.getId());
                        np.setPriceDate(date);
                        return np;
                    });
            php.setPrice(price);
            historyRepo.save(php);
        } catch (Exception e) {
            log.warn("Could not record price point for security {} on {}: {}", sec.getId(), date, e.getMessage());
        }
    }

    /** Sync holdings for every item that has investment accounts. Used by the daily scheduler. */
    public void syncForAllItems() {
        for (PlaidItem item : itemRepo.findAll()) {
            boolean hasInvestments = accountRepo.findByItemIdIn(List.of(item.getId())).stream()
                    .anyMatch(a -> INVESTMENT_TYPES.contains(a.getAccountType()));
            if (!hasInvestments) continue;
            try {
                syncForItem(item);
            } catch (Exception e) {
                log.warn("Holdings sync failed for item {}: {}", item.getItemId(), e.getMessage());
            }
        }
    }
}