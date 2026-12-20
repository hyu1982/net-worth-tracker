package com.networth.backend.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** Profile management: names, email, password, TOTP two-factor. */
public final class ProfileDto {

    private ProfileDto() {}

    public record ProfileView(
            String email,
            String firstName,
            String lastName,
            boolean twoFactorEnabled) {}

    /** Body of PUT /api/profile — blank names clear; email must be unique. */
    public record UpdateProfileRequest(
            @Size(max = 80) String firstName,
            @Size(max = 80) String lastName,
            @NotBlank @Email String email) {}

    /** Body of PUT /api/profile/password. */
    public record ChangePasswordRequest(
            @NotBlank String currentPassword,
            @NotBlank @Size(min = 8, message = "Password must be at least 8 characters") String newPassword) {}

    /** Body of POST /api/profile/2fa/setup and /disable — password confirmation. */
    public record PasswordRequest(@NotBlank String password) {}

    /** Body of POST /api/profile/2fa/enable — the first authenticator code. */
    public record CodeRequest(@NotBlank String code) {}

    /** Enrollment payload: scan the QR (otpauthUri) or type the secret. */
    public record TwoFactorSetupResponse(String secret, String otpauthUri) {}
}