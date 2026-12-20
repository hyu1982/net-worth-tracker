package com.networth.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.Table;

import java.io.Serializable;
import java.util.Objects;

/**
 * Per-user symbol tracking preference (V33 multi-tenancy) — replaces the
 * old global security.is_tracked flag. A MISSING row means "tracked"
 * (default true); rows exist only when a user explicitly opted a symbol
 * out of the daily refresh / snapshots.
 */
@Entity
@Table(name = "user_security_tracking")
@IdClass(UserSecurityTracking.Pk.class)
public class UserSecurityTracking {

    @Id
    @Column(name = "user_id")
    private Long userId;

    @Id
    @Column(name = "security_id")
    private Long securityId;

    @Column(nullable = false)
    private boolean tracked = true;

    public Long getUserId() { return userId; }
    public void setUserId(Long userId) { this.userId = userId; }

    public Long getSecurityId() { return securityId; }
    public void setSecurityId(Long securityId) { this.securityId = securityId; }

    public boolean isTracked() { return tracked; }
    public void setTracked(boolean tracked) { this.tracked = tracked; }

    /** Composite primary key holder. */
    public static class Pk implements Serializable {
        public Long userId;
        public Long securityId;

        public Pk() {}
        public Pk(Long userId, Long securityId) {
            this.userId = userId;
            this.securityId = securityId;
        }

        @Override
        public boolean equals(Object o) {
            if (!(o instanceof Pk other)) return false;
            return Objects.equals(userId, other.userId)
                    && Objects.equals(securityId, other.securityId);
        }

        @Override
        public int hashCode() { return Objects.hash(userId, securityId); }
    }
}