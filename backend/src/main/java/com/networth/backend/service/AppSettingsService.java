package com.networth.backend.service;

import com.networth.backend.domain.AppSetting;
import com.networth.backend.domain.UserSetting;
import com.networth.backend.dto.SettingsDto.DailySyncSettings;
import com.networth.backend.dto.SettingsDto.UpdateDailySyncRequest;
import com.networth.backend.repo.AppSettingRepository;
import com.networth.backend.repo.UserSettingRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;

/**
 * Settings, split two ways (V34):
 *
 *  GLOBAL (app_setting — instance policies, one value for everyone):
 *   - daily.market-data     (bool, default true) run the daily Yahoo
 *     price/dividend refresh. Global because prices/history are shared
 *     global tables; the scheduler is one server-wide job.
 *
 *  PER USER (user_setting — personal preferences):
 *   - net-worth.real-estate (bool, default false) count this user's real
 *     estate equity in their net worth
 *   - retention.days        (int, default 0) discard this user's Plaid
 *     transactions older than N days (0 = keep everything)
 *
 * Plaid sync frequency is controlled per connection (plaid_item.daily_sync).
 */
@Service
public class AppSettingsService {

    public static final String KEY_DAILY_MARKET_DATA = "daily.market-data";
    public static final String KEY_REAL_ESTATE_NET_WORTH = "net-worth.real-estate";
    public static final String KEY_RETENTION_DAYS = "retention.days";
    /** Global: days to keep Plaid sync payload logs; 0 = keep everything
     *  (default — cleanup only happens when the user asks for it). */
    public static final String KEY_RETENTION_PAYLOAD_DAYS = "retention.payload-days";
    /** Finnhub API key for live snapshot quotes (global; null/blank = unset). */
    public static final String KEY_FINNHUB_API_KEY = "market-data.finnhub-key";

    private final AppSettingRepository globalRepo;
    private final UserSettingRepository userRepo;

    public AppSettingsService(AppSettingRepository globalRepo, UserSettingRepository userRepo) {
        this.globalRepo = globalRepo;
        this.userRepo = userRepo;
    }

    // ---- global: daily automation ----

    public DailySyncSettings dailySync() {
        return new DailySyncSettings(globalBool(KEY_DAILY_MARKET_DATA, true));
    }

    @Transactional
    public DailySyncSettings updateDailySync(UpdateDailySyncRequest request) {
        if (request.marketData() != null) setGlobalBool(KEY_DAILY_MARKET_DATA, request.marketData());
        return dailySync();
    }

    // ---- global: market data source (Finnhub live quotes) ----

    /** Finnhub API key, or null when unset/blank. Never expose the full key
     *  through the API — the settings endpoint returns a masked view. */
    public String finnhubApiKey() {
        return globalRepo.findById(KEY_FINNHUB_API_KEY)
                .map(s -> {
                    String v = s.getValue() == null ? "" : s.getValue().trim();
                    return v.isEmpty() ? null : v;
                })
                .orElse(null);
    }

    /** Save (or clear, with blank) the Finnhub API key. */
    @Transactional
    public void setFinnhubApiKey(String key) {
        String v = key == null ? "" : key.trim();
        AppSetting setting = globalRepo.findById(KEY_FINNHUB_API_KEY).orElseGet(() -> {
            AppSetting s = new AppSetting();
            s.setKey(KEY_FINNHUB_API_KEY);
            return s;
        });
        setting.setValue(v);
        setting.setUpdatedAt(Instant.now());
        globalRepo.save(setting);
    }

    // ---- per user: real estate in net worth ----

    public boolean realEstateInNetWorth(Long userId) {
        return userBool(userId, KEY_REAL_ESTATE_NET_WORTH, false);
    }

    @Transactional
    public void setRealEstateInNetWorth(Long userId, boolean value) {
        setUserBool(userId, KEY_REAL_ESTATE_NET_WORTH, String.valueOf(value));
    }

    // ---- per user: data retention ----

    /** Days this user keeps Plaid-synced data; 0 = keep everything. */
    public int retentionDays(Long userId) {
        return userRepo.findByUserIdAndKey(userId, KEY_RETENTION_DAYS)
                .map(s -> {
                    try {
                        return Integer.parseInt(s.getValue().trim());
                    } catch (NumberFormatException e) {
                        return 0;
                    }
                })
                .orElse(0);
    }

    @Transactional
    public void setRetentionDays(Long userId, int days) {
        setUserBool(userId, KEY_RETENTION_DAYS, String.valueOf(days));
    }

    // ---- global: sync payload log retention ----

    /** Days to keep Plaid sync payload logs; 0 = keep everything (default).
     *  Payload logs are global diagnostic data, so this is one instance-wide
     *  setting — nothing is auto-pruned while it stays 0. */
    public int retentionPayloadDays() {
        return globalInt(KEY_RETENTION_PAYLOAD_DAYS, 0);
    }

    @Transactional
    public void setRetentionPayloadDays(int days) {
        setGlobalInt(KEY_RETENTION_PAYLOAD_DAYS, Math.max(0, days));
    }

    // ---- internals ----

    private boolean globalBool(String key, boolean defaultValue) {
        return globalRepo.findById(key)
                .map(s -> "true".equalsIgnoreCase(s.getValue().trim()))
                .orElse(defaultValue);
    }

    private int globalInt(String key, int defaultValue) {
        return globalRepo.findById(key)
                .map(s -> {
                    try {
                        return Integer.parseInt(s.getValue().trim());
                    } catch (NumberFormatException e) {
                        return defaultValue;
                    }
                })
                .orElse(defaultValue);
    }

    @Transactional
    protected void setGlobalInt(String key, int value) {
        AppSetting setting = globalRepo.findById(key).orElseGet(() -> {
            AppSetting s = new AppSetting();
            s.setKey(key);
            return s;
        });
        setting.setValue(String.valueOf(value));
        setting.setUpdatedAt(Instant.now());
        globalRepo.save(setting);
    }

    @Transactional
    protected void setGlobalBool(String key, boolean value) {
        AppSetting setting = globalRepo.findById(key).orElseGet(() -> {
            AppSetting s = new AppSetting();
            s.setKey(key);
            return s;
        });
        setting.setValue(String.valueOf(value));
        setting.setUpdatedAt(Instant.now());
        globalRepo.save(setting);
    }

    private boolean userBool(Long userId, String key, boolean defaultValue) {
        return userRepo.findByUserIdAndKey(userId, key)
                .map(s -> "true".equalsIgnoreCase(s.getValue().trim()))
                .orElse(defaultValue);
    }

    @Transactional
    protected void setUserBool(Long userId, String key, String value) {
        UserSetting setting = userRepo.findByUserIdAndKey(userId, key).orElseGet(() -> {
            UserSetting s = new UserSetting();
            s.setUserId(userId);
            s.setKey(key);
            return s;
        });
        setting.setValue(value);
        setting.setUpdatedAt(Instant.now());
        userRepo.save(setting);
    }
}