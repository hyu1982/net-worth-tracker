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
 *  - Sync payload logs are GLOBAL diagnostic data: always capped at
 *    {@link #DEFAULT_PAYLOAD_LOG_DAYS} (30 days), regardless of user settings.
 *  - Each user's Plaid-synced transactions are pruned per that user's own
 *    `retention.days` setting (0 = keep everything). The nightly job walks
 *    every user; the manual trigger prunes just the calling user.
 *
 * Never touched: manual transaction entries, holdings, purchase lots, price
 * history, net-worth history, ledger books, and everything user-entered.
 */
@Service
public class RetentionService {

    private static final Logger log = LoggerFactory.getLogger(RetentionService.class);
    static final int DEFAULT_PAYLOAD_LOG_DAYS = 30;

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

    /** Nightly prune at 3:15 AM ET — payload cap + every user's transactions. */
    @Scheduled(cron = "0 15 3 * * *", zone = "America/New_York")
    @Transactional
    public void pruneNightly() {
        long payloads = payloadRepo.deleteByCreatedAtBefore(
                Instant.now().minus(DEFAULT_PAYLOAD_LOG_DAYS, ChronoUnit.DAYS));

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

    /** Manual prune for one user (Settings page button) — same logic, one user. */
    @Transactional
    public PruneResult pruneNow(Long userId) {
        long payloads = payloadRepo.deleteByCreatedAtBefore(
                Instant.now().minus(DEFAULT_PAYLOAD_LOG_DAYS, ChronoUnit.DAYS));

        long txns = 0;
        int days = settings.retentionDays(userId);
        if (days > 0) {
            txns = txnRepo.deleteByUserIdAndManualFalseAndTxnDateBefore(
                    userId, LocalDate.now().minusDays(days));
        }
        return new PruneResult(payloads, txns);
    }
}