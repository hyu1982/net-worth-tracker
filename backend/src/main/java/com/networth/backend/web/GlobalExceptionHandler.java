package com.networth.backend.web;

import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.ErrorResponse;
import org.springframework.web.ErrorResponseException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.server.ResponseStatusException;

import java.util.Map;

/**
 * Catches everything that escapes the controllers.
 *
 *  - ResponseStatusException (deliberate 400/401/404/409 …) keeps its status
 *    and JSON body shape ({@code {message, status}} — the frontend reads
 *    err.error.message), logged at debug.
 *  - Other Spring web exceptions (405, unreadable body, validation, …) keep
 *    their own status via ErrorResponseException, logged at warn.
 *  - Anything UNEXPECTED is logged at ERROR with full request context and the
 *    authenticated user, then answered with a generic 500 that leaks no
 *    internals.
 *
 * Everything lands in the console AND logs/networth-backend.log (see
 * logging.file.name in application.properties) for later review.
 */
@RestControllerAdvice
public class GlobalExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    /** Expected, deliberate outcomes from controllers/services. */
    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<Map<String, Object>> handleStatus(ResponseStatusException e,
                                                            HttpServletRequest request) {
        String reason = e.getReason() == null ? e.getStatusCode().toString() : e.getReason();
        log.debug("{} {} -> {}: {}", request.getMethod(), request.getRequestURI(),
                e.getStatusCode().value(), reason);
        return ResponseEntity.status(e.getStatusCode())
                .body(Map.of("message", reason, "status", e.getStatusCode().value()));
    }

    /** Other Spring web exceptions that carry their own status (405, 400 parse, …). */
    @ExceptionHandler(ErrorResponseException.class)
    public ResponseEntity<Map<String, Object>> handleWebError(ErrorResponseException e,
                                                              HttpServletRequest request) {
        String reason = e.getBody().getDetail() == null ? e.getStatusCode().toString() : e.getBody().getDetail();
        log.warn("{} {} -> {}: {}", request.getMethod(), request.getRequestURI(),
                e.getStatusCode().value(), reason);
        return ResponseEntity.status(e.getStatusCode())
                .body(Map.of("message", reason, "status", e.getStatusCode().value()));
    }

    /**
     * Unexpected failures. Exceptions Spring already tagged with a status via
     * the ErrorResponse interface (e.g. NoResourceFoundException for an
     * unknown /api path -> 404) keep their status instead of being masked as
     * 500; anything genuinely unexpected is logged with full context.
     */
    @ExceptionHandler(Exception.class)
    public ResponseEntity<Map<String, Object>> handleUnexpected(Exception e,
                                                                HttpServletRequest request) {
        if (e instanceof ErrorResponse er) {
            String reason = er.getBody().getDetail() != null ? er.getBody().getDetail()
                    : er.getStatusCode().toString();
            log.debug("{} {} -> {}: {}", request.getMethod(), request.getRequestURI(),
                    er.getStatusCode().value(), reason);
            return ResponseEntity.status(er.getStatusCode())
                    .body(Map.of("message", reason, "status", er.getStatusCode().value()));
        }
        log.error("Unhandled {} {} by user '{}': {}",
                request.getMethod(), request.getRequestURI(), currentUser(), e.getMessage(), e);
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                .body(Map.of("message", "Something went wrong — the error has been logged.",
                        "status", 500));
    }

    private static String currentUser() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        return auth != null && auth.isAuthenticated() ? auth.getName() : "anonymous";
    }
}