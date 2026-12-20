package com.networth.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.LocalDate;

/**
 * One purchase of a symbol in an account. The {@link Holding} row is the
 * aggregate (total quantity + cost basis); lots are the per-purchase detail.
 */
@Entity
@Table(name = "holding_lot")
public class HoldingLot {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "account_id", nullable = false)
    private Long accountId;

    @Column(name = "security_id", nullable = false)
    private Long securityId;

    @Column(name = "purchase_date", nullable = false)
    private LocalDate purchaseDate;

    @Column(nullable = false)
    private BigDecimal quantity;

    /** Price per share paid at purchase (null = unknown). */
    @Column(name = "price_per_share")
    private BigDecimal pricePerShare;

    /**
     * User-entered TOTAL cost for the lot. When set, it takes precedence over
     * quantity × price_per_share everywhere cost is derived.
     */
    @Column(name = "total_cost")
    private BigDecimal totalCost;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }

    public Long getAccountId() { return accountId; }
    public void setAccountId(Long accountId) { this.accountId = accountId; }

    public Long getSecurityId() { return securityId; }
    public void setSecurityId(Long securityId) { this.securityId = securityId; }

    public LocalDate getPurchaseDate() { return purchaseDate; }
    public void setPurchaseDate(LocalDate purchaseDate) { this.purchaseDate = purchaseDate; }

    public BigDecimal getQuantity() { return quantity; }
    public void setQuantity(BigDecimal quantity) { this.quantity = quantity; }

    public BigDecimal getPricePerShare() { return pricePerShare; }
    public void setPricePerShare(BigDecimal pricePerShare) { this.pricePerShare = pricePerShare; }

    public BigDecimal getTotalCost() { return totalCost; }
    public void setTotalCost(BigDecimal totalCost) { this.totalCost = totalCost; }

    /** Known total cost for the lot: the user-entered total when set, else quantity × price/share. */
    public BigDecimal effectiveCost() {
        if (totalCost != null) return totalCost;
        if (quantity != null && pricePerShare != null) return quantity.multiply(pricePerShare);
        return null;
    }

    /**
     * Per-share cost for sale allocations: the user-entered total cost prorated
     * across the lot's quantity wins over the stored price/share.
     */
    public BigDecimal effectiveCostPerShare() {
        if (totalCost != null && quantity != null && quantity.signum() > 0) {
            return totalCost.divide(quantity, 6, RoundingMode.HALF_UP);
        }
        return pricePerShare;
    }

    public Instant getCreatedAt() { return createdAt; }
    public void setCreatedAt(Instant createdAt) { this.createdAt = createdAt; }
}