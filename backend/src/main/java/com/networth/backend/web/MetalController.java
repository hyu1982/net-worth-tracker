package com.networth.backend.web;

import com.networth.backend.dto.MetalDto.AddMetalPurchaseRequest;
import com.networth.backend.dto.MetalDto.AddMetalRequest;
import com.networth.backend.dto.MetalDto.AddMetalSaleRequest;
import com.networth.backend.dto.MetalDto.MetalLiveQuote;
import com.networth.backend.dto.MetalDto.MetalView;
import com.networth.backend.service.AuthService;
import com.networth.backend.service.MetalService;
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

/** Precious-metals ledger — separate from accounts and net worth. */
@RestController
@RequestMapping("/api/metals")
public class MetalController {

    private final MetalService metalService;
    private final AuthService authService;

    public MetalController(MetalService metalService, AuthService authService) {
        this.metalService = metalService;
        this.authService = authService;
    }

    private Long userId(String email) {
        return authService.requireUser(email).getId();
    }

    @GetMapping
    public List<MetalView> list(@AuthenticationPrincipal String email) {
        return metalService.list(userId(email));
    }

    /** On-demand live price snapshot (display-only, never persisted). */
    @GetMapping("/live-quotes")
    public List<MetalLiveQuote> liveQuotes(@AuthenticationPrincipal String email) {
        return metalService.liveQuotes(userId(email));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public MetalView add(@AuthenticationPrincipal String email,
                         @Valid @RequestBody AddMetalRequest request) {
        return metalService.add(userId(email), request);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@AuthenticationPrincipal String email, @PathVariable Long id) {
        metalService.delete(userId(email), id);
    }

    /** Record a purchase line (qty in oz or g, date, description, amount paid). */
    @PostMapping("/{id}/purchases")
    public MetalView addPurchase(@AuthenticationPrincipal String email,
                                 @PathVariable Long id,
                                 @Valid @RequestBody AddMetalPurchaseRequest request) {
        return metalService.addPurchase(userId(email), id, request);
    }

    /** Record a sale line (qty in oz or g, date, description, proceeds). */
    @PostMapping("/{id}/sales")
    public MetalView addSale(@AuthenticationPrincipal String email,
                             @PathVariable Long id,
                             @Valid @RequestBody AddMetalSaleRequest request) {
        return metalService.addSale(userId(email), id, request);
    }

    @DeleteMapping("/purchases/{purchaseId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deletePurchase(@AuthenticationPrincipal String email,
                               @PathVariable Long purchaseId) {
        metalService.deletePurchase(userId(email), purchaseId);
    }

    @DeleteMapping("/sales/{saleId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteSale(@AuthenticationPrincipal String email, @PathVariable Long saleId) {
        metalService.deleteSale(userId(email), saleId);
    }
}