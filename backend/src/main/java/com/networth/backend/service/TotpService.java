package com.networth.backend.service;

import org.springframework.stereotype.Service;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.ByteBuffer;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;

/**
 * Minimal RFC 6238 TOTP (authenticator-app codes): HMAC-SHA1, 6 digits,
 * 30-second steps, ±1 step clock-skew tolerance on verification.
 */
@Service
public class TotpService {

    private static final String BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    private static final int SECRET_BYTES = 20;
    private static final int DIGITS = 6;
    private static final int PERIOD_SECONDS = 30;
    private static final int SKEW_STEPS = 1;

    private final SecureRandom random = new SecureRandom();

    /** Fresh base32-encoded secret for enrollment (20 bytes → 32 chars, no padding). */
    public String generateSecret() {
        byte[] bytes = new byte[SECRET_BYTES];
        random.nextBytes(bytes);
        StringBuilder sb = new StringBuilder();
        int buffer = 0;
        int bitsLeft = 0;
        for (byte b : bytes) {
            buffer = (buffer << 8) | (b & 0xff);
            bitsLeft += 8;
            while (bitsLeft >= 5) {
                bitsLeft -= 5;
                sb.append(BASE32_ALPHABET.charAt((buffer >> bitsLeft) & 31));
            }
        }
        if (bitsLeft > 0) {
            sb.append(BASE32_ALPHABET.charAt((buffer << (5 - bitsLeft)) & 31));
        }
        return sb.toString();
    }

    /** otpauth:// URI for QR enrollment in authenticator apps. */
    public String otpauthUri(String accountName, String secret) {
        return "otpauth://totp/NetWorthTracker:" + accountName
                + "?secret=" + secret
                + "&issuer=NetWorthTracker&digits=" + DIGITS
                + "&period=" + PERIOD_SECONDS;
    }

    /** Verify a 6-digit code against the secret with ±1 step skew tolerance. */
    public boolean verify(String secretBase32, String code) {
        if (secretBase32 == null || code == null) return false;
        String trimmed = code.trim();
        if (trimmed.length() != DIGITS) return false;
        try {
            byte[] key = base32Decode(secretBase32);
            long counter = System.currentTimeMillis() / 1000 / PERIOD_SECONDS;
            for (int skew = -SKEW_STEPS; skew <= SKEW_STEPS; skew++) {
                if (constantTimeEquals(codeAt(key, counter + skew), trimmed)) {
                    return true;
                }
            }
            return false;
        } catch (GeneralSecurityException e) {
            return false;
        }
    }

    private static String codeAt(byte[] key, long counter) throws GeneralSecurityException {
        Mac mac = Mac.getInstance("HmacSHA1");
        mac.init(new SecretKeySpec(key, "HmacSHA1"));
        byte[] hash = mac.doFinal(ByteBuffer.allocate(8).putLong(counter).array());
        int offset = hash[hash.length - 1] & 0x0f;
        int binary = ((hash[offset] & 0x7f) << 24)
                | ((hash[offset + 1] & 0xff) << 16)
                | ((hash[offset + 2] & 0xff) << 8)
                | (hash[offset + 3] & 0xff);
        String code = Integer.toString(binary % (int) Math.pow(10, DIGITS));
        return "0".repeat(DIGITS - code.length()) + code;
    }

    private static boolean constantTimeEquals(String a, String b) {
        if (a.length() != b.length()) return false;
        int diff = 0;
        for (int i = 0; i < a.length(); i++) diff |= a.charAt(i) ^ b.charAt(i);
        return diff == 0;
    }

    private static byte[] base32Decode(String encoded) {
        String s = encoded.trim().replace("=", "").toUpperCase();
        int buffer = 0;
        int bitsLeft = 0;
        byte[] out = new byte[s.length() * 5 / 8];
        int index = 0;
        for (char c : s.toCharArray()) {
            int val = BASE32_ALPHABET.indexOf(c);
            if (val < 0) throw new IllegalArgumentException("Invalid base32 character: " + c);
            buffer = (buffer << 5) | val;
            bitsLeft += 5;
            if (bitsLeft >= 8) {
                bitsLeft -= 8;
                out[index++] = (byte) ((buffer >> bitsLeft) & 0xff);
            }
        }
        return out;
    }
}