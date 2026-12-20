package com.networth.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.Table;

import java.io.Serializable;
import java.time.Instant;
import java.util.Objects;

/**
 * Per-user preference (V34 multi-tenancy): retention.days,
 * net-worth.real-estate, … Instance-wide policies live in AppSetting
 * (global) instead.
 */
@Entity
@Table(name = "user_setting")
@IdClass(UserSetting.Pk.class)
public class UserSetting {

    @Id
    @Column(name = "user_id")
    private Long userId;

    @Id
    @Column(name = "setting_key")
    private String key;

    @Column(name = "setting_value", nullable = false)
    private String value;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    public Long getUserId() { return userId; }
    public void setUserId(Long userId) { this.userId = userId; }

    public String getKey() { return key; }
    public void setKey(String key) { this.key = key; }

    public String getValue() { return value; }
    public void setValue(String value) { this.value = value; }

    public Instant getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(Instant updatedAt) { this.updatedAt = updatedAt; }

    /** Composite primary key holder. */
    public static class Pk implements Serializable {
        public Long userId;
        public String key;

        public Pk() {}
        public Pk(Long userId, String key) {
            this.userId = userId;
            this.key = key;
        }

        @Override
        public boolean equals(Object o) {
            if (!(o instanceof Pk other)) return false;
            return Objects.equals(userId, other.userId) && Objects.equals(key, other.key);
        }

        @Override
        public int hashCode() { return Objects.hash(userId, key); }
    }
}