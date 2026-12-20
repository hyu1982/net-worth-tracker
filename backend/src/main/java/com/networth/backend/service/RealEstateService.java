package com.networth.backend.service;

import com.networth.backend.domain.RealEstateExpense;
import com.networth.backend.domain.RealEstateProperty;
import com.networth.backend.dto.RealEstateDto.AddExpenseRequest;
import com.networth.backend.dto.RealEstateDto.ExpenseView;
import com.networth.backend.dto.RealEstateDto.PropertyView;
import com.networth.backend.dto.RealEstateDto.RealEstateSettings;
import com.networth.backend.dto.RealEstateDto.UpdateExpenseRequest;
import com.networth.backend.dto.RealEstateDto.UpsertPropertyRequest;
import com.networth.backend.repo.RealEstateExpenseRepository;
import com.networth.backend.repo.RealEstatePropertyRepository;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * Real estate holdings: manually tracked properties (address, estimated
 * value, optional mortgage) plus an improvements/expenses ledger used as
 * documentary cost basis for a future sale. Equity (estimated value −
 * mortgage) can optionally feed net worth — see RealEstateService.equityForNetWorth
 * and the net-worth.real-estate app setting.
 */
@Service
public class RealEstateService {

    private static final Set<String> PROPERTY_TYPES = Set.of("PRIMARY", "INVESTMENT", "LAND");

    private final RealEstatePropertyRepository propertyRepo;
    private final RealEstateExpenseRepository expenseRepo;
    private final AppSettingsService settings;

    public RealEstateService(RealEstatePropertyRepository propertyRepo,
                             RealEstateExpenseRepository expenseRepo,
                             AppSettingsService settings) {
        this.propertyRepo = propertyRepo;
        this.expenseRepo = expenseRepo;
        this.settings = settings;
    }

    // ==================== queries ====================

    public List<PropertyView> list(Long userId) {
        return propertyRepo.findByUserIdOrderByIdAsc(userId).stream()
                .map(this::toView)
                .toList();
    }

    /** Net-worth inclusion settings: per-user master flag plus what it currently adds. */
    public RealEstateSettings netWorthSettings(Long userId) {
        return new RealEstateSettings(settings.realEstateInNetWorth(userId), equityForNetWorth(userId));
    }

    @Transactional
    public RealEstateSettings updateNetWorthSettings(Long userId, Boolean includeInNetWorth) {
        if (includeInNetWorth != null) settings.setRealEstateInNetWorth(userId, includeInNetWorth);
        return netWorthSettings(userId);
    }

    /**
     * Total equity currently counted in net worth: zero unless the global
     * flag is on; per property, estimatedValue − mortgageRemaining for each
     * property flagged includeInNetWorth (properties without an estimate
     * contribute nothing).
     */
    public BigDecimal equityForNetWorth(Long userId) {
        if (!settings.realEstateInNetWorth(userId)) return BigDecimal.ZERO;
        return propertyRepo.findByUserIdOrderByIdAsc(userId).stream()
                .filter(RealEstateProperty::isIncludeInNetWorth)
                .map(this::equity)
                .filter(java.util.Objects::nonNull)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
    }

    // ==================== property mutations ====================

    @Transactional
    public PropertyView create(Long userId, UpsertPropertyRequest request) {
        RealEstateProperty property = new RealEstateProperty();
        property.setUserId(userId);
        apply(property, request, true);
        property.setCreatedAt(Instant.now());
        property.setUpdatedAt(Instant.now());
        propertyRepo.save(property);
        return toView(property);
    }

    @Transactional
    public PropertyView update(Long userId, Long id, UpsertPropertyRequest request) {
        RealEstateProperty property = requireProperty(userId, id);
        apply(property, request, false);
        property.setUpdatedAt(Instant.now());
        propertyRepo.save(property);
        return toView(property);
    }

    @Transactional
    public void delete(Long userId, Long id) {
        RealEstateProperty property = requireProperty(userId, id);
        expenseRepo.deleteByPropertyId(property.getId());
        propertyRepo.delete(property);
    }

    /** Flip the per-property include-in-net-worth flag. */
    @Transactional
    public PropertyView setIncludeInNetWorth(Long userId, Long id, boolean include) {
        RealEstateProperty property = requireProperty(userId, id);
        property.setIncludeInNetWorth(include);
        property.setUpdatedAt(Instant.now());
        propertyRepo.save(property);
        return toView(property);
    }

    // ==================== expense ledger ====================

    @Transactional
    public PropertyView addExpense(Long userId, Long propertyId, AddExpenseRequest request) {
        RealEstateProperty property = requireProperty(userId, propertyId);
        RealEstateExpense expense = new RealEstateExpense();
        expense.setPropertyId(property.getId());
        expense.setExpenseDate(request.expenseDate() != null ? request.expenseDate() : LocalDate.now());
        expense.setCategory(trimToNull(request.category()));
        expense.setDescription(request.description().trim());
        expense.setAmount(request.amount());
        expense.setCreatedAt(Instant.now());
        expenseRepo.save(expense);
        property.setUpdatedAt(Instant.now());
        propertyRepo.save(property);
        return toView(property);
    }

    @Transactional
    public PropertyView updateExpense(Long userId, Long expenseId, UpdateExpenseRequest request) {
        RealEstateExpense expense = expenseRepo.findById(expenseId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Expense not found"));
        requireProperty(userId, expense.getPropertyId());
        if (request.description() != null && !request.description().isBlank()) {
            expense.setDescription(request.description().trim());
        }
        if (request.category() != null) expense.setCategory(trimToNull(request.category()));
        if (request.expenseDate() != null) expense.setExpenseDate(request.expenseDate());
        if (request.amount() != null) {
            if (request.amount().signum() <= 0) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Amount must be positive");
            }
            expense.setAmount(request.amount());
        }
        expenseRepo.save(expense);
        return toView(requireProperty(userId, expense.getPropertyId()));
    }

    @Transactional
    public PropertyView deleteExpense(Long userId, Long expenseId) {
        RealEstateExpense expense = expenseRepo.findById(expenseId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Expense not found"));
        requireProperty(userId, expense.getPropertyId());
        expenseRepo.delete(expense);
        return toView(requireProperty(userId, expense.getPropertyId()));
    }

    // ==================== helpers ====================

    private RealEstateProperty requireProperty(Long userId, Long id) {
        RealEstateProperty property = propertyRepo.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Property not found"));
        if (property.getUserId() == null || !property.getUserId().equals(userId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Property not found");
        }
        return property;
    }

    private void apply(RealEstateProperty property, UpsertPropertyRequest request, boolean creating) {
        property.setNickname(trimToNull(request.nickname()));
        property.setAddress(request.address().trim());
        property.setCity(trimToNull(request.city()));
        property.setState(trimToNull(request.state()));
        property.setZipCode(trimToNull(request.zipCode()));
        String country = trimToNull(request.country());
        property.setCountry(country != null ? country : "USA");
        property.setPropertyType(normalizeType(request.propertyType()));
        property.setEstimatedValue(request.estimatedValue());
        property.setPurchasePrice(request.purchasePrice());
        property.setPurchaseDate(request.purchaseDate());
        property.setMortgageRemaining(request.mortgageRemaining());
        if (request.includeInNetWorth() != null || creating) {
            property.setIncludeInNetWorth(request.includeInNetWorth() != null
                    ? request.includeInNetWorth() : true);
        }
    }

    private String normalizeType(String propertyType) {
        if (propertyType == null || propertyType.isBlank()) return "PRIMARY";
        String t = propertyType.trim().toUpperCase(Locale.ROOT);
        if (!PROPERTY_TYPES.contains(t)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Property type must be PRIMARY, INVESTMENT, or LAND");
        }
        return t;
    }

    /** Equity = estimated value − mortgage remaining; null if unknown. */
    private BigDecimal equity(RealEstateProperty property) {
        if (property.getEstimatedValue() == null) return null;
        BigDecimal mortgage = property.getMortgageRemaining() != null
                ? property.getMortgageRemaining() : BigDecimal.ZERO;
        return property.getEstimatedValue().subtract(mortgage);
    }

    private PropertyView toView(RealEstateProperty property) {
        List<RealEstateExpense> expenses =
                expenseRepo.findByPropertyIdOrderByExpenseDateDescIdDesc(property.getId());
        BigDecimal totalImprovements = expenses.stream()
                .map(RealEstateExpense::getAmount)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        return new PropertyView(
                property.getId(),
                property.getNickname(),
                property.getAddress(),
                property.getCity(),
                property.getState(),
                property.getZipCode(),
                property.getCountry(),
                property.getPropertyType(),
                property.getEstimatedValue(),
                property.getPurchasePrice(),
                property.getPurchaseDate() != null ? property.getPurchaseDate().toString() : null,
                property.getMortgageRemaining(),
                property.isIncludeInNetWorth(),
                totalImprovements,
                equity(property),
                expenses.stream()
                        .map(e -> new ExpenseView(e.getId(), e.getExpenseDate().toString(),
                                e.getCategory(), e.getDescription(), e.getAmount()))
                        .toList());
    }

    private static String trimToNull(String value) {
        if (value == null) return null;
        String t = value.trim();
        return t.isEmpty() ? null : t;
    }
}