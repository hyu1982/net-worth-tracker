package com.networth.backend.security;

import com.networth.backend.domain.AppUser;
import com.networth.backend.repo.AppUserRepository;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.web.authentication.WebAuthenticationDetailsSource;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.List;

@Component
public class JwtAuthFilter extends OncePerRequestFilter {

    private final JwtService jwtService;
    private final AppUserRepository userRepo;

    public JwtAuthFilter(JwtService jwtService, AppUserRepository userRepo) {
        this.jwtService = jwtService;
        this.userRepo = userRepo;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
            throws ServletException, IOException {

        String header = request.getHeader("Authorization");
        if (header != null && header.startsWith("Bearer ")) {
            String token = header.substring(7);
            // Typed tokens (2fa/trust/reset) never grant API access
            JwtService.SessionTokenInfo info = jwtService.extractSessionToken(token);
            if (info != null) {
                // Token epoch: rotated on every password change/reset, so all
                // older sessions die instantly. Null epoch = legacy user
                // (pre-epoch tokens accepted until their first change).
                boolean sessionValid = userRepo.findByEmail(info.email())
                        .map(u -> u.getTokenEpoch() == null
                                || u.getTokenEpoch().equals(info.tokenEpoch()))
                        .orElse(false);
                if (sessionValid) {
                    var authentication = new UsernamePasswordAuthenticationToken(
                            info.email(), null, List.of(new SimpleGrantedAuthority("ROLE_USER")));
                    authentication.setDetails(new WebAuthenticationDetailsSource().buildDetails(request));
                    SecurityContextHolder.getContext().setAuthentication(authentication);
                }
            }
        }
        filterChain.doFilter(request, response);
    }
}