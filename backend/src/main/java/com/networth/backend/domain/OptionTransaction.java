package com.networth.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;

/** One options trade line (buy or sell of calls/puts). */
@Entity
@Table(name = "option_transaction")
public class OptionTransaction {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    /** Owner (multi-tenancy, V33). */
    @Column(name = "user_id")
    private Long userId;

    public Long getUserId() { return userId; }
    public void setUserId(Long userId) { this.userId = userId; }

    @Column(nullable = false)
    private String underlying;

    /** "CALL" or "PUT". */
    @Column(name = "option_type", nullable = false)
    private String optionType;

    @Column(nullable = false)
    private BigDecimal strike;

    @Column(nullable = false)
    private LocalDate expiration;

    /** "BUY" or "SELL". */
    @Column(nullable = false)
    private String action;

    @Column(nullable = false)
    private Integer contracts;

    /** Premium per share; each contract covers 100 shares. */
    @Column(nullable = false)
    private BigDecimal premium;

    @Column(name = "trade_date", nullable = false)
    private LocalDate tradeDate;

    private String description;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }

    public String getUnderlying() { return underlying; }
    public void setUnderlying(String underlying) { this.underlying = underlying; }

    public String getOptionType() { return optionType; }
    public void setOptionType(String optionType) { this.optionType = optionType; }

    public BigDecimal getStrike() { return strike; }
    public void setStrike(BigDecimal strike) { this.strike = strike; }

    public LocalDate getExpiration() { return expiration; }
    public void setExpiration(LocalDate expiration) { this.expiration = expiration; }

    public String getAction() { return action; }
    public void setAction(String action) { this.action = action; }

    public Integer getContracts() { return contracts; }
    public void setContracts(Integer contracts) { this.contracts = contracts; }

    public BigDecimal getPremium() { return premium; }
    public void setPremium(BigDecimal premium) { this.premium = premium; }

    public LocalDate getTradeDate() { return tradeDate; }
    public void setTradeDate(LocalDate tradeDate) { this.tradeDate = tradeDate; }

    public String getDescription() { return description; }
    public void setDescription(String description) { this.description = description; }

    public Instant getCreatedAt() { return createdAt; }
    public void setCreatedAt(Instant createdAt) { this.createdAt = createdAt; }
}