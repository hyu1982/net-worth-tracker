package com.networth.backend.web;

import com.networth.backend.domain.AppUser;
import com.networth.backend.dto.PlaidDto.ExchangeRequest;
import com.networth.backend.dto.PlaidDto.HistoryImportResult;
import com.networth.backend.dto.PlaidDto.ImportHistoryRequest;
import com.networth.backend.dto.PlaidDto.LinkTokenResponse;
import com.networth.backend.dto.PlaidDto.NicknameRequest;
import com.networth.backend.dto.PlaidDto.PlaidConnectionView;
import com.networth.backend.dto.PlaidDto.RetryResult;
import com.networth.backend.dto.PlaidDto.SyncResult;
import com.networth.backend.dto.PlaidDto.UpdateConnectionRequest;
import com.networth.backend.dto.SyncLogDto;
import com.networth.backend.config.PlaidProperties;
import com.networth.backend.service.AuthService;
import com.networth.backend.service.PayloadReplayService;
import com.networth.backend.service.PlaidService;
import com.fasterxml.jackson.annotation.JsonProperty;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.List;

@RestController
@RequestMapping("/api/plaid")
public class PlaidController {

    private static final Logger log = LoggerFactory.getLogger(PlaidController.class);

    private final PlaidService plaidService;
    private final AuthService authService;
    private final PlaidProperties props;
    private final PayloadReplayService payloadReplayService;

    public PlaidController(PlaidService plaidService, AuthService authService, PlaidProperties props,
                           PayloadReplayService payloadReplayService) {
        this.plaidService = plaidService;
        this.authService = authService;
        this.props = props;
        this.payloadReplayService = payloadReplayService;
    }

    /** Link token for the frontend Plaid Link widget. */
    @PostMapping("/link-token")
    public LinkTokenResponse linkToken(@AuthenticationPrincipal String email) {
        AppUser user = authService.requireUser(email);
        // Plaid forbids PII (email) in client_user_id; use our internal user id
        return new LinkTokenResponse(plaidService.createLinkToken(String.valueOf(user.getId())));
    }

    /** Exchange the public token from Plaid Link, then pull an initial sync. */
    @PostMapping("/exchange")
    public SyncResult exchange(@AuthenticationPrincipal String email,
                               @RequestBody ExchangeRequest request) {
        AppUser user = authService.requireUser(email);
        plaidService.exchangeAndSave(user.getId(), request.publicToken());
        return plaidService.syncUser(user.getId());
    }

    /** Manual re-sync of all of the user's connections. */
    @PostMapping("/sync")
    public SyncResult sync(@AuthenticationPrincipal String email) {
        AppUser user = authService.requireUser(email);
        return plaidService.syncUser(user.getId());
    }

    /** Investments-only sync: investment/HSA balances + holdings. Banks untouched. */
    @PostMapping("/sync-investments")
    public SyncResult syncInvestments(@AuthenticationPrincipal String email) {
        AppUser user = authService.requireUser(email);
        return plaidService.syncInvestmentsOnly(user.getId());
    }

    /**
     * Deep-import past transaction history (feeds money-weighted performance).
     * An explicit ISO date range (startDate/endDate) takes priority over
     * `months` (defaults to 24); depth actually available is
     * institution-dependent.
     */
    @PostMapping("/import-history")
    public HistoryImportResult importHistory(@AuthenticationPrincipal String email,
                                             @RequestBody(required = false) ImportHistoryRequest request) {
        AppUser user = authService.requireUser(email);
        return plaidService.importHistory(user.getId(), request);
    }

    /** All linked connections with their daily-sync preference (Tracking page). */
    @GetMapping("/connections")
    public List<PlaidConnectionView> connections(@AuthenticationPrincipal String email) {
        return plaidService.listConnections(authService.requireUser(email).getId());
    }

    /**
     * Full sync of ONE connection (transactions + balances + holdings) — the
     * per-item counterpart of POST /sync on the Plaid page. Runs in its own
     * transaction, so a broken item cannot affect the others.
     */
    @PostMapping("/connections/{id}/sync")
    public SyncResult syncConnection(@AuthenticationPrincipal String email,
                                     @PathVariable Long id) {
        AppUser user = authService.requireUser(email);
        return plaidService.syncConnection(user.getId(), id);
    }

    /** Recent failed payload-log entries for the caller's connections (newest first). */
    @GetMapping("/failed-logs")
    public List<SyncLogDto.SummaryView> failedLogs(@AuthenticationPrincipal String email,
                                                   @RequestParam(defaultValue = "25") int limit) {
        return plaidService.recentFailedLogs(authService.requireUser(email).getId(), Math.min(Math.max(limit, 1), 100));
    }

    /**
     * Retry-as-if-arrived: re-runs the full sync for every connection that has
     * failed payload-log entries — the same processing a webhook notification
     * would trigger. Scoped to the caller's own connections.
     */
    @PostMapping("/retry-failed")
    public RetryResult retryFailed(@AuthenticationPrincipal String email) {
        return plaidService.retryFailedFromLogs(authService.requireUser(email).getId());
    }

    /**
     * Offline payload replay: parses every stored Plaid response belonging to
     * the caller's connections and populates the database through the same
     * pipeline a live sync uses — ZERO Plaid API calls. Idempotent; safe to
     * run repeatedly. Use after a parsing fix to backfill data the failed
     * syncs never stored, or to rebuild an analysis copy from logged data.
     */
    @PostMapping("/replay-payload-log")
    public PayloadReplayService.ReplayResult replayPayloadLog(@AuthenticationPrincipal String email) {
        return payloadReplayService.replayForUser(authService.requireUser(email).getId());
    }

    /**
     * Idempotent re-run of ONE stored payload (the per-row button on the
     * Plaid page's payload log). Same offline pipeline, zero Plaid calls;
     * re-applying never duplicates data.
     */
    @PostMapping("/replay-payload-log/{logId}")
    public PayloadReplayService.ReplayResult replayPayload(@AuthenticationPrincipal String email,
                                                           @PathVariable Long logId) {
        return payloadReplayService.replayEntry(authService.requireUser(email).getId(), logId);
    }

    /**
     * Payload-log entries for the caller's connections (newest first),
     * scoped to a rolling window — the Plaid page shows the last 72 hours;
     * the full archive lives on the Sync Logs page. hours=0 disables the window.
     */
    @GetMapping("/payload-logs")
    public List<SyncLogDto.SummaryView> payloadLogs(@AuthenticationPrincipal String email,
                                                    @RequestParam(defaultValue = "100") int limit,
                                                    @RequestParam(defaultValue = "72") int hours) {
        java.time.Instant since = hours > 0
                ? java.time.Instant.now().minus(hours, java.time.temporal.ChronoUnit.HOURS)
                : null;
        return plaidService.payloadLogs(authService.requireUser(email).getId(),
                Math.min(Math.max(limit, 1), 500), since);
    }

    /** One payload entry with its raw response body — ownership-checked. */
    @GetMapping("/payload-logs/{id}")
    public SyncLogDto.DetailView payloadDetail(@AuthenticationPrincipal String email, @PathVariable Long id) {
        return plaidService.payloadDetail(authService.requireUser(email).getId(), id);
    }

    /** Enable/disable the daily investments sync for one connection. */
    @PutMapping("/connections/{id}/daily-sync")
    public PlaidConnectionView setConnectionDailySync(@AuthenticationPrincipal String email,
                                                      @PathVariable Long id,
                                                      @RequestBody UpdateConnectionRequest request) {
        return plaidService.setConnectionDailySync(authService.requireUser(email).getId(), id, request.dailySync());
    }

    /**
     * Set (or clear, with a blank string) the connection's user-defined
     * nickname — it then replaces the institution/account-derived label
     * everywhere connections are shown.
     */
    @PutMapping("/connections/{id}/nickname")
    public PlaidConnectionView setConnectionNickname(@AuthenticationPrincipal String email,
                                                     @PathVariable Long id,
                                                     @RequestBody NicknameRequest request) {
        return plaidService.setConnectionNickname(authService.requireUser(email).getId(), id, request.nickname());
    }

    /**
     * Unlink a connection — removes its accounts, transactions, positions and
     * lots. Securities/price history and all manual data are kept.
     */
    @DeleteMapping("/connections/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void unlinkConnection(@AuthenticationPrincipal String email, @PathVariable Long id) {
        plaidService.unlinkConnection(authService.requireUser(email).getId(), id);
    }

    /**
     * Plaid webhooks (TRANSACTIONS: SYNC_UPDATES_AVAILABLE etc.).
     *
     * Plaid's servers cannot carry our JWT, so the endpoint is gated by a
     * shared secret embedded in the URL instead: register
     *   https://<host>/api/plaid/webhook/<plaid.webhook-token>
     * in the Plaid dashboard. Calls without the exact token get a 404, and
     * when no token is configured the endpoint refuses everything (webhook
     * effectively disabled — daily scheduler + manual sync still work).
     */
    @PostMapping("/webhook/{token}")
    public ResponseEntity<Void> webhook(@PathVariable String token,
                                        @RequestBody WebhookNotification notification) {
        String expected = props.getWebhookToken();
        if (expected == null || expected.isBlank()
                || !MessageDigest.isEqual(expected.getBytes(StandardCharsets.UTF_8),
                                          token.getBytes(StandardCharsets.UTF_8))) {
            log.warn("Rejected Plaid webhook call — bad or missing token");
            return ResponseEntity.status(HttpStatus.NOT_FOUND).build();
        }
        if (notification.itemId() != null && notification.webhookCode() != null
                && !notification.webhookCode().isBlank()) {
            plaidService.syncItemByItemIdAsync(notification.itemId());
        }
        return ResponseEntity.ok().build();
    }

    public record WebhookNotification(
            @JsonProperty("webhook_type") String webhookType,
            @JsonProperty("webhook_code") String webhookCode,
            @JsonProperty("item_id") String itemId) {}
}