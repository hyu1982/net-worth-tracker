package com.networth.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "security")
public class Security {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "security_id", nullable = false, unique = true)
    private String securityId;

    private String symbol;

    private String name;

    @Column(name = "security_type")
    private String securityType;

    /** True for index/benchmark securities (e.g. S&P 500). */
    @Column(name = "is_index", nullable = false)
    private boolean index;

    // NOTE: the old global is_tracked flag was replaced in V35 by per-user
    // rows in user_security_tracking (see MarketDataService.setTracked).

    /** True when the user manually assigned this symbol — Plaid sync must not overwrite. */
    @Column(name = "symbol_manual", nullable = false)
    private boolean symbolManual;

    /**
     * Cash classification, tri-state: null = undecided (name-based detection
     * applies), true = cash, false = explicitly not cash.
     */
    @Column(name = "is_cash")
    private Boolean cash;

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }

    public String getSecurityId() { return securityId; }
    public void setSecurityId(String securityId) { this.securityId = securityId; }

    public String getSymbol() { return symbol; }
    public void setSymbol(String symbol) { this.symbol = symbol; }

    public String getName() { return name; }
    public void setName(String name) { this.name = name; }

    public String getSecurityType() { return securityType; }
    public void setSecurityType(String securityType) { this.securityType = securityType; }

    public boolean isIndex() { return index; }
    public void setIndex(boolean index) { this.index = index; }

    public boolean isSymbolManual() { return symbolManual; }
    public void setSymbolManual(boolean symbolManual) { this.symbolManual = symbolManual; }

    public Boolean getCash() { return cash; }
    public void setCash(Boolean cash) { this.cash = cash; }
}