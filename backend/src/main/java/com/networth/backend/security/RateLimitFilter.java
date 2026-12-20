package com.networth.backend.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.time.Duration;
import java.util.Iterator;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentLinkedDeque;

/**
 * In-memory sliding-window rate limiter for auth endpoints — brute-force and
 * spam protection with no external dependencies.
 *
 * Buckets (per client IP):
 *   /api/auth/register                 5 per hour
 *   login / 2FA / password-reset       10 per 15 minutes
 *   /api/market-data/backfill          5 per hour (heavy: one Yahoo
 *                                       call per tracked symbol per run)
 *
 * IP detection trusts X-Forwarded-For (first entry) when present — correct
 * behind your own reverse proxy (Caddy/nginx). A deployment exposed directly
 * to the internet should note XFF is client-spoofable without such a proxy.
 */
@Component
public class RateLimitFilter extends OncePerRequestFilter {

    private static final int REGISTER_MAX = 5;
    private static final Duration REGISTER_WINDOW = Duration.ofHours(1);
    private static final int AUTH_MAX = 10;
    private static final Duration AUTH_WINDOW = Duration.ofMinutes(15);
    private static final int BACKFILL_MAX = 5;
    private static final Duration BACKFILL_WINDOW = Duration.ofHours(1);

    private final Map<String, ConcurrentLinkedDeque<Long>> hits = new ConcurrentHashMap<>();

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response,
                                    FilterChain chain) throws ServletException, IOException {
        String bucket = bucketFor(request.getRequestURI());
        if (bucket == null) {
            chain.doFilter(request, response);
            return;
        }
        int max;
        Duration window;
        switch (bucket) {
            case "register" -> { max = REGISTER_MAX; window = REGISTER_WINDOW; }
            case "backfill" -> { max = BACKFILL_MAX; window = BACKFILL_WINDOW; }
            default         -> { max = AUTH_MAX;     window = AUTH_WINDOW; }
        }

        if (!allow(clientIp(request) + ":" + bucket, max, window)) {
            response.setStatus(429);
            response.setContentType("application/json");
            response.getWriter().write(
                    "{\"message\":\"Too many attempts — please wait a few minutes and try again.\",\"status\":429}");
            return;
        }
        chain.doFilter(request, response);
    }

    private static String bucketFor(String uri) {
        if (uri.startsWith("/api/auth/register")) return "register";
        if (uri.startsWith("/api/auth/login") || uri.startsWith("/api/auth/2fa")
                || uri.startsWith("/api/auth/reset-password")) return "auth";
        if (uri.startsWith("/api/market-data/backfill")) return "backfill";
        return null;
    }

    private static String clientIp(HttpServletRequest request) {
        String xff = request.getHeader("X-Forwarded-For");
        if (xff != null && !xff.isBlank()) {
            return xff.split(",")[0].trim();
        }
        return request.getRemoteAddr();
    }

    private boolean allow(String key, int max, Duration window) {
        pruneIfNeeded();
        long now = System.currentTimeMillis();
        long cutoff = now - window.toMillis();
        ConcurrentLinkedDeque<Long> q = hits.computeIfAbsent(key, k -> new ConcurrentLinkedDeque<>());
        while (!q.isEmpty() && q.peekFirst() < cutoff) {
            q.pollFirst();
        }
        if (q.size() >= max) {
            return false;
        }
        q.addLast(now);
        return true;
    }

    /** Keeps the map from growing without bound on a long-running instance. */
    private void pruneIfNeeded() {
        if (hits.size() < 10_000) return;
        Iterator<Map.Entry<String, ConcurrentLinkedDeque<Long>>> it = hits.entrySet().iterator();
        while (it.hasNext()) {
            ConcurrentLinkedDeque<Long> q = it.next().getValue();
            if (q.isEmpty() || System.currentTimeMillis() - q.peekLast() > Duration.ofHours(2).toMillis()) {
                it.remove();
            }
        }
    }
}