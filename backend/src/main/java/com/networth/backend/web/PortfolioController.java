package com.networth.backend.web;

import com.networth.backend.dto.PortfolioDto.AddHoldingRequest;
import com.networth.backend.dto.PortfolioDto.CreateRequest;
import com.networth.backend.dto.PortfolioDto.PortfolioView;
import com.networth.backend.dto.PortfolioDto.UpdateHoldingRequest;
import com.networth.backend.service.AuthService;
import com.networth.backend.service.PortfolioService;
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

/** Manual (non-Plaid) portfolios with position management. */
@RestController
@RequestMapping("/api")
public class PortfolioController {

    private final PortfolioService portfolioService;
    private final AuthService authService;

    public PortfolioController(PortfolioService portfolioService, AuthService authService) {
        this.portfolioService = portfolioService;
        this.authService = authService;
    }

    private Long userId(String email) {
        return authService.requireUser(email).getId();
    }

    @GetMapping("/portfolios")
    public List<PortfolioView> list(@AuthenticationPrincipal String email) {
        return portfolioService.listManual(userId(email));
    }

    @PostMapping("/portfolios")
    @ResponseStatus(HttpStatus.CREATED)
    public PortfolioView create(@AuthenticationPrincipal String email,
                                @Valid @RequestBody CreateRequest request) {
        return portfolioService.create(userId(email), request);
    }

    @DeleteMapping("/portfolios/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@AuthenticationPrincipal String email, @PathVariable Long id) {
        portfolioService.delete(userId(email), id);
    }

    @PostMapping("/portfolios/{id}/holdings")
    public PortfolioView addHolding(@AuthenticationPrincipal String email,
                                    @PathVariable Long id,
                                    @Valid @RequestBody AddHoldingRequest request) {
        return portfolioService.addHolding(userId(email), id, request);
    }

    @PutMapping("/holdings/{id}")
    public PortfolioView updateHolding(@AuthenticationPrincipal String email,
                                       @PathVariable Long id,
                                       @RequestBody UpdateHoldingRequest request) {
        return portfolioService.updateHolding(userId(email), id, request);
    }

    @DeleteMapping("/holdings/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteHolding(@AuthenticationPrincipal String email, @PathVariable Long id) {
        portfolioService.deleteHolding(userId(email), id);
    }
}