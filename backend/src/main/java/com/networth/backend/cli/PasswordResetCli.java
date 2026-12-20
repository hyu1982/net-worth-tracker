package com.networth.backend.cli;

import com.networth.backend.domain.AppUser;
import com.networth.backend.repo.AppUserRepository;
import org.springframework.boot.CommandLineRunner;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

import java.util.UUID;

/**
 * Server-side forgotten-password utility — for self-hosted setups where the
 * operator owns the machine but has no email provider (and maybe no 2FA):
 *
 *   mvnw spring-boot:run "-Dspring-boot.run.arguments=--spring.main.web-application-type=none --reset.password=user@example.com --reset.new-password=NewPass123"
 *
 * Optional: --reset.disable-2fa  (also wipe the authenticator enrollment)
 *
 * Uses the same BCrypt hashing and token-epoch rotation as the API flows, so
 * every existing session dies and the 30-day device trust is cleared. The
 * trust boundary is machine/DB access — this is never exposed over HTTP.
 */
@Component
public class PasswordResetCli implements CommandLineRunner {

    private final AppUserRepository userRepo;
    private final PasswordEncoder passwordEncoder;

    public PasswordResetCli(AppUserRepository userRepo, PasswordEncoder passwordEncoder) {
        this.userRepo = userRepo;
        this.passwordEncoder = passwordEncoder;
    }

    @Override
    public void run(String... args) {
        String email = extract(args, "--reset.password=");
        if (email == null) return; // normal application start

        String newPassword = extract(args, "--reset.new-password=");
        boolean disable2fa = hasFlag(args, "--reset.disable-2fa");

        if (newPassword == null || newPassword.length() < 8) {
            System.out.println("[reset-password] ERROR: --reset.new-password= is required (min 8 characters)");
            System.exit(1);
        }
        AppUser user = userRepo.findByEmail(email.trim().toLowerCase()).orElse(null);
        if (user == null) {
            System.out.println("[reset-password] ERROR: no user found for " + email);
            System.exit(1);
        }

        user.setPasswordHash(passwordEncoder.encode(newPassword));
        user.setTokenEpoch(UUID.randomUUID().toString());   // kills every existing session
        user.setTwoFactorTrustAfter(null);                  // 30-day trust no longer applies
        if (disable2fa) {
            user.setTwoFactorEnabled(false);
            user.setTwoFactorSecret(null);
        }
        userRepo.save(user);

        System.out.println("[reset-password] Password reset for " + user.getEmail()
                + (disable2fa ? " — 2FA disabled" : "")
                + " — all sessions invalidated. You can start the server normally now.");
        System.exit(0);
    }

    private static String extract(String[] args, String prefix) {
        for (String arg : args) {
            if (arg.startsWith(prefix)) {
                String value = arg.substring(prefix.length()).trim();
                return value.isEmpty() ? null : value;
            }
        }
        return null;
    }

    private static boolean hasFlag(String[] args, String flag) {
        for (String arg : args) {
            if (arg.equals(flag)) return true;
        }
        return false;
    }
}