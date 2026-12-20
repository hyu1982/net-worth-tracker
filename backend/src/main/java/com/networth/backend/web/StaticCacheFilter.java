package com.networth.backend.web;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.regex.Pattern;

/**
 * Cache-Control policy for the baked-in SPA (single-jar mode).
 *
 *  - Content-hashed build assets (main-ABCD1234.js, styles-X9y8z7Wq.css …)
 *    are immutable: cache them for a year. Angular never reuses a hashed
 *    filename, so a new deploy simply references new names.
 *  - Everything else static (index.html, logo.svg, favicon.ico, SPA-fallback
 *    responses) must be REVALIDATED every time — index.html is the pointer to
 *    the current build. Without this, phones heuristically cache an old
 *    index.html for days and keep running a stale app after a deploy (the
 *    "demo site didn't get the new features" trap).
 *
 * API responses are untouched (no-store semantics come from elsewhere and
 * must not be confused with static-asset caching).
 */
@Component
public class StaticCacheFilter extends OncePerRequestFilter {

    /** Angular content-hashed bundles: name-<8 chars>.<ext> (e.g. main-RLNVIROE.js). */
    private static final Pattern HASHED_ASSET =
            Pattern.compile(".*-[A-Za-z0-9_-]{8}\\.(js|css|woff2?|ttf|png|jpe?g|gif|webp|svg|ico)$");

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response,
                                    FilterChain filterChain) throws ServletException, IOException {
        String path = request.getRequestURI();
        if (!path.startsWith("/api/") && ("GET".equals(request.getMethod()) || "HEAD".equals(request.getMethod()))) {
            if (HASHED_ASSET.matcher(path).matches()) {
                response.setHeader("Cache-Control", "public, max-age=31536000, immutable");
            } else {
                // index.html, unhashed files, SPA fallback — always revalidate (ETag/304 keeps it cheap)
                response.setHeader("Cache-Control", "no-cache");
            }
        }
        filterChain.doFilter(request, response);
    }
}