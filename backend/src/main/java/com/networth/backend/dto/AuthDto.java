package com.networth.backend.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public final class AuthDto {

    private AuthDto() {}

    public record RegisterRequest(
            @NotBlank @Email String email,
            @NotBlank @Size(min = 8, message = "Password must be at least 8 characters") String password,
            /** Honeypot — must arrive blank (hidden field bots auto-fill). */
            String website,
            /** Client clock when the register form rendered — anti-bot time trap. */
            Long loadedAt) {}

    /** trustToken: optional stored device-trust token — a valid one skips the 2FA step. */
    public record LoginRequest(
            @NotBlank String email,
            @NotBlank String password,
            String trustToken) {}

    /**
     * Login/register result. When twoFactorRequired is true, token is null and
     * the client must POST the code to /api/auth/2fa/login with pendingToken.
     */
    public record AuthResponse(
            String token,
            String email,
            boolean twoFactorRequired,
            String pendingToken,
            /** Present when the 2FA login checked "trust this browser" — store it. */
            String trustToken) {}

    /** Body of POST /api/auth/2fa/login — pending token, code, optional device trust. */
    public record TwoFactorLoginRequest(
            @NotBlank String token,
            @NotBlank String code,
            Boolean trustDevice) {}

    /** Body of POST /api/auth/reset-password/request — the email step. */
    public record ResetRequest(@NotBlank @Email String email) {}

    /**
     * Result of the email step. challengeIssued=false means self-reset is
     * unavailable (no account, or 2FA not enabled — the authenticator app is
     * the identity proof for password resets).
     */
    public record ResetChallengeResponse(boolean challengeIssued, String resetToken) {}

    /** Body of POST /api/auth/reset-password/confirm — code + new password. */
    public record ResetConfirmRequest(
            @NotBlank String token,
            @NotBlank String code,
            @NotBlank @Size(min = 8, message = "Password must be at least 8 characters") String newPassword) {}
}