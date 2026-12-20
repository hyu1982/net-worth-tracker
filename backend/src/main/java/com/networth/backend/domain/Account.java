package com.networth.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.math.BigDecimal;
import java.time.Instant;

@Entity
@Table(name = "account")
public class Account {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    /** Owner (multi-tenancy, V33). Plaid accounts: same user as the plaid_item;
     *  manual accounts: the creating user. */
    @Column(name = "user_id")
    private Long userId;

    public Long getUserId() { return userId; }
    public void setUserId(Long userId) { this.userId = userId; }

    /** Null for manual (non-Plaid) accounts. */
    @Column(name = "item_id")
    private Long itemId;

    /** PLAID or MANUAL. */
    @Column(nullable = false)
    private String source;

    @Column(name = "plaid_account_id", nullable = false, unique = true)
    private String plaidAccountId;

    private String name;

    @Column(name = "official_name")
    private String officialName;

    private String mask;

    @Column(name = "account_type")
    private String accountType;

    private String subtype;

    private String currency;

    @Column(name = "current_balance")
    private BigDecimal currentBalance;

    /** Editable cash held in the account (manual accounts); positions value does not include it. */
    @Column(name = "cash_balance")
    private BigDecimal cashBalance;

    @Column(name = "available_balance")
    private BigDecimal availableBalance;

    @Column(name = "credit_limit")
    private BigDecimal creditLimit;

    /** User-defined display name; overrides Plaid's name when set. */
    private String nickname;

    /** User-defined category, e.g. "Investments". Null = auto-derive from type. */
    @Column(name = "account_group")
    private String accountGroup;

    /** Investment sub-category, e.g. "Roth IRA", "Traditional 401K". */
    @Column(name = "investment_category")
    private String investmentCategory;

    /**
     * False = hidden from the dashboard and excluded from net-worth totals.
     * Data (balances, transactions, holdings) is kept either way.
     */
    @Column(name = "is_visible", nullable = false)
    private boolean visible = true;

    @Column(name = "updated_at")
    private Instant updatedAt;

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }

    public Long getItemId() { return itemId; }
    public void setItemId(Long itemId) { this.itemId = itemId; }

    public String getSource() { return source; }
    public void setSource(String source) { this.source = source; }

    public String getPlaidAccountId() { return plaidAccountId; }
    public void setPlaidAccountId(String plaidAccountId) { this.plaidAccountId = plaidAccountId; }

    public String getName() { return name; }
    public void setName(String name) { this.name = name; }

    public String getOfficialName() { return officialName; }
    public void setOfficialName(String officialName) { this.officialName = officialName; }

    public String getMask() { return mask; }
    public void setMask(String mask) { this.mask = mask; }

    public String getAccountType() { return accountType; }
    public void setAccountType(String accountType) { this.accountType = accountType; }

    public String getSubtype() { return subtype; }
    public void setSubtype(String subtype) { this.subtype = subtype; }

    public String getCurrency() { return currency; }
    public void setCurrency(String currency) { this.currency = currency; }

    public BigDecimal getCurrentBalance() { return currentBalance; }
    public void setCurrentBalance(BigDecimal currentBalance) { this.currentBalance = currentBalance; }

    public BigDecimal getCashBalance() { return cashBalance; }
    public void setCashBalance(BigDecimal cashBalance) { this.cashBalance = cashBalance; }

    public BigDecimal getAvailableBalance() { return availableBalance; }
    public void setAvailableBalance(BigDecimal availableBalance) { this.availableBalance = availableBalance; }

    public BigDecimal getCreditLimit() { return creditLimit; }
    public void setCreditLimit(BigDecimal creditLimit) { this.creditLimit = creditLimit; }

    public String getNickname() { return nickname; }
    public void setNickname(String nickname) { this.nickname = nickname; }

    public String getAccountGroup() { return accountGroup; }
    public void setAccountGroup(String accountGroup) { this.accountGroup = accountGroup; }

    public String getInvestmentCategory() { return investmentCategory; }
    public void setInvestmentCategory(String investmentCategory) { this.investmentCategory = investmentCategory; }

    public boolean isVisible() { return visible; }
    public void setVisible(boolean visible) { this.visible = visible; }

    public Instant getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(Instant updatedAt) { this.updatedAt = updatedAt; }
}