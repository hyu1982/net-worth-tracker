package com.networth.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.math.BigDecimal;
import java.time.LocalDate;

@Entity
@Table(name = "net_worth_snapshot")
public class NetWorthSnapshot {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_id", nullable = false)
    private Long userId;

    @Column(name = "snapshot_date", nullable = false)
    private LocalDate snapshotDate;

    @Column(name = "total_assets", nullable = false)
    private BigDecimal totalAssets;

    @Column(name = "total_liabilities", nullable = false)
    private BigDecimal totalLiabilities;

    @Column(name = "net_worth", nullable = false)
    private BigDecimal netWorth;

    /** Net worth excluding metals + crypto (V43). Null on snapshots taken
     *  before the column existed — never reconstructed (accurate-only policy). */
    @Column(name = "investment_net_worth")
    private BigDecimal investmentNetWorth;

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }

    public Long getUserId() { return userId; }
    public void setUserId(Long userId) { this.userId = userId; }

    public LocalDate getSnapshotDate() { return snapshotDate; }
    public void setSnapshotDate(LocalDate snapshotDate) { this.snapshotDate = snapshotDate; }

    public BigDecimal getTotalAssets() { return totalAssets; }
    public void setTotalAssets(BigDecimal totalAssets) { this.totalAssets = totalAssets; }

    public BigDecimal getTotalLiabilities() { return totalLiabilities; }
    public void setTotalLiabilities(BigDecimal totalLiabilities) { this.totalLiabilities = totalLiabilities; }

    public BigDecimal getNetWorth() { return netWorth; }
    public void setNetWorth(BigDecimal netWorth) { this.netWorth = netWorth; }

    public BigDecimal getInvestmentNetWorth() { return investmentNetWorth; }
    public void setInvestmentNetWorth(BigDecimal investmentNetWorth) { this.investmentNetWorth = investmentNetWorth; }
}