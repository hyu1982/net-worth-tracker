package com.networth.backend.service;

import com.networth.backend.domain.PlaidItem;
import com.networth.backend.domain.SyncPayloadLog;
import com.networth.backend.dto.PlaidDto.BalanceGetResponse;
import com.networth.backend.dto.PlaidDto.SyncResponse;
import com.networth.backend.dto.PlaidDto.SyncResult;
import com.networth.backend.dto.PlaidDto.TransactionsGetResponse;
import com.networth.backend.repo.PlaidItemRepository;
import com.networth.backend.repo.SyncPayloadLogRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Offline replay of stored Plaid payloads (sync_payload_log): parses every
 * OK entry for the caller's connections and pushes it through the SAME
 * upsert pipeline a live sync uses — accounts, transactions, holdings —
 * WITHOUT making a single Plaid API call.
 *
 * Use cases:
 *  - populating data after a parse/processing failure was fixed (e.g. the
 *    Robinhood holdings bug), with no re-link and no network dependency
 *  - rebuilding a dev/analysis copy of the database from logged responses
 *
 * Everything applied is idempotent (upserts keyed on Plaid ids), so replay
 * is safe to run repeatedly and on top of already-good data. Entries are
 * applied oldest-first so paginated /transactions/sync + /transactions/get
 * sequences land in order and the final cursor is the newest one.
 */
@Service
public class PayloadReplayService {

    private static final Logger log = LoggerFactory.getLogger(PayloadReplayService.class);

    /** Per-endpoint tallies + any entries that could not be applied. */
    public record ReplayResult(
            int entriesScanned,
            int entriesApplied,
            int accountsUpserted,
            int transactionsAdded,
            int transactionsModified,
            int transactionsRemoved,
            int holdingsApplied,
            List<String> errors) {}

    private final SyncPayloadLogRepository logRepo;
    private final PlaidItemRepository itemRepo;
    private final PlaidService plaidService;
    private final PlaidHoldingsService holdingsService;
    private final ObjectMapper mapper;

    public PayloadReplayService(SyncPayloadLogRepository logRepo,
                                PlaidItemRepository itemRepo,
                                PlaidService plaidService,
                                PlaidHoldingsService holdingsService,
                                ObjectMapper mapper) {
        this.logRepo = logRepo;
        this.itemRepo = itemRepo;
        this.plaidService = plaidService;
        this.holdingsService = holdingsService;
        this.mapper = mapper;
    }

    /** Replay every OK payload-log entry belonging to this user's connections. */
    public ReplayResult replayForUser(Long userId) {
        Set<String> myItemIds = itemRepo.findByUserId(userId).stream()
                .map(PlaidItem::getItemId)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet());

        int scanned = 0, applied = 0, accts = 0, added = 0, modified = 0, removed = 0, holdings = 0;
        List<String> errors = new ArrayList<>();
        Counters c = new Counters();

        // Oldest first: paginated sync/get sequences must land in order
        for (SyncPayloadLog entry : logRepo.findAllByOrderByIdAsc()) {
            if (entry.getItemId() == null || !myItemIds.contains(entry.getItemId())) continue;
            if (!"OK".equals(entry.getHttpStatus())) continue; // failed responses were never stored usable
            if (entry.getResponseBody() == null || entry.getResponseBody().isBlank()) continue;
            scanned++;

            PlaidItem item = itemRepo.findByItemId(entry.getItemId()).orElse(null);
            if (item == null) continue; // connection unlinked since the call — nothing to attach to

            try {
                applyEntry(item, entry, c);
                accts += c.accounts;
                added += c.added;
                modified += c.modified;
                removed += c.removed;
                holdings += c.holdings;
                applied++;
            } catch (Exception e) {
                String msg = "log #" + entry.getId() + " " + entry.getEndpoint() + ": "
                        + String.valueOf(e.getMessage()).replaceAll("\\s+", " ");
                log.warn("Payload replay failed for {}", msg.length() > 200 ? msg.substring(0, 200) : msg);
                errors.add(msg.length() > 200 ? msg.substring(0, 200) : msg);
            }
        }

        log.info("Payload replay for user {}: scanned {}, applied {}, +{} txns, {} accounts, {} holdings",
                userId, scanned, applied, added, accts, holdings);
        return new ReplayResult(scanned, applied, accts, added, modified, removed, holdings, errors);
    }

    /**
     * Re-run ONE stored payload entry through the pipeline — the per-row
     * "re-run" button. Idempotent like the full replay: upserts are keyed on
     * Plaid ids, so re-applying a payload never duplicates data. Zero Plaid
     * API calls — the stored response is all that's used.
     */
    public ReplayResult replayEntry(Long userId, Long logId) {
        SyncPayloadLog entry = logRepo.findById(logId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Log entry not found"));
        PlaidItem item = entry.getItemId() != null
                ? itemRepo.findByItemId(entry.getItemId()).orElse(null) : null;
        if (item == null || !item.getUserId().equals(userId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Log entry not found");
        }
        if (!"OK".equals(entry.getHttpStatus())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Only successful responses can be re-run (this one is " + entry.getHttpStatus() + ")");
        }
        if (entry.getResponseBody() == null || entry.getResponseBody().isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "This entry has no stored response body");
        }
        Counters c = new Counters();
        try {
            applyEntry(item, entry, c);
        } catch (Exception e) {
            String msg = String.valueOf(e.getMessage()).replaceAll("\\s+", " ");
            if (msg.length() > 180) msg = msg.substring(0, 180);
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Re-run failed: " + msg);
        }
        log.info("Payload re-run for user {}: entry {} ({}) applied", userId, logId, entry.getEndpoint());
        return new ReplayResult(1, 1, c.accounts, c.added, c.modified, c.removed, c.holdings, List.of());
    }

    /** Mutable tallies for one apply pass. */
    private static final class Counters {
        int accounts;
        int added;
        int modified;
        int removed;
        int holdings;
    }

    /** Apply one stored entry through the same pipeline a live sync uses. */
    private void applyEntry(PlaidItem item, SyncPayloadLog entry, Counters c) {
        switch (entry.getEndpoint()) {
            case "/accounts/balance/get" -> {
                BalanceGetResponse resp = mapper.readValue(entry.getResponseBody(), BalanceGetResponse.class);
                c.accounts += plaidService.applyAccountsPayload(item, resp != null ? resp.accounts() : null);
            }
            case "/transactions/sync" -> {
                SyncResponse resp = mapper.readValue(entry.getResponseBody(), SyncResponse.class);
                if (resp != null) {
                    SyncResult r = plaidService.applySyncPayload(item, resp);
                    c.added += r.added();
                    c.modified += r.modified();
                    c.removed += r.removed();
                    c.accounts += r.accountsUpdated();
                }
            }
            case "/transactions/get" -> {
                TransactionsGetResponse resp = mapper.readValue(entry.getResponseBody(), TransactionsGetResponse.class);
                c.added += plaidService.applyTransactionsPayload(item, resp != null ? resp.transactions() : null);
            }
            case "/investments/holdings/get" -> {
                PlaidHoldingsService.InvestmentsHoldingsResponse resp =
                        mapper.readValue(entry.getResponseBody(), PlaidHoldingsService.InvestmentsHoldingsResponse.class);
                if (resp != null) {
                    c.holdings += holdingsService.applyPayload(item, resp);
                }
            }
            default -> { /* other endpoints (link/token etc.) carry no storable data */ }
        }
    }
}