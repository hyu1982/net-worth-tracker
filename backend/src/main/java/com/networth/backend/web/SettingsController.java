package com.networth.backend.web;

import com.networth.backend.dto.SettingsDto.DailySyncSettings;
import com.networth.backend.dto.SettingsDto.FinnhubSettings;
import com.networth.backend.dto.SettingsDto.FinnhubTestResult;
import com.networth.backend.dto.SettingsDto.PruneResult;
import com.networth.backend.dto.SettingsDto.RetentionSettings;
import com.networth.backend.dto.SettingsDto.UpdateDailySyncRequest;
import com.networth.backend.dto.SettingsDto.UpdateFinnhubRequest;
import com.networth.backend.dto.SettingsDto.UpdateRetentionRequest;
import com.networth.backend.service.AppSettingsService;
import com.networth.backend.service.AuthService;
import com.networth.backend.service.FinnhubClient;
import com.networth.backend.service.RetentionService;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/** App-level settings (daily automation toggles, data retention, …). */
@RestController
@RequestMapping("/api/settings")
public class SettingsController {

    private final AppSettingsService settings;
    private final RetentionService retention;
    private final AuthService authService;
    private final FinnhubClient finnhub;

    public SettingsController(AppSettingsService settings, RetentionService retention,
                              AuthService authService, FinnhubClient finnhub) {
        this.settings = settings;
        this.retention = retention;
        this.authService = authService;
        this.finnhub = finnhub;
    }

    private Long userId(String email) {
        return authService.requireUser(email).getId();
    }

    @GetMapping("/daily")
    public DailySyncSettings daily() {
        return settings.dailySync();
    }

    @PutMapping("/daily")
    public DailySyncSettings updateDaily(@RequestBody UpdateDailySyncRequest request) {
        return settings.updateDailySync(request);
    }

    // ---- data retention ----

    @GetMapping("/retention")
    public RetentionSettings retentionSettings(@AuthenticationPrincipal String email) {
        return new RetentionSettings(settings.retentionDays(userId(email)),
                settings.retentionPayloadDays());
    }

    @PutMapping("/retention")
    public RetentionSettings updateRetention(@AuthenticationPrincipal String email,
                                             @RequestBody UpdateRetentionRequest request) {
        if (request.retentionDays() != null) {
            int days = request.retentionDays();
            if (days != 0 && (days < 1 || days > 3650)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "retentionDays must be 0 (off) or between 1 and 3650");
            }
            settings.setRetentionDays(userId(email), days);
        }
        if (request.payloadDays() != null) {
            int pd = request.payloadDays();
            if (pd != 0 && (pd < 1 || pd > 3650)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "payloadDays must be 0 (keep everything) or between 1 and 3650");
            }
            settings.setRetentionPayloadDays(pd);
        }
        return new RetentionSettings(settings.retentionDays(userId(email)),
                settings.retentionPayloadDays());
    }

    /** Run the retention cleanup immediately. Optional payloadDays overrides
     *  the configured payload-log cutoff for this one run (explicit
     *  on-demand cleanup while the automatic setting stays at 0 = keep). */
    @PostMapping("/retention/prune")
    public PruneResult pruneNow(@AuthenticationPrincipal String email,
                                @RequestParam(required = false) Integer payloadDays) {
        return retention.pruneNow(userId(email), payloadDays);
    }

    // ---- market data: Finnhub live-quote key (global instance setting) ----

    /** Masked Finnhub settings — the stored key is never returned. */
    @GetMapping("/finnhub")
    public FinnhubSettings finnhub() {
        String key = settings.finnhubApiKey();
        return new FinnhubSettings(key != null, maskKey(key));
    }

    /** Save (or clear, with a blank string) the Finnhub API key. */
    @PutMapping("/finnhub")
    public FinnhubSettings updateFinnhub(@RequestBody UpdateFinnhubRequest request) {
        settings.setFinnhubApiKey(request.apiKey());
        return finnhub();
    }

    /**
     * Live test quote against Finnhub — proves the saved key works and shows
     * the latency. Nothing is stored; Yahoo remains the fallback for whatever
     * Finnhub cannot answer on the live snapshot page.
     */
    @PostMapping("/finnhub/test")
    public FinnhubTestResult testFinnhub(@RequestParam(defaultValue = "AAPL") String symbol) {
        String sym = symbol == null || symbol.isBlank() ? "AAPL" : symbol.trim().toUpperCase();
        String key = settings.finnhubApiKey();
        if (key == null) {
            return new FinnhubTestResult(false, "No API key saved yet.", sym, null, null, null);
        }
        long started = System.currentTimeMillis();
        FinnhubClient.Result result = finnhub.quote(sym, key);
        long latency = System.currentTimeMillis() - started;
        if (result.quote() == null) {
            String message = result.rateLimited()
                    ? "Rate limited by Finnhub (free tier is ~60 calls/min) — Yahoo will cover these symbols."
                    : "Finnhub returned no price: " + (result.error() == null ? "unknown" : result.error());
            return new FinnhubTestResult(false, message, sym, null, null, latency);
        }
        return new FinnhubTestResult(true, "Finnhub quote OK", sym,
                result.quote().current(), result.quote().changePct(), latency);
    }

    /** "••••abcd" — enough to confirm which key is stored, never the key. */
    private static String maskKey(String key) {
        if (key == null) return null;
        return key.length() <= 4 ? "••••" : "••••" + key.substring(key.length() - 4);
    }
}