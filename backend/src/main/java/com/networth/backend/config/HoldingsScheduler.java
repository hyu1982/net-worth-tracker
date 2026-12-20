package com.networth.backend.config;

import com.networth.backend.service.AppSettingsService;
import com.networth.backend.service.MarketDataService;
import com.networth.backend.service.PlaidService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Daily INVESTMENTS-ONLY sync after the US market close on weekdays
 * (8:30 PM Eastern): refreshes investment/HSA account balances and
 * records each security's closing price for the day.
 *
 * Runs at 8:30 PM rather than right after the 4:00 PM close because
 * institutions post end-of-day prices hours later — a 4:30 PM run often
 * still received the PREVIOUS day's institution_price from Plaid.
 *
 * Bank accounts, checking transactions, and credit cards are NOT touched —
 * those only update via a manual full Sync or Plaid webhooks.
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

    public HoldingsScheduler(PlaidService plaidService,
                             MarketDataService marketDataService,
                             AppSettingsService settings) {
        this.plaidService = plaidService;
        this.marketDataService = marketDataService;
        this.settings = settings;
    }

    @Scheduled(cron = "0 30 20 * * MON-FRI", zone = "America/New_York")
    public void recordDailyPrices() {
        // Plaid side is per-connection: syncInvestmentsDaily() skips connections
        // disabled on the Tracking page (plaid_item.daily_sync).
        log.info("Daily investments-only sync starting");
        plaidService.syncInvestmentsDaily();
        log.info("Daily investments-only sync finished");

        // Transactions for EVERY connection, toggle- and visibility-independent:
        // the transaction ledger must stay complete even for hidden or
        // "inactive" connections (per-item error containment inside).
        log.info("Daily transaction sync starting");
        plaidService.syncTransactionsDaily();
        log.info("Daily transaction sync finished");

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