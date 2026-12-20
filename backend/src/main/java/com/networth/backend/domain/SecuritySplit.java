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

@Entity
@Table(name = "security_split")
public class SecuritySplit {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "security_id", nullable = false)
    private Long securityId;

    @Column(name = "ex_date", nullable = false)
    private LocalDate exDate;

    @Column(nullable = false)
    private BigDecimal numerator;

    @Column(nullable = false)
    private BigDecimal denominator;

    /** Display ratio, e.g. "10:1" or reverse "1:10". */
    private String ratio;

    /** Set when manual-portfolio share counts were auto-adjusted for this split. */
    @Column(name = "applied_at")
    private Instant appliedAt;

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }

    public Long getSecurityId() { return securityId; }
    public void setSecurityId(Long securityId) { this.securityId = securityId; }

    public LocalDate getExDate() { return exDate; }
    public void setExDate(LocalDate exDate) { this.exDate = exDate; }

    public BigDecimal getNumerator() { return numerator; }
    public void setNumerator(BigDecimal numerator) { this.numerator = numerator; }

    public BigDecimal getDenominator() { return denominator; }
    public void setDenominator(BigDecimal denominator) { this.denominator = denominator; }

    public String getRatio() { return ratio; }
    public void setRatio(String ratio) { this.ratio = ratio; }

    public Instant getAppliedAt() { return appliedAt; }
    public void setAppliedAt(Instant appliedAt) { this.appliedAt = appliedAt; }
}