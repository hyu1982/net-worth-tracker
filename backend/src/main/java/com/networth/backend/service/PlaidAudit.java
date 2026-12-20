package com.networth.backend.service;

import com.networth.backend.domain.SyncPayloadLog;
import com.networth.backend.repo.PlaidItemRepository;
import com.networth.backend.repo.SyncPayloadLogRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.web.client.HttpStatusCodeException;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.ObjectMapper;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Executes Plaid API calls while persisting the RAW response payload for later
 * review (especially when deserialization/parsing fails).
 *
 * Secrets policy: request bodies contain the Plaid secret / access tokens, so
 * they are NEVER stored — only the endpoint, item id, status, and response.
 */
@Service
public class PlaidAudit {

    private static final Logger log = LoggerFactory.getLogger(PlaidAudit.class);
    private static final int MAX_BODY_CHARS = 500_000;

    private final SyncPayloadLogRepository repo;
    private final PlaidItemRepository itemRepo;
    private final ObjectMapper mapper;

    /** Top-level "consent_expiration_time": "<ISO-8601>" in a Plaid response (absent/null when no expiry). */
    static final Pattern CONSENT_EXPIRATION =
            Pattern.compile("\"consent_expiration_time\"\\s*:\\s*\"([^\"]+)\"");

    public PlaidAudit(SyncPayloadLogRepository repo, PlaidItemRepository itemRepo, ObjectMapper mapper) {
        this.repo = repo;
        this.itemRepo = itemRepo;
        this.mapper = mapper;
    }

    /**
     * POST to a Plaid endpoint, log the raw response, then deserialize.
     * The payload is stored even when parsing fails, so it can be inspected later.
     */
    public <T> T post(RestClient http, String endpoint, String itemId,
                      Map<String, Object> body, Class<T> type) {
        String raw;
        try {
            raw = http.post().uri(endpoint).body(body).retrieve().body(String.class);
        } catch (HttpStatusCodeException e) {
            save(itemId, endpoint, "HTTP " + e.getStatusCode().value(),
                    e.getResponseBodyAsString(), e.getMessage());
            throw e;
        } catch (RuntimeException e) {
            save(itemId, endpoint, "ERROR", null, e.getMessage());
            throw e;
        }

        T parsed;
        try {
            parsed = mapper.readValue(raw, type);
        } catch (RuntimeException e) {
            save(itemId, endpoint, "PARSE_ERROR", raw, e.getMessage());
            log.error("Failed to parse Plaid response from {} — raw payload stored in sync_payload_log", endpoint, e);
            throw e;
        }

        save(itemId, endpoint, "OK", raw, null);
        return parsed;
    }

    private void save(String itemId, String endpoint, String status, String responseBody, String errorMessage) {
        try {
            SyncPayloadLog entry = new SyncPayloadLog();
            entry.setItemId(itemId);
            entry.setEndpoint(endpoint);
            entry.setHttpStatus(status);
            entry.setResponseBody(truncate(responseBody));
            entry.setErrorMessage(truncateMessage(errorMessage));
            repo.save(entry);
            if ("OK".equals(status)) {
                captureConsentExpiration(itemId, responseBody);
            }
        } catch (Exception e) {
            // Auditing must never break the sync itself
            log.warn("Could not write payload audit log: {}", e.getMessage());
        }
    }

    /**
     * Some Plaid responses carry consent_expiration_time — the date the
     * institution's access expires and the connection must be re-linked.
     * Record it on the connection so the Plaid page can show it. Pure local
     * parsing of the response we already have — no extra Plaid calls. A null
     * value in the response ("no expiry") leaves any stored value untouched.
     */
    private void captureConsentExpiration(String itemId, String responseBody) {
        if (responseBody == null || !responseBody.contains("consent_expiration_time")) return;
        try {
            Matcher m = CONSENT_EXPIRATION.matcher(responseBody);
            if (!m.find()) return;
            OffsetDateTime expiration = OffsetDateTime.parse(m.group(1));
            itemRepo.findByItemId(itemId).ifPresent(item -> {
                item.setConsentExpiration(expiration);
                itemRepo.save(item);
            });
        } catch (Exception e) {
            log.debug("Could not capture consent expiration for {}: {}", itemId, e.getMessage());
        }
    }

    public List<SyncPayloadLog> recent(int limit) {
        return repo.findAllByOrderByIdDesc(PageRequest.of(0, Math.min(limit, 500)));
    }

    // NOTE: the old hardcoded 30-day payload prune moved to RetentionService
    // (configurable via app setting `retention.days`).

    private static String truncate(String value) {
        if (value == null) return null;
        return value.length() <= MAX_BODY_CHARS ? value : value.substring(0, MAX_BODY_CHARS) + "...[truncated]";
    }

    private static String truncateMessage(String value) {
        if (value == null) return null;
        String flat = value.replaceAll("\\s+", " ");
        return flat.length() <= 2000 ? flat : flat.substring(0, 2000);
    }
}