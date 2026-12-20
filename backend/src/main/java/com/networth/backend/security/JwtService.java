package com.networth.backend.security;

import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Date;

@Service
public class JwtService {

    private final SecretKey key;
    private final long expirationHours;

    public JwtService(@Value("${app.jwt.secret}") String secret,
                      @Value("${app.jwt.expiration-hours}") long expirationHours) {
        this.key = Keys.hmacShaKeyFor(secret.getBytes(StandardCharsets.UTF_8));
        this.expirationHours = expirationHours;
    }

    public String generate(String email) {
        return generate(email, null);
    }

    /**
     * Session token. The optional epoch rides along as the "pe" claim; the
     * auth filter compares it against the user's current token epoch, so a
     * password change/reset instantly invalidates every older session.
     */
    public String generate(String email, String tokenEpoch) {
        Instant now = Instant.now();
        var builder = Jwts.builder()
                .subject(email)
                .issuedAt(Date.from(now))
                .expiration(Date.from(now.plus(expirationHours, ChronoUnit.HOURS)))
                .signWith(key);
        if (tokenEpoch != null) builder.claim("pe", tokenEpoch);
        return builder.compact();
    }

    /**
     * Short-lived token issued after a correct password when 2FA is enabled.
     * Carries typ=2fa and is rejected by the auth filter for API access —
     * it only unlocks POST /api/auth/2fa/login.
     */
    public String generateTwoFactor(String email) {
        Instant now = Instant.now();
        return Jwts.builder()
                .subject(email)
                .claim("typ", "2fa")
                .issuedAt(Date.from(now))
                .expiration(Date.from(now.plusSeconds(300)))
                .signWith(key)
                .compact();
    }

    public String extractEmail(String token) {
        return Jwts.parser()
                .verifyWith(key)
                .build()
                .parseSignedClaims(token)
                .getPayload()
                .getSubject();
    }

    /**
     * Long-lived (30 days) device-trust token: presented at login to skip the
     * 2FA code step. Login-only — like 2FA-pending tokens, it never grants
     * API access (the auth filter rejects any token carrying a typ claim).
     */
    public String generateTrust(String email) {
        Instant now = Instant.now();
        return Jwts.builder()
                .subject(email)
                .claim("typ", "trust")
                .issuedAt(Date.from(now))
                .expiration(Date.from(now.plus(30, ChronoUnit.DAYS)))
                .signWith(key)
                .compact();
    }

    /**
     * Short-lived token for the forgotten-password flow: issued after the
     * email step when 2FA is enabled, redeemed with a TOTP code + new password.
     * Login-only — the auth filter rejects any token carrying a typ claim.
     */
    public String generateReset(String email) {
        Instant now = Instant.now();
        return Jwts.builder()
                .subject(email)
                .claim("typ", "reset")
                .issuedAt(Date.from(now))
                .expiration(Date.from(now.plusSeconds(600)))
                .signWith(key)
                .compact();
    }

    /** Email + token-epoch claim from a session token (no typ); null for typed/invalid tokens. */
    public record SessionTokenInfo(String email, String tokenEpoch) {}

    public SessionTokenInfo extractSessionToken(String token) {
        try {
            var claims = Jwts.parser().verifyWith(key).build()
                    .parseSignedClaims(token).getPayload();
            if (claims.get("typ", String.class) != null) return null;
            return new SessionTokenInfo(claims.getSubject(), claims.get("pe", String.class));
        } catch (Exception e) {
            return null;
        }
    }

    /** Email from a password-reset token; null for other/invalid tokens. */
    public String extractResetTokenEmail(String token) {
        try {
            var claims = Jwts.parser().verifyWith(key).build()
                    .parseSignedClaims(token).getPayload();
            if (!"reset".equals(claims.get("typ", String.class))) return null;
            return claims.getSubject();
        } catch (Exception e) {
            return null;
        }
    }

    /** Email + issued-at from a device-trust token; null for other/invalid tokens. */
    public record TrustTokenInfo(String email, Instant issuedAt) {}

    public TrustTokenInfo extractTrustToken(String token) {
        try {
            var claims = Jwts.parser().verifyWith(key).build()
                    .parseSignedClaims(token).getPayload();
            if (!"trust".equals(claims.get("typ", String.class))) return null;
            return new TrustTokenInfo(claims.getSubject(), claims.getIssuedAt().toInstant());
        } catch (Exception e) {
            return null;
        }
    }

    /** Email from a 2FA-pending token; null for full-auth tokens or invalid ones. */
    public String extractTwoFactorTokenEmail(String token) {
        try {
            var claims = Jwts.parser().verifyWith(key).build()
                    .parseSignedClaims(token).getPayload();
            if (!"2fa".equals(claims.get("typ", String.class))) return null;
            return claims.getSubject();
        } catch (Exception e) {
            return null;
        }
    }
}