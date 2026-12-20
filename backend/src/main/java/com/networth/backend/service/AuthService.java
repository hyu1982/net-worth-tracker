package com.networth.backend.service;

import com.networth.backend.domain.AppUser;
import com.networth.backend.dto.AuthDto.AuthResponse;
import com.networth.backend.dto.AuthDto.LoginRequest;
import com.networth.backend.dto.AuthDto.RegisterRequest;
import com.networth.backend.dto.AuthDto.ResetChallengeResponse;
import com.networth.backend.dto.AuthDto.ResetConfirmRequest;
import com.networth.backend.dto.AuthDto.TwoFactorLoginRequest;
import com.networth.backend.repo.AppUserRepository;
import com.networth.backend.security.JwtService;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class AuthService {

    private final AppUserRepository userRepo;
    private final PasswordEncoder passwordEncoder;
    private final JwtService jwtService;
    private final TotpService totpService;

    public AuthService(AppUserRepository userRepo, PasswordEncoder passwordEncoder,
                       JwtService jwtService, TotpService totpService) {
        this.userRepo = userRepo;
        this.passwordEncoder = passwordEncoder;
        this.jwtService = jwtService;
        this.totpService = totpService;
    }

    @Transactional
    public AuthResponse register(RegisterRequest request) {
        if (userRepo.existsByEmail(request.email())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Email already registered");
        }
        AppUser user = new AppUser();
        user.setEmail(request.email());
        user.setPasswordHash(passwordEncoder.encode(request.password()));
        userRepo.save(user);
        return new AuthResponse(jwtService.generate(user.getEmail()), user.getEmail(), false, null, null);
    }

    public AuthResponse login(LoginRequest request) {
        AppUser user = userRepo.findByEmail(request.email())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid credentials"));
        if (!passwordEncoder.matches(request.password(), user.getPasswordHash())) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid credentials");
        }
        if (user.isTwoFactorEnabled()) {
            // A valid, post-epoch device-trust token skips the code step
            if (isTrustedDevice(user, request.trustToken())) {
                return new AuthResponse(jwtService.generate(user.getEmail(), user.getTokenEpoch()),
                        user.getEmail(), false, null, null);
            }
            // Password OK — hand out a short-lived pending token, not full access
            return new AuthResponse(null, user.getEmail(), true,
                    jwtService.generateTwoFactor(user.getEmail()), null);
        }
        return new AuthResponse(jwtService.generate(user.getEmail(), user.getTokenEpoch()),
                user.getEmail(), false, null, null);
    }

    /** True when the presented trust token is valid for this user and post-epoch. */
    private boolean isTrustedDevice(AppUser user, String trustToken) {
        if (trustToken == null || trustToken.isBlank()) return false;
        JwtService.TrustTokenInfo info = jwtService.extractTrustToken(trustToken);
        if (info == null || !info.email().equals(user.getEmail())) return false;
        var epoch = user.getTwoFactorTrustAfter();
        // No epoch set (legacy enrollment) → accept; otherwise token must be at/after it
        return epoch == null || !info.issuedAt().isBefore(epoch);
    }

    /** Complete a 2FA login: pending token + authenticator code → full session. */
    public AuthResponse verifyTwoFactorLogin(TwoFactorLoginRequest request) {
        String email = jwtService.extractTwoFactorTokenEmail(request.token());
        if (email == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid or expired login attempt — sign in again");
        }
        AppUser user = userRepo.findByEmail(email)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Unknown user"));
        if (!user.isTwoFactorEnabled() || user.getTwoFactorSecret() == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "2FA is no longer enabled — sign in again");
        }
        if (!totpService.verify(user.getTwoFactorSecret(), request.code())) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid authentication code");
        }
        String trust = Boolean.TRUE.equals(request.trustDevice())
                ? jwtService.generateTrust(user.getEmail()) : null;
        return new AuthResponse(jwtService.generate(user.getEmail(), user.getTokenEpoch()),
                user.getEmail(), false, null, trust);
    }

    /**
     * Forgotten-password email step: issues a short-lived reset token only
     * when the account exists AND has 2FA enabled (the authenticator app is
     * the identity proof — no email provider needed). Same response shape
     * either way to avoid leaking account existence beyond what the login
     * screen already reveals.
     */
    public ResetChallengeResponse requestPasswordReset(String email) {
        AppUser user = userRepo.findByEmail(email.trim().toLowerCase()).orElse(null);
        if (user == null || !user.isTwoFactorEnabled() || user.getTwoFactorSecret() == null) {
            return new ResetChallengeResponse(false, null);
        }
        return new ResetChallengeResponse(true, jwtService.generateReset(user.getEmail()));
    }

    /**
     * Redeem the reset: TOTP code + new password. Sets the new password, kills
     * all existing sessions (password epoch) and invalidates 30-day device
     * trust, then returns a fresh session (auto sign-in).
     */
    @Transactional
    public AuthResponse confirmPasswordReset(ResetConfirmRequest request) {
        String email = jwtService.extractResetTokenEmail(request.token());
        if (email == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED,
                    "Invalid or expired reset attempt — start over");
        }
        AppUser user = userRepo.findByEmail(email)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Unknown user"));
        if (!user.isTwoFactorEnabled() || user.getTwoFactorSecret() == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "2FA is no longer enabled — start over");
        }
        if (!totpService.verify(user.getTwoFactorSecret(), request.code())) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid authentication code");
        }
        user.setPasswordHash(passwordEncoder.encode(request.newPassword()));
        user.setPasswordChangedAt(java.time.Instant.now());   // informational
        user.setTokenEpoch(java.util.UUID.randomUUID().toString()); // kills old sessions
        user.setTwoFactorTrustAfter(java.time.Instant.now()); // kills 30-day trust
        userRepo.save(user);
        return new AuthResponse(jwtService.generate(user.getEmail(), user.getTokenEpoch()),
                user.getEmail(), false, null, null);
    }

    public AppUser requireUser(String email) {
        return userRepo.findByEmail(email)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Unknown user"));
    }
}