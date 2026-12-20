package com.networth.backend.web;

import com.networth.backend.dto.RealEstateDto.AddExpenseRequest;
import com.networth.backend.dto.RealEstateDto.PropertyView;
import com.networth.backend.dto.RealEstateDto.RealEstateSettings;
import com.networth.backend.dto.RealEstateDto.UpdateExpenseRequest;
import com.networth.backend.dto.RealEstateDto.UpdateRealEstateSettingsRequest;
import com.networth.backend.dto.RealEstateDto.UpsertPropertyRequest;
import com.networth.backend.service.AuthService;
import com.networth.backend.service.RealEstateService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * Real estate holdings — manual properties with an improvements ledger.
 * Values are user-entered estimates (no market feed). Equity optionally
 * feeds net worth via the settings endpoints below.
 */
@RestController
@RequestMapping("/api/real-estate")
public class RealEstateController {

    private final RealEstateService realEstateService;
    private final AuthService authService;

    public RealEstateController(RealEstateService realEstateService, AuthService authService) {
        this.realEstateService = realEstateService;
        this.authService = authService;
    }

    private Long userId(String email) {
        return authService.requireUser(email).getId();
    }

    @GetMapping
    public List<PropertyView> list(@AuthenticationPrincipal String email) {
        return realEstateService.list(userId(email));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public PropertyView create(@AuthenticationPrincipal String email,
                               @Valid @RequestBody UpsertPropertyRequest request) {
        return realEstateService.create(userId(email), request);
    }

    @PutMapping("/{id}")
    public PropertyView update(@AuthenticationPrincipal String email,
                               @PathVariable Long id, @Valid @RequestBody UpsertPropertyRequest request) {
        return realEstateService.update(userId(email), id, request);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@AuthenticationPrincipal String email, @PathVariable Long id) {
        realEstateService.delete(userId(email), id);
    }

    /** Flip the per-property include-in-net-worth flag. */
    @PutMapping("/{id}/net-worth")
    public PropertyView setIncludeInNetWorth(@AuthenticationPrincipal String email,
                                             @PathVariable Long id,
                                             @RequestBody IncludeRequest request) {
        return realEstateService.setIncludeInNetWorth(userId(email), id, request.include());
    }

    /** Net-worth inclusion settings: per-user master flag + equity currently counted. */
    @GetMapping("/settings")
    public RealEstateSettings settings(@AuthenticationPrincipal String email) {
        return realEstateService.netWorthSettings(userId(email));
    }

    @PutMapping("/settings")
    public RealEstateSettings updateSettings(@AuthenticationPrincipal String email,
                                             @RequestBody UpdateRealEstateSettingsRequest request) {
        return realEstateService.updateNetWorthSettings(userId(email), request.includeInNetWorth());
    }

    // ---- improvement expense ledger ----

    @PostMapping("/{id}/expenses")
    public PropertyView addExpense(@AuthenticationPrincipal String email,
                                   @PathVariable Long id,
                                   @Valid @RequestBody AddExpenseRequest request) {
        return realEstateService.addExpense(userId(email), id, request);
    }

    @PutMapping("/expenses/{expenseId}")
    public PropertyView updateExpense(@AuthenticationPrincipal String email,
                                      @PathVariable Long expenseId,
                                      @RequestBody UpdateExpenseRequest request) {
        return realEstateService.updateExpense(userId(email), expenseId, request);
    }

    @DeleteMapping("/expenses/{expenseId}")
    public PropertyView deleteExpense(@AuthenticationPrincipal String email,
                                      @PathVariable Long expenseId) {
        return realEstateService.deleteExpense(userId(email), expenseId);
    }

    /** Body of PUT /api/real-estate/{id}/net-worth. */
    public record IncludeRequest(boolean include) {}
}