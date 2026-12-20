package com.networth.backend.web;

import com.networth.backend.domain.SyncPayloadLog;
import com.networth.backend.dto.SyncLogDto.DetailView;
import com.networth.backend.dto.SyncLogDto.SummaryView;
import com.networth.backend.repo.SyncPayloadLogRepository;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;

/** Read-only review of stored Plaid payloads (for debugging parsing issues). */
@RestController
@RequestMapping("/api/sync-logs")
public class SyncLogController {

    private final SyncPayloadLogRepository repo;

    public SyncLogController(SyncPayloadLogRepository repo) {
        this.repo = repo;
    }

    /**
     * Stored payloads, newest first, with optional troubleshooting filters:
     * `from`/`to` inclusive ISO dates (yyyy-MM-dd) and `itemId` (exact).
     */
    @GetMapping
    public List<SummaryView> list(@RequestParam(defaultValue = "100") int limit,
                                  @RequestParam(required = false) String from,
                                  @RequestParam(required = false) String to,
                                  @RequestParam(required = false) String itemId) {
        Instant fromAt;
        Instant toAt;
        try {
            fromAt = from != null && !from.isBlank()
                    ? LocalDate.parse(from.trim()).atStartOfDay(ZoneId.systemDefault()).toInstant()
                    : null;
            // `to` is inclusive through the end of that day
            toAt = to != null && !to.isBlank()
                    ? LocalDate.parse(to.trim()).plusDays(1).atStartOfDay(ZoneId.systemDefault()).toInstant()
                    : null;
        } catch (DateTimeParseException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Dates must be ISO format (yyyy-MM-dd)");
        }
        String item = itemId != null && !itemId.isBlank() ? itemId.trim() : null;
        Specification<SyncPayloadLog> spec = (root, query, cb) -> {
            List<jakarta.persistence.criteria.Predicate> ps = new ArrayList<>();
            if (fromAt != null) ps.add(cb.greaterThanOrEqualTo(root.get("createdAt"), fromAt));
            if (toAt != null) ps.add(cb.lessThan(root.get("createdAt"), toAt));
            if (item != null) ps.add(cb.equal(root.get("itemId"), item));
            return cb.and(ps.toArray(new jakarta.persistence.criteria.Predicate[0]));
        };
        return repo.findAll(spec, PageRequest.of(0, Math.min(limit, 500), Sort.by(Sort.Direction.DESC, "id")))
                .stream()
                .map(this::view)
                .toList();
    }

    private SummaryView view(SyncPayloadLog l) {
        return new SummaryView(
                l.getId(),
                l.getCreatedAt(),
                l.getItemId(),
                l.getEndpoint(),
                l.getHttpStatus(),
                l.getErrorMessage(),
                l.getResponseBody() != null ? l.getResponseBody().length() : 0);
    }

    @GetMapping("/{id}")
    public DetailView detail(@PathVariable Long id) {
        SyncPayloadLog l = repo.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Log entry not found"));
        return new DetailView(
                l.getId(),
                l.getCreatedAt(),
                l.getItemId(),
                l.getEndpoint(),
                l.getHttpStatus(),
                l.getErrorMessage(),
                l.getResponseBody());
    }
}