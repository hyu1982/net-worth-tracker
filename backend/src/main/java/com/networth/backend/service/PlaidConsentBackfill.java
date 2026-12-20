package com.networth.backend.service;

import com.networth.backend.domain.PlaidItem;
import com.networth.backend.domain.SyncPayloadLog;
import com.networth.backend.repo.PlaidItemRepository;
import com.networth.backend.repo.SyncPayloadLogRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.OffsetDateTime;
import java.util.regex.Matcher;

/**
 * Startup backfill for connection consent expirations: for every connection
 * without a stored value, scan its newest payload-log bodies (offline — zero
 * Plaid calls) for a consent_expiration_time. Live syncs keep the value fresh
 * via {@link PlaidAudit}; this only seeds connections linked before the field
 * existed. No-op per item once a value is stored; connections Plaid reports
 * with no expiry simply stay null.
 */
@Component
public class PlaidConsentBackfill implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(PlaidConsentBackfill.class);

    private final PlaidItemRepository itemRepo;
    private final SyncPayloadLogRepository logRepo;

    public PlaidConsentBackfill(PlaidItemRepository itemRepo, SyncPayloadLogRepository logRepo) {
        this.itemRepo = itemRepo;
        this.logRepo = logRepo;
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        for (PlaidItem item : itemRepo.findAll()) {
            if (item.getConsentExpiration() != null) continue;
            for (SyncPayloadLog entry : logRepo.findTop50ByItemIdOrderByIdDesc(item.getItemId())) {
                String body = entry.getResponseBody();
                if (body == null || !body.contains("consent_expiration_time")) continue;
                Matcher m = PlaidAudit.CONSENT_EXPIRATION.matcher(body);
                if (!m.find()) continue;
                try {
                    item.setConsentExpiration(OffsetDateTime.parse(m.group(1)));
                    itemRepo.save(item);
                    log.info("Backfilled consent expiration {} for connection {}",
                            m.group(1), item.getItemId());
                    break;
                } catch (RuntimeException e) {
                    log.debug("Unparseable consent expiration in log #{}: {}", entry.getId(), e.getMessage());
                }
            }
        }
    }
}