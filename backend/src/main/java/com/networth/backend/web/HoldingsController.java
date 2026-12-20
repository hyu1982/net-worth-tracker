package com.networth.backend.web;

import com.networth.backend.dto.HoldingDto.AddLotRequest;
import com.networth.backend.dto.HoldingDto.AddPositionRequest;
import com.networth.backend.dto.HoldingDto.HoldingView;
import com.networth.backend.dto.HoldingDto.PerformanceView;
import com.networth.backend.dto.HoldingDto.SetCashRequest;
import com.networth.backend.dto.HoldingDto.SetSymbolRequest;
import com.networth.backend.dto.HoldingDto.UpdateHoldingDatesRequest;
import com.networth.backend.dto.HoldingDto.UpdateLotRequest;
import com.networth.backend.dto.SaleDto.RecordSaleRequest;
import com.networth.backend.dto.SaleDto.SaleView;
import jakarta.validation.Valid;
import com.networth.backend.service.AuthService;
import com.networth.backend.service.HoldingService;
import com.networth.backend.service.SaleService;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDate;
import java.util.List;

@RestController
@RequestMapping("/api/holdings")
public class HoldingsController {

    private final HoldingService holdingService;
    private final AuthService authService;
    private final SaleService saleService;

    public HoldingsController(HoldingService holdingService, AuthService authService,
                              SaleService saleService) {
        this.holdingService = holdingService;
        this.authService = authService;
        this.saleService = saleService;
    }

    /**
     * Holdings feed. `includeHidden=true` also returns positions of accounts
     * hidden on the Tracking page — used by the Portfolios management page.
     */
    @GetMapping
    public List<HoldingView> holdings(@AuthenticationPrincipal String email,
                                      @RequestParam(defaultValue = "false") boolean includeHidden) {
        return holdingService.listHoldings(authService.requireUser(email).getId(), includeHidden);
    }

    /** Performance of each position over a date range (from/to inclusive, ISO dates). */
    @GetMapping("/performance")
    public List<PerformanceView> performance(
            @AuthenticationPrincipal String email,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        if (from.isAfter(to)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "'from' must be on or before 'to'");
        }
        return holdingService.performance(authService.requireUser(email).getId(), from, to);
    }

    /** Set reference purchase/sale dates on a holding (null clears a date). */
    @PutMapping("/{id}/dates")
    public HoldingView updateDates(@AuthenticationPrincipal String email,
                                   @PathVariable Long id,
                                   @RequestBody UpdateHoldingDatesRequest request) {
        return holdingService.updateDates(authService.requireUser(email).getId(), id, request);
    }

    /**
     * Manually assign a Yahoo-validated symbol to any holding — the fix for
     * Plaid mutual funds that arrive without tickers. Backfills price history.
     */
    @PutMapping("/{id}/symbol")
    public HoldingView setSymbol(@AuthenticationPrincipal String email,
                                 @PathVariable Long id,
                                 @Valid @RequestBody SetSymbolRequest request) {
        return holdingService.setSymbol(authService.requireUser(email).getId(), id, request);
    }

    /** Manual cash override — cash positions are excluded from symbol allocation. */
    @PutMapping("/{id}/cash")
    public HoldingView setCash(@AuthenticationPrincipal String email,
                               @PathVariable Long id,
                               @RequestBody SetCashRequest request) {
        return holdingService.setCash(authService.requireUser(email).getId(), id, request);
    }

    /** Record another purchase (lot) of a symbol in a manual position. */
    @PostMapping("/{id}/lots")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void addLot(@AuthenticationPrincipal String email,
                       @PathVariable Long id,
                       @Valid @RequestBody AddLotRequest request) {
        holdingService.addLot(authService.requireUser(email).getId(), id, request);
    }

    /** Edit one purchase lot (date/qty/price); position re-aggregates. */
    @PutMapping("/lots/{lotId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void updateLot(@AuthenticationPrincipal String email,
                          @PathVariable Long lotId,
                          @Valid @RequestBody UpdateLotRequest request) {
        holdingService.updateLot(authService.requireUser(email).getId(), lotId, request);
    }

    /** Delete one purchase lot; removes the whole position if it was the last lot. */
    @DeleteMapping("/lots/{lotId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteLot(@AuthenticationPrincipal String email,
                          @PathVariable Long lotId) {
        holdingService.deleteLot(authService.requireUser(email).getId(), lotId);
    }

    /**
     * Manually add a position to any owned account — for institutions that
     * return no holdings through Plaid (e.g. Fidelity 401k/Roth). Yahoo-
     * validated symbol; creates the holding plus its first purchase lot.
     */
    @PostMapping("/positions")
    public HoldingView addPosition(@AuthenticationPrincipal String email,
                                   @Valid @RequestBody AddPositionRequest request) {
        return holdingService.addPosition(authService.requireUser(email).getId(), request);
    }

    /**
     * Manual reconciliation ("sync from lots"): re-derive the position's
     * quantity/cost basis from its recorded purchase lots — for manually
     * managed entries (imported tax lots, hand-added positions).
     */
    @PostMapping("/{id}/sync-from-lots")
    public HoldingView syncFromLots(@AuthenticationPrincipal String email, @PathVariable Long id) {
        return holdingService.syncFromLots(authService.requireUser(email).getId(), id);
    }

    // ==================== sales (realized gain/loss) ====================

    /**
     * Record a sale of a position (Plaid or manual). Shares are matched
     * against purchase lots FIFO (default) or LIFO; purchase lots themselves
     * are never mutated — the sale records which lots it consumed.
     */
    @PostMapping("/{id}/sales")
    public SaleView recordSale(@AuthenticationPrincipal String email,
                               @PathVariable Long id,
                               @Valid @RequestBody RecordSaleRequest request) {
        return saleService.recordSale(authService.requireUser(email).getId(), id, request);
    }

    /** All recorded sales, newest first; optional from/to date bounds. */
    @GetMapping("/sales")
    public List<SaleView> listSales(@AuthenticationPrincipal String email,
                                    @RequestParam(required = false)
                                    @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                                    @RequestParam(required = false)
                                    @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return saleService.listSales(authService.requireUser(email).getId(), from, to);
    }

    /** Delete a recorded sale (its lot allocations are released). */
    @DeleteMapping("/sales/{saleId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteSale(@AuthenticationPrincipal String email, @PathVariable Long saleId) {
        saleService.deleteSale(authService.requireUser(email).getId(), saleId);
    }
}