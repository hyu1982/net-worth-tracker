package com.networth.backend.service;

import com.networth.backend.domain.AppUser;
import com.networth.backend.dto.SettingsDto.PruneResult;
import com.networth.backend.repo.AccountTransactionRepository;
import com.networth.backend.repo.AppUserRepository;
import com.networth.backend.repo.SyncPayloadLogRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;

/**
 * Data retention — multi-tenant (V34):
 *
 *  - Sync payload logs are GLOBAL diagnostic data: kept FOREVER by default
 *    (user request 2026-12-22 — the old hardcoded 30-day auto-prune is gone).
 *    The global `retention.payload-days` setting (0 = keep everything) gates
 *    any automatic pruning, and the manual trigger accepts an explicit
 *    payloadDays override for on-demand cleanup.
 *  - Each user's Plaid-synced transactions are pruned per that user's own
 *    `retention.days` setting (0 = keep everything, the default). The
 *    nightly job walks every user; the manual trigger prunes just the
 *    calling user.
 *
 * Never touched: manual transaction entries, holdings, purchase lots, price
 * history, net-worth history, ledger books, and everything user-entered.
 */
@Service
public class RetentionService {

    private static final Logger log = LoggerFactory.getLogger(RetentionService.class);

    private final SyncPayloadLogRepository payloadRepo;
    private final AccountTransactionRepository txnRepo;
    private final AppUserRepository userRepo;
    private final AppSettingsService settings;

    public RetentionService(SyncPayloadLogRepository payloadRepo,
                            AccountTransactionRepository txnRepo,
                            AppUserRepository userRepo,
                            AppSettingsService settings) {
        this.payloadRepo = payloadRepo;
        this.txnRepo = txnRepo;
        this.userRepo = userRepo;
        this.settings = settings;
    }

    /** Nightly prune at 3:15 AM ET — payload cap (only when configured) +
     *  every user's transactions (only when that user opted in). */
    @Scheduled(cron = "0 15 3 * * *", zone = "America/New_York")
    @Transactional
    public void pruneNightly() {
        long payloads = 0;
        int payloadDays = settings.retentionPayloadDays();
        if (payloadDays > 0) {
            payloads = payloadRepo.deleteByCreatedAtBefore(
                    Instant.now().minus(payloadDays, ChronoUnit.DAYS));
        }

        long txns = 0;
        for (AppUser user : userRepo.findAll()) {
            int days = settings.retentionDays(user.getId());
            if (days > 0) {
                txns += txnRepo.deleteByUserIdAndManualFalseAndTxnDateBefore(
                        user.getId(), LocalDate.now().minusDays(days));
            }
        }

        if (payloads > 0 || txns > 0) {
            log.info("Retention prune: discarded {} payload log(s), {} transaction(s)",
                    payloads, txns);
        }
    }

    /** Manual prune for one user (Settings page button) — same logic, one
     *  user. payloadDaysOverride (nullable) replaces the configured
     *  payload-log cutoff for this single run. */
    @Transactional
    public PruneResult pruneNow(Long userId, Integer payloadDaysOverride) {
        int payloadDays = payloadDaysOverride != null ? payloadDaysOverride : settings.retentionPayloadDays();
        long payloads = 0;
        if (payloadDays > 0) {
            payloads = payloadRepo.deleteByCreatedAtBefore(
                    Instant.now().minus(payloadDays, ChronoUnit.DAYS));
        }

        long txns = 0;
        int days = settings.retentionDays(userId);
        if (days > 0) {
            txns = txnRepo.deleteByUserIdAndManualFalseAndTxnDateBefore(
                    userId, LocalDate.now().minusDays(days));
        }
        return new PruneResult(payloads, txns);
    }
}