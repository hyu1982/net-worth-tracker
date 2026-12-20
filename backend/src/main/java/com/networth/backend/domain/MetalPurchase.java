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

/** One line-item purchase of a metal (mixed units: troy oz or grams). */
@Entity
@Table(name = "metal_purchase")
public class MetalPurchase {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    /** Owner (multi-tenancy, V33). */
    @Column(name = "user_id")
    private Long userId;

    public Long getUserId() { return userId; }
    public void setUserId(Long userId) { this.userId = userId; }

    @Column(name = "metal_id", nullable = false)
    private Long metalId;

    @Column(nullable = false)
    private BigDecimal quantity;

    /** "oz" (troy) or "g". */
    @Column(nullable = false)
    private String unit;

    @Column(name = "purchase_date", nullable = false)
    private LocalDate purchaseDate;

    private String description;

    /** Total amount paid (null = unknown). */
    @Column(name = "purchase_total")
    private BigDecimal purchaseTotal;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }

    public Long getMetalId() { return metalId; }
    public void setMetalId(Long metalId) { this.metalId = metalId; }

    public BigDecimal getQuantity() { return quantity; }
    public void setQuantity(BigDecimal quantity) { this.quantity = quantity; }

    public String getUnit() { return unit; }
    public void setUnit(String unit) { this.unit = unit; }

    public LocalDate getPurchaseDate() { return purchaseDate; }
    public void setPurchaseDate(LocalDate purchaseDate) { this.purchaseDate = purchaseDate; }

    public String getDescription() { return description; }
    public void setDescription(String description) { this.description = description; }

    public BigDecimal getPurchaseTotal() { return purchaseTotal; }
    public void setPurchaseTotal(BigDecimal purchaseTotal) { this.purchaseTotal = purchaseTotal; }

    public Instant getCreatedAt() { return createdAt; }
    public void setCreatedAt(Instant createdAt) { this.createdAt = createdAt; }
}