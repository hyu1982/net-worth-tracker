package com.networth.backend.service;

import com.networth.backend.domain.AppUser;
import com.networth.backend.dto.AuthDto.AuthResponse;
import com.networth.backend.dto.ProfileDto.ChangePasswordRequest;
import com.networth.backend.dto.ProfileDto.ProfileView;
import com.networth.backend.dto.ProfileDto.TwoFactorSetupResponse;
import com.networth.backend.dto.ProfileDto.UpdateProfileRequest;
import com.networth.backend.repo.AppUserRepository;
import com.networth.backend.security.JwtService;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Profile management: name/email edits (email change re-issues the JWT),
 * password change, and TOTP two-factor enrollment/verification/disable.
 */
@Service
public class ProfileService {

    private final AppUserRepository userRepo;
    private final TotpService totpService;
    private final JwtService jwtService;
    private final org.springframework.security.crypto.password.PasswordEncoder passwordEncoder;

    public ProfileService(AppUserRepository userRepo, TotpService totpService,
                          JwtService jwtService,
                          org.springframework.security.crypto.password.PasswordEncoder passwordEncoder) {
        this.userRepo = userRepo;
        this.totpService = totpService;
        this.jwtService = jwtService;
        this.passwordEncoder = passwordEncoder;
    }

    public ProfileView profile(AppUser user) {
        return new ProfileView(user.getEmail(), user.getFirstName(), user.getLastName(),
                user.isTwoFactorEnabled());
    }

    /** Update names/email. An email change re-issues the JWT for the new address. */
    @Transactional
    public AuthResponse update(String email, UpdateProfileRequest request) {
        AppUser user = requireByEmail(email);
        String newEmail = request.email().trim().toLowerCase();
        if (!newEmail.equals(user.getEmail()) && userRepo.existsByEmail(newEmail)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Email already registered");
        }
        user.setFirstName(trimToNull(request.firstName()));
        user.setLastName(trimToNull(request.lastName()));
        boolean emailChanged = !newEmail.equals(user.getEmail());
        user.setEmail(newEmail);
        userRepo.save(user);
        // JWTs are keyed by email — hand the client a fresh token when it changed
        return new AuthResponse(jwtService.generate(user.getEmail()), user.getEmail(), false, null, null);
    }

    /**
     * Change the password (current-password confirmed). Stamps the password
     * epoch — every other session dies — and returns a fresh token for this
     * session so the user stays signed in.
     */
    @Transactional
    public AuthResponse changePassword(String email, ChangePasswordRequest request) {
        AppUser user = requireByEmail(email);
        if (!passwordEncoder.matches(request.currentPassword(), user.getPasswordHash())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Current password is incorrect");
        }
        user.setPasswordHash(passwordEncoder.encode(request.newPassword()));
        user.setPasswordChangedAt(java.time.Instant.now());
        user.setTokenEpoch(java.util.UUID.randomUUID().toString()); // kills all other sessions
        userRepo.save(user);
        return new AuthResponse(jwtService.generate(user.getEmail(), user.getTokenEpoch()),
                user.getEmail(), false, null, null);
    }

    /**
     * Start 2FA enrollment: password-confirmed, generates and stores a fresh
     * secret but does NOT enable until a code is verified (POST /2fa/enable).
     */
    @Transactional
    public TwoFactorSetupResponse setup2fa(String email, String password) {
        AppUser user = requireByEmail(email);
        if (!passwordEncoder.matches(password, user.getPasswordHash())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Password is incorrect");
        }
        String secret = totpService.generateSecret();
        user.setTwoFactorSecret(secret);
        user.setTwoFactorEnabled(false);
        // New secret era — device-trust tokens from before now stop working
        user.setTwoFactorTrustAfter(java.time.Instant.now());
        userRepo.save(user);
        return new TwoFactorSetupResponse(secret, totpService.otpauthUri(user.getEmail(), secret));
    }

    /** Confirm enrollment with the first authenticator code. */
    @Transactional
    public ProfileView enable2fa(String email, String code) {
        AppUser user = requireByEmail(email);
        if (user.getTwoFactorSecret() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Run 2FA setup first");
        }
        if (!totpService.verify(user.getTwoFactorSecret(), code)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid code — check the app and try again");
        }
        user.setTwoFactorEnabled(true);
        // Trust epoch: only tokens issued from now on can skip the code step
        user.setTwoFactorTrustAfter(java.time.Instant.now());
        userRepo.save(user);
        return profile(user);
    }

    /** Disable 2FA (password-confirmed) and wipe the secret. */
    @Transactional
    public void disable2fa(String email, String password) {
        AppUser user = requireByEmail(email);
        if (!passwordEncoder.matches(password, user.getPasswordHash())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Password is incorrect");
        }
        user.setTwoFactorEnabled(false);
        user.setTwoFactorSecret(null);
        user.setTwoFactorTrustAfter(null);
        userRepo.save(user);
    }

    private AppUser requireByEmail(String email) {
        return userRepo.findByEmail(email)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Unknown user"));
    }

    private static String trimToNull(String value) {
        if (value == null) return null;
        String t = value.trim();
        return t.isEmpty() ? null : t;
    }
}