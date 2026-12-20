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
 * A manually tracked real estate holding. Values are user-entered estimates
 * (no market feed); the improvements ledger (RealEstateExpense) documents
 * capital upgrades over the years for cost-basis records at sale time.
 * Optionally contributes its equity (estimated value − mortgage remaining)
 * to net worth — gated by the global net-worth.real-estate app setting and
 * the per-property includeInNetWorth flag.
 */
@Entity
@Table(name = "real_estate_property")
public class RealEstateProperty {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    /** Owner (multi-tenancy, V33). */
    @Column(name = "user_id")
    private Long userId;

    public Long getUserId() { return userId; }
    public void setUserId(Long userId) { this.userId = userId; }

    /** Short display label (e.g. "Beach house"). Falls back to the address. */
    private String nickname;

    @Column(nullable = false)
    private String address;

    private String city;

    private String state;

    @Column(name = "zip_code")
    private String zipCode;

    /** Country — defaults to USA; free text (any country). */
    @Column(nullable = false)
    private String country = "USA";

    /** "PRIMARY" (primary residence) or "INVESTMENT". */
    @Column(name = "property_type", nullable = false)
    private String propertyType;

    @Column(name = "estimated_value")
    private BigDecimal estimatedValue;

    @Column(name = "purchase_price")
    private BigDecimal purchasePrice;

    @Column(name = "purchase_date")
    private LocalDate purchaseDate;

    /** Optional: mortgage balance left, used for the equity calculation. */
    @Column(name = "mortgage_remaining")
    private BigDecimal mortgageRemaining;

    @Column(name = "include_in_net_worth", nullable = false)
    private boolean includeInNetWorth = true;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }

    public String getNickname() { return nickname; }
    public void setNickname(String nickname) { this.nickname = nickname; }

    public String getAddress() { return address; }
    public void setAddress(String address) { this.address = address; }

    public String getCity() { return city; }
    public void setCity(String city) { this.city = city; }

    public String getState() { return state; }
    public void setState(String state) { this.state = state; }

    public String getZipCode() { return zipCode; }
    public void setZipCode(String zipCode) { this.zipCode = zipCode; }

    public String getCountry() { return country; }
    public void setCountry(String country) { this.country = country; }

    public String getPropertyType() { return propertyType; }
    public void setPropertyType(String propertyType) { this.propertyType = propertyType; }

    public BigDecimal getEstimatedValue() { return estimatedValue; }
    public void setEstimatedValue(BigDecimal estimatedValue) { this.estimatedValue = estimatedValue; }

    public BigDecimal getPurchasePrice() { return purchasePrice; }
    public void setPurchasePrice(BigDecimal purchasePrice) { this.purchasePrice = purchasePrice; }

    public LocalDate getPurchaseDate() { return purchaseDate; }
    public void setPurchaseDate(LocalDate purchaseDate) { this.purchaseDate = purchaseDate; }

    public BigDecimal getMortgageRemaining() { return mortgageRemaining; }
    public void setMortgageRemaining(BigDecimal mortgageRemaining) { this.mortgageRemaining = mortgageRemaining; }

    public boolean isIncludeInNetWorth() { return includeInNetWorth; }
    public void setIncludeInNetWorth(boolean includeInNetWorth) { this.includeInNetWorth = includeInNetWorth; }

    public Instant getCreatedAt() { return createdAt; }
    public void setCreatedAt(Instant createdAt) { this.createdAt = createdAt; }

    public Instant getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(Instant updatedAt) { this.updatedAt = updatedAt; }
}