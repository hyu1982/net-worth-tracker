package com.networth.backend.web;

import com.networth.backend.dto.AuthDto.AuthResponse;
import com.networth.backend.dto.ProfileDto.ChangePasswordRequest;
import com.networth.backend.dto.ProfileDto.CodeRequest;
import com.networth.backend.dto.ProfileDto.PasswordRequest;
import com.networth.backend.dto.ProfileDto.ProfileView;
import com.networth.backend.dto.ProfileDto.TwoFactorSetupResponse;
import com.networth.backend.dto.ProfileDto.UpdateProfileRequest;
import com.networth.backend.service.AuthService;
import com.networth.backend.service.ProfileService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Profile: names, email, password, TOTP two-factor. */
@RestController
@RequestMapping("/api/profile")
public class ProfileController {

    private final ProfileService profileService;
    private final AuthService authService;

    public ProfileController(ProfileService profileService, AuthService authService) {
        this.profileService = profileService;
        this.authService = authService;
    }

    @GetMapping
    public ProfileView profile(@AuthenticationPrincipal String email) {
        return profileService.profile(authService.requireUser(email));
    }

    /** Update names/email — returns a fresh session token (email may have changed). */
    @PutMapping
    public AuthResponse update(@AuthenticationPrincipal String email,
                               @Valid @RequestBody UpdateProfileRequest request) {
        return profileService.update(email, request);
    }

    /** Returns a fresh session token — the old one dies with the password epoch. */
    @PutMapping("/password")
    public AuthResponse changePassword(@AuthenticationPrincipal String email,
                                       @Valid @RequestBody ChangePasswordRequest request) {
        return profileService.changePassword(email, request);
    }

    /** Start 2FA enrollment: returns the secret + otpauth URI (QR-encodable). */
    @PostMapping("/2fa/setup")
    public TwoFactorSetupResponse setup2fa(@AuthenticationPrincipal String email,
                                           @Valid @RequestBody PasswordRequest request) {
        return profileService.setup2fa(email, request.password());
    }

    /** Confirm enrollment with the first authenticator code. */
    @PostMapping("/2fa/enable")
    public ProfileView enable2fa(@AuthenticationPrincipal String email,
                                 @Valid @RequestBody CodeRequest request) {
        return profileService.enable2fa(email, request.code());
    }

    @PostMapping("/2fa/disable")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void disable2fa(@AuthenticationPrincipal String email,
                           @Valid @RequestBody PasswordRequest request) {
        profileService.disable2fa(email, request.password());
    }
}