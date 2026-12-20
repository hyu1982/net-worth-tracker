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

/**
 * One sale event. Sales consume purchase lots via {@link HoldingSaleLot}
 * allocations (FIFO/LIFO matched at sale time) — the lots themselves are
 * never mutated, so purchase history stays intact and accurate.
 */
@Entity
@Table(name = "holding_sale")
public class HoldingSale {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "account_id", nullable = false)
    private Long accountId;

    @Column(name = "security_id", nullable = false)
    private Long securityId;

    @Column(name = "sale_date", nullable = false)
    private LocalDate saleDate;

    @Column(nullable = false)
    private BigDecimal quantity;

    /** Sale price per share (null = unknown; proceeds/realized then unknown). */
    @Column(name = "price_per_share")
    private BigDecimal pricePerShare;

    /** quantity * pricePerShare when both known. */
    @Column(name = "proceeds")
    private BigDecimal proceeds;

    /** FIFO/LIFO-matched cost basis of the consumed lots (null if unknown). */
    @Column(name = "cost_basis")
    private BigDecimal costBasis;

    /** proceeds - costBasis (null when either side unknown). */
    @Column(name = "realized_pl")
    private BigDecimal realizedPl;

    /** FIFO or LIFO. */
    @Column(nullable = false)
    private String method;

    @Column(name = "note")
    private String note;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public Long getAccountId() { return accountId; }
    public void setAccountId(Long accountId) { this.accountId = accountId; }
    public Long getSecurityId() { return securityId; }
    public void setSecurityId(Long securityId) { this.securityId = securityId; }
    public LocalDate getSaleDate() { return saleDate; }
    public void setSaleDate(LocalDate saleDate) { this.saleDate = saleDate; }
    public BigDecimal getQuantity() { return quantity; }
    public void setQuantity(BigDecimal quantity) { this.quantity = quantity; }
    public BigDecimal getPricePerShare() { return pricePerShare; }
    public void setPricePerShare(BigDecimal pricePerShare) { this.pricePerShare = pricePerShare; }
    public BigDecimal getProceeds() { return proceeds; }
    public void setProceeds(BigDecimal proceeds) { this.proceeds = proceeds; }
    public BigDecimal getCostBasis() { return costBasis; }
    public void setCostBasis(BigDecimal costBasis) { this.costBasis = costBasis; }
    public BigDecimal getRealizedPl() { return realizedPl; }
    public void setRealizedPl(BigDecimal realizedPl) { this.realizedPl = realizedPl; }
    public String getMethod() { return method; }
    public void setMethod(String method) { this.method = method; }
    public String getNote() { return note; }
    public void setNote(String note) { this.note = note; }
    public Instant getCreatedAt() { return createdAt; }
    public void setCreatedAt(Instant createdAt) { this.createdAt = createdAt; }
}