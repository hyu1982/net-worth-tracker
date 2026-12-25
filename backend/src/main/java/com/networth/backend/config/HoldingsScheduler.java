package com.networth.backend.config;

import com.networth.backend.service.AppSettingsService;
import com.networth.backend.service.MarketDataService;
import com.networth.backend.service.PlaidService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Weekday INVESTMENTS-ONLY syncs after the US market close, in three ET
 * passes: 5:00 PM (first — always syncs every enabled connection), then
 * 7:00 PM and 9:00 PM retries that ONLY touch connections whose newest
 * recorded price is still from a previous day. Institutions post end-of-day
 * prices at different hours (a 4:30 PM — and often even an early-evening —
 * Plaid response can still carry the PREVIOUS day's prices; verified against
 * Fidelity 401k payloads on 2026-12-22/23), so retrying late is what gets
 * same-day closes. Connections already priced for today are skipped with no
 * Plaid calls at all.
 *
 * The 5 PM pass runs the investments syncs FIRST, then the Yahoo/Finnhub
 * market-data refresh (user decision 2026-12-24, final): Plaid supplies the
 * quantities, cost basis and tax lots (and its freshest quotes), then every
 * tracked symbol goes through Yahoo — and MarketDataService.refreshHoldingPrices
 * corrects any Plaid-account position whose stamped price is older than the
 * settled close Yahoo just stored (Plaid's feeds routinely serve stale
 * prices: Fidelity echoes an old close, Wells lags two sessions — both
 * verified 2026-12-24). The 9 PM pass then runs the rest of the nightly
 * work after the last investments retry: the transaction sync (every
 * connection, toggle-independent) and the net-worth snapshots. (The old
 * standalone 8:30 PM job was removed — these three passes are the whole
 * schedule.)
 *
 * Bank accounts, checking transactions, and credit cards are NOT touched by
 * the investments passes — those only update via a manual full Sync or
 * Plaid webhooks.
 *
 * Idempotent: prices are keyed by trading day, so holidays/weekends that
 * somehow trigger a run simply overwrite the same day's point.
 */
@Component
public class HoldingsScheduler {

    private static final Logger log = LoggerFactory.getLogger(HoldingsScheduler.class);

    private final PlaidService plaidService;
    private final MarketDataService marketDataService;
    private final AppSettingsService settings;
    private final com.networth.backend.service.NetWorthService netWorthService;

    public HoldingsScheduler(PlaidService plaidService,
                             MarketDataService marketDataService,
                             AppSettingsService settings,
                             com.networth.backend.service.NetWorthService netWorthService) {
        this.plaidService = plaidService;
        this.marketDataService = marketDataService;
        this.settings = settings;
        this.netWorthService = netWorthService;
    }

    /** First pass: 5:00 PM ET — sync every enabled connection FIRST (Plaid
     *  owns quantities/cost basis/lots), then refresh the Yahoo/Finnhub price
     *  history, whose refreshHoldingPrices step corrects any position whose
     *  Plaid-stamped price is older than the settled close just stored. */
    @Scheduled(cron = "0 0 17 * * MON-FRI", zone = "America/New_York")
    public void investmentsSyncFirstPass() {
        log.info("5 PM investments sync starting (first pass — all connections)");
        plaidService.syncInvestmentsDaily();
        log.info("5 PM investments sync finished");
        log.info("5 PM market-data refresh starting (Yahoo closes + discrepancy correction)");
        refreshMarketData();
        log.info("5 PM market-data refresh finished");
    }

    /** Retry pass: 7:00 PM ET — only connections still showing a previous day's price. */
    @Scheduled(cron = "0 0 19 * * MON-FRI", zone = "America/New_York")
    public void investmentsSyncRetryEarly() {
        log.info("7 PM investments retry starting (stale connections only)");
        plaidService.syncInvestmentsIfStale();
        log.info("7 PM investments retry finished");
    }

    /** Retry pass: 9:00 PM ET — only connections still showing a previous day's
     *  price, then the rest of the nightly work (transactions, snapshots) —
     *  the former standalone 8:30 PM job, folded in here. */
    @Scheduled(cron = "0 0 21 * * MON-FRI", zone = "America/New_York")
    public void investmentsSyncRetryLate() {
        log.info("9 PM investments retry starting (stale connections only)");
        plaidService.syncInvestmentsIfStale();
        log.info("9 PM investments retry finished");
        recordNightlyData();
    }

    /** Nightly data work that used to ride the 8:30 PM job — now runs after
     *  the final investments retry at 9 PM. */
    private void recordNightlyData() {
        // Transactions for EVERY connection, toggle- and visibility-independent:
        // the transaction ledger must stay complete even for hidden or
        // "inactive" connections (per-item error containment inside).
        log.info("Daily transaction sync starting");
        plaidService.syncTransactionsDaily();
        log.info("Daily transaction sync finished");

        // Record tonight's net-worth snapshots (total + investment) now that
        // balances and prices are fresh — the dashboard history no longer
        // depends on someone visiting the page after the sync. Same upsert
        // the visit-time path uses, so a later visit that evening simply
        // rewrites today's row with (essentially) the same values.
        try {
            int snaps = netWorthService.recordAllSnapshots();
            log.info("Net worth snapshots recorded for {} user(s)", snaps);
        } catch (Exception e) {
            log.warn("Net worth snapshot recording failed: {}", e.getMessage());
        }
    }

    /** Yahoo/Finnhub price-history refresh (tracked-symbols daily job). */
    private void refreshMarketData() {
        boolean marketData = settings.dailySync().marketData();
        if (marketData) {
            try {
                marketDataService.dailyUpdate();
            } catch (Exception e) {
                log.warn("Daily market data update failed: {}", e.getMessage());
            }
        } else {
            log.info("Daily market data update skipped (disabled in Tracking settings)");
        }
    }
}