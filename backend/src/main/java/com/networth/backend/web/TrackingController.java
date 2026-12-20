package com.networth.backend.web;

import com.networth.backend.dto.TrackingDto.TrackingItemView;
import com.networth.backend.dto.TrackingDto.UpdateTrackingRequest;
import com.networth.backend.service.AuthService;
import com.networth.backend.service.MarketDataService;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.http.HttpStatus;

import java.util.List;

/** Per-user include/exclude preferences for daily refresh + live snapshots. */
@RestController
@RequestMapping("/api/tracking")
public class TrackingController {

    private final MarketDataService marketDataService;
    private final AuthService authService;

    public TrackingController(MarketDataService marketDataService, AuthService authService) {
        this.marketDataService = marketDataService;
        this.authService = authService;
    }

    private Long userId(String email) {
        return authService.requireUser(email).getId();
    }

    @GetMapping
    public List<TrackingItemView> list(@AuthenticationPrincipal String email) {
        return marketDataService.listTrackable(userId(email));
    }

    @PutMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void setTracked(@AuthenticationPrincipal String email,
                           @PathVariable Long id,
                           @RequestBody UpdateTrackingRequest request) {
        marketDataService.setTracked(userId(email), id, request.tracked());
    }
}