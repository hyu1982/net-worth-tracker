package com.networth.backend.web;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;

/**
 * Canonical-host redirect: the bare apex domain is 301'd to its www twin
 * (e.g. mynetworth360.com -> https://www.mynetworth360.com/...) so the
 * site has exactly one canonical URL.
 *
 * Deliberately NARROW: only the configured apex host is redirected — every
 * other host (localhost dev, 127.0.0.1, other deployment domains such as
 * hyudemo.from-fl.com) passes through untouched. Blank app.apex-domain
 * disables the filter entirely.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class ApexRedirectFilter extends OncePerRequestFilter {

    private final String apexDomain;

    public ApexRedirectFilter(@Value("${app.apex-domain:}") String apexDomain) {
        this.apexDomain = apexDomain == null ? "" : apexDomain.trim().toLowerCase();
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response,
                                    FilterChain filterChain) throws ServletException, IOException {
        if (!apexDomain.isEmpty()
                && apexDomain.equalsIgnoreCase(request.getServerName())) {
            String target = "https://www." + apexDomain + request.getRequestURI();
            if (request.getQueryString() != null) {
                target = target + "?" + request.getQueryString();
            }
            response.setStatus(HttpServletResponse.SC_MOVED_PERMANENTLY);
            response.setHeader("Location", target);
            return;
        }
        filterChain.doFilter(request, response);
    }
}