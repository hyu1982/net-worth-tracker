package com.networth.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.Instant;

@Entity
@Table(name = "app_user")
public class AppUser {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true)
    private String email;

    @Column(name = "password_hash", nullable = false)
    private String passwordHash;

    @Column(name = "first_name")
    private String firstName;

    @Column(name = "last_name")
    private String lastName;

    /** TOTP two-factor authentication (authenticator app). */
    @Column(name = "two_factor_enabled", nullable = false)
    private boolean twoFactorEnabled;

    /** Base32 TOTP secret — set during enrollment, cleared on disable. */
    @Column(name = "two_factor_secret")
    private String twoFactorSecret;

    /**
     * Trust epoch: device-trust tokens must be issued at/after this instant.
     * Set on every 2FA enable/setup so old trust tokens stop working.
     */
    @Column(name = "two_factor_trust_after")
    private Instant twoFactorTrustAfter;

    /**
     * Password epoch: session tokens issued before this instant are rejected
     * (auth filter check), so password changes/resets kill existing sessions.
     */
    @Column(name = "password_changed_at")
    private Instant passwordChangedAt;

    /**
     * Random epoch rotated on every password change/reset. Session JWTs carry
     * it as the "pe" claim; the filter rejects mismatches. Null = legacy user
     * (pre-epoch tokens accepted until their first password change).
     */
    @Column(name = "token_epoch")
    private String tokenEpoch;

    @Column(name = "created_at", nullable = false, updatable = false, insertable = false)
    private Instant createdAt;

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }

    public String getEmail() { return email; }
    public void setEmail(String email) { this.email = email; }

    public String getPasswordHash() { return passwordHash; }
    public void setPasswordHash(String passwordHash) { this.passwordHash = passwordHash; }

    public String getFirstName() { return firstName; }
    public void setFirstName(String firstName) { this.firstName = firstName; }

    public String getLastName() { return lastName; }
    public void setLastName(String lastName) { this.lastName = lastName; }

    public boolean isTwoFactorEnabled() { return twoFactorEnabled; }
    public void setTwoFactorEnabled(boolean twoFactorEnabled) { this.twoFactorEnabled = twoFactorEnabled; }

    public String getTwoFactorSecret() { return twoFactorSecret; }
    public void setTwoFactorSecret(String twoFactorSecret) { this.twoFactorSecret = twoFactorSecret; }

    public Instant getTwoFactorTrustAfter() { return twoFactorTrustAfter; }
    public void setTwoFactorTrustAfter(Instant twoFactorTrustAfter) { this.twoFactorTrustAfter = twoFactorTrustAfter; }

    public Instant getPasswordChangedAt() { return passwordChangedAt; }
    public void setPasswordChangedAt(Instant passwordChangedAt) { this.passwordChangedAt = passwordChangedAt; }

    public String getTokenEpoch() { return tokenEpoch; }
    public void setTokenEpoch(String tokenEpoch) { this.tokenEpoch = tokenEpoch; }

    public Instant getCreatedAt() { return createdAt; }
}