package com.networth.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.Instant;
import java.time.OffsetDateTime;

@Entity
@Table(name = "plaid_item")
public class PlaidItem {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_id", nullable = false)
    private Long userId;

    @Column(name = "item_id", nullable = false, unique = true)
    private String itemId;

    @Column(name = "access_token", nullable = false)
    private String accessToken;

    @Column(name = "cursor")
    private String cursor;

    /** False = skip this connection in the daily investments-only sync. */
    @Column(name = "daily_sync", nullable = false)
    private boolean dailySync = true;

    /** Institution name captured from Plaid at link time (null for older items). */
    @Column(name = "institution_name")
    private String institutionName;

    /** User-defined display name; wins over the institution/account label when set. */
    @Column(name = "nickname")
    private String nickname;

    /**
     * Plaid consent expiration for this item — the date the institution's
     * access expires and the connection must be re-linked. Null = Plaid
     * reports no expiration (or none captured yet).
     */
    @Column(name = "consent_expiration")
    private OffsetDateTime consentExpiration;

    @Column(name = "created_at", nullable = false, updatable = false, insertable = false)
    private Instant createdAt;

    public OffsetDateTime getConsentExpiration() { return consentExpiration; }
    public void setConsentExpiration(OffsetDateTime consentExpiration) { this.consentExpiration = consentExpiration; }

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }

    public Long getUserId() { return userId; }
    public void setUserId(Long userId) { this.userId = userId; }

    public String getItemId() { return itemId; }
    public void setItemId(String itemId) { this.itemId = itemId; }

    public String getAccessToken() { return accessToken; }
    public void setAccessToken(String accessToken) { this.accessToken = accessToken; }

    public String getCursor() { return cursor; }
    public void setCursor(String cursor) { this.cursor = cursor; }

    public boolean isDailySync() { return dailySync; }
    public void setDailySync(boolean dailySync) { this.dailySync = dailySync; }

    public String getInstitutionName() { return institutionName; }
    public void setInstitutionName(String institutionName) { this.institutionName = institutionName; }

    public String getNickname() { return nickname; }
    public void setNickname(String nickname) { this.nickname = nickname; }

    public Instant getCreatedAt() { return createdAt; }
}