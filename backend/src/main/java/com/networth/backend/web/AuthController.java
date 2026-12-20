package com.networth.backend.web;

import com.networth.backend.dto.AuthDto.AuthResponse;
import com.networth.backend.dto.AuthDto.LoginRequest;
import com.networth.backend.dto.AuthDto.RegisterRequest;
import com.networth.backend.dto.AuthDto.ResetChallengeResponse;
import com.networth.backend.dto.AuthDto.ResetConfirmRequest;
import com.networth.backend.dto.AuthDto.ResetRequest;
import com.networth.backend.dto.AuthDto.TwoFactorLoginRequest;
import com.networth.backend.service.AuthService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private final AuthService authService;

    public AuthController(AuthService authService) {
        this.authService = authService;
    }

    @PostMapping("/register")
    public AuthResponse register(@Valid @RequestBody RegisterRequest request) {
        // Anti-spam: hidden honeypot must be blank, and the form must have been
        // open for at least 3 seconds (|skew| — client clocks vary). Bots that
        // POST directly fail both checks; real users never see them.
        if (request.website() != null && !request.website().isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Registration rejected");
        }
        if (request.loadedAt() == null
                || Math.abs(System.currentTimeMillis() - request.loadedAt()) < 3_000) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Registration rejected — reload the page and try again");
        }
        return authService.register(request);
    }

    @PostMapping("/login")
    public AuthResponse login(@Valid @RequestBody LoginRequest request) {
        return authService.login(request);
    }

    /** Second step of a 2FA login: pending token + authenticator code. */
    @PostMapping("/2fa/login")
    public AuthResponse twoFactorLogin(@Valid @RequestBody TwoFactorLoginRequest request) {
        return authService.verifyTwoFactorLogin(request);
    }

    /**
     * Forgotten-password email step. Issues a reset challenge only when the
     * account has 2FA enabled (authenticator app = identity proof).
     */
    @PostMapping("/reset-password/request")
    public ResetChallengeResponse requestPasswordReset(@Valid @RequestBody ResetRequest request) {
        return authService.requestPasswordReset(request.email());
    }

    /** Redeem a reset: TOTP code + new password → fresh session. */
    @PostMapping("/reset-password/confirm")
    public AuthResponse confirmPasswordReset(@Valid @RequestBody ResetConfirmRequest request) {
        return authService.confirmPasswordReset(request);
    }
}