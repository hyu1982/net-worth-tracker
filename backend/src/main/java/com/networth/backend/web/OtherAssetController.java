package com.networth.backend.web;

import com.networth.backend.dto.OtherAssetDto.AssetView;
import com.networth.backend.dto.OtherAssetDto.UpsertAssetRequest;
import com.networth.backend.service.AuthService;
import com.networth.backend.service.OtherAssetService;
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
 * Other assets — general manual ledger (vehicles, collectibles, cash-value
 * policies, loans receivable, …). Included assets count toward net worth.
 */
@RestController
@RequestMapping("/api/other-assets")
public class OtherAssetController {

    private final OtherAssetService otherAssetService;
    private final AuthService authService;

    public OtherAssetController(OtherAssetService otherAssetService, AuthService authService) {
        this.otherAssetService = otherAssetService;
        this.authService = authService;
    }

    private Long userId(String email) {
        return authService.requireUser(email).getId();
    }

    @GetMapping
    public List<AssetView> list(@AuthenticationPrincipal String email) {
        return otherAssetService.list(userId(email));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public AssetView create(@AuthenticationPrincipal String email,
                            @Valid @RequestBody UpsertAssetRequest request) {
        return otherAssetService.create(userId(email), request);
    }

    @PutMapping("/{id}")
    public AssetView update(@AuthenticationPrincipal String email,
                            @PathVariable Long id, @Valid @RequestBody UpsertAssetRequest request) {
        return otherAssetService.update(userId(email), id, request);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@AuthenticationPrincipal String email, @PathVariable Long id) {
        otherAssetService.delete(userId(email), id);
    }

    /** Flip the per-asset include-in-net-worth flag. */
    @PutMapping("/{id}/net-worth")
    public AssetView setIncludeInNetWorth(@AuthenticationPrincipal String email,
                                          @PathVariable Long id,
                                          @RequestBody IncludeRequest request) {
        return otherAssetService.setIncludeInNetWorth(userId(email), id, request.include());
    }

    /** Body of PUT /api/other-assets/{id}/net-worth. */
    public record IncludeRequest(boolean include) {}
}