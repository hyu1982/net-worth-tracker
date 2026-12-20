package com.networth.backend.web;

import com.networth.backend.dto.CryptoDto.AddCryptoRequest;
import com.networth.backend.dto.CryptoDto.CryptoCoinView;
import com.networth.backend.dto.CryptoDto.CryptoPricesReport;
import com.networth.backend.service.AuthService;
import com.networth.backend.service.CryptoService;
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

/** Crypto price watchlist — Yahoo snapshots, on demand, unrelated to Plaid. */
@RestController
@RequestMapping("/api/crypto")
public class CryptoController {

    private final CryptoService cryptoService;
    private final AuthService authService;

    public CryptoController(CryptoService cryptoService, AuthService authService) {
        this.cryptoService = cryptoService;
        this.authService = authService;
    }

    private Long userId(String email) {
        return authService.requireUser(email).getId();
    }

    @GetMapping
    public List<CryptoCoinView> coins(@AuthenticationPrincipal String email) {
        return cryptoService.coins(userId(email));
    }

    /**
     * On-demand report: watchlist prices + Plaid crypto holdings valued at
     * the live prices (never persisted).
     */
    @GetMapping("/prices")
    public CryptoPricesReport prices(@AuthenticationPrincipal String email) {
        return cryptoService.prices(userId(email));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public CryptoCoinView add(@AuthenticationPrincipal String email,
                              @Valid @RequestBody AddCryptoRequest request) {
        return cryptoService.add(userId(email), request);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void remove(@AuthenticationPrincipal String email, @PathVariable Long id) {
        cryptoService.remove(userId(email), id);
    }
}