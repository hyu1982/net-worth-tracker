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
@Table(name = "account_transaction")
public class AccountTransaction {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    /** Owner (multi-tenancy, V33) — mirrors the owning account's user. */
    @Column(name = "user_id")
    private Long userId;

    public Long getUserId() { return userId; }
    public void setUserId(Long userId) { this.userId = userId; }

    @Column(name = "account_id", nullable = false)
    private Long accountId;

    /** Null for manual rows (deposits/withdrawals entered by the user). */
    @Column(name = "plaid_transaction_id", unique = true)
    private String plaidTransactionId;

    @Column(nullable = false)
    private BigDecimal amount;

    @Column(name = "txn_date", nullable = false)
    private LocalDate txnDate;

    private String name;

    @Column(name = "merchant_name")
    private String merchantName;

    private String category;

    /**
     * Explicit cash-flow type: DEPOSIT / WITHDRAWAL. Always set on manual
     * rows; on Plaid rows only when the user overrides the automatic
     * name-based classification (null = derive from the name).
     */
    @Column(name = "txn_type")
    private String txnType;

    /** True for user-entered rows (Plaid sync never touches them). */
    @Column(nullable = false)
    private boolean manual;

    /** Free-text note (manual rows). */
    private String description;

    private boolean pending;

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }

    public Long getAccountId() { return accountId; }
    public void setAccountId(Long accountId) { this.accountId = accountId; }

    public String getPlaidTransactionId() { return plaidTransactionId; }
    public void setPlaidTransactionId(String plaidTransactionId) { this.plaidTransactionId = plaidTransactionId; }

    public BigDecimal getAmount() { return amount; }
    public void setAmount(BigDecimal amount) { this.amount = amount; }

    public LocalDate getTxnDate() { return txnDate; }
    public void setTxnDate(LocalDate txnDate) { this.txnDate = txnDate; }

    public String getName() { return name; }
    public void setName(String name) { this.name = name; }

    public String getMerchantName() { return merchantName; }
    public void setMerchantName(String merchantName) { this.merchantName = merchantName; }

    public String getCategory() { return category; }
    public void setCategory(String category) { this.category = category; }

    public String getTxnType() { return txnType; }
    public void setTxnType(String txnType) { this.txnType = txnType; }

    public boolean isManual() { return manual; }
    public void setManual(boolean manual) { this.manual = manual; }

    public String getDescription() { return description; }
    public void setDescription(String description) { this.description = description; }

    public boolean isPending() { return pending; }
    public void setPending(boolean pending) { this.pending = pending; }
}