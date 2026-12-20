package com.networth.backend.web;

import com.networth.backend.dto.StockLedgerDto.AddEntryRequest;
import com.networth.backend.dto.StockLedgerDto.AddStockRequest;
import com.networth.backend.dto.StockLedgerDto.StockView;
import com.networth.backend.service.AuthService;
import com.networth.backend.service.StockLedgerService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * Manual stock purchase ledger — the equities twin of the metals ledger.
 * Purely user-entered reference data; Plaid syncs never touch it.
 */
@RestController
@RequestMapping("/api/stock-ledger")
public class StockLedgerController {

    private final StockLedgerService service;
    private final AuthService authService;

    public StockLedgerController(StockLedgerService service, AuthService authService) {
        this.service = service;
        this.authService = authService;
    }

    private Long userId(String email) {
        return authService.requireUser(email).getId();
    }

    /** All ledger-tracked stocks with derived totals + entries. */
    @GetMapping
    public List<StockView> list(@AuthenticationPrincipal String email) {
        return service.list(userId(email));
    }

    /** Track a stock in the ledger (Yahoo-validated; history backfills). */
    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public StockView add(@AuthenticationPrincipal String email,
                         @Valid @RequestBody AddStockRequest request) {
        return service.add(userId(email), request);
    }

    /** Stop tracking a stock — removes its ledger entries too. */
    @DeleteMapping("/{securityId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void remove(@AuthenticationPrincipal String email, @PathVariable Long securityId) {
        service.remove(userId(email), securityId);
    }

    /** Record a purchase or sale line. */
    @PostMapping("/{securityId}/entries")
    public StockView addEntry(@AuthenticationPrincipal String email,
                              @PathVariable Long securityId,
                              @Valid @RequestBody AddEntryRequest request) {
        return service.addEntry(userId(email), securityId, request);
    }

    /** Delete one ledger line. */
    @DeleteMapping("/entries/{entryId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteEntry(@AuthenticationPrincipal String email, @PathVariable Long entryId) {
        service.deleteEntry(userId(email), entryId);
    }
}