package com.networth.backend.web;

import com.networth.backend.dto.LedgerDto.BookView;
import com.networth.backend.dto.LedgerDto.UpsertBookRequest;
import com.networth.backend.dto.LedgerDto.UpsertEntryRequest;
import com.networth.backend.service.AuthService;
import com.networth.backend.service.LedgerService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * Generic Plaid-free ledger: books with a running-balance register of
 * income/expense entries. Included books' balances count toward net worth.
 */
@RestController
@RequestMapping("/api/ledger")
public class LedgerController {

    private final LedgerService ledgerService;
    private final AuthService authService;

    public LedgerController(LedgerService ledgerService, AuthService authService) {
        this.ledgerService = ledgerService;
        this.authService = authService;
    }

    private Long userId(String email) {
        return authService.requireUser(email).getId();
    }

    @GetMapping("/books")
    public List<BookView> list(@AuthenticationPrincipal String email) {
        return ledgerService.list(userId(email));
    }

    @PostMapping("/books")
    @ResponseStatus(HttpStatus.CREATED)
    public BookView createBook(@AuthenticationPrincipal String email,
                               @Valid @RequestBody UpsertBookRequest request) {
        return ledgerService.createBook(userId(email), request);
    }

    @PutMapping("/books/{id}")
    public BookView updateBook(@AuthenticationPrincipal String email,
                               @PathVariable Long id, @Valid @RequestBody UpsertBookRequest request) {
        return ledgerService.updateBook(userId(email), id, request);
    }

    @DeleteMapping("/books/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteBook(@AuthenticationPrincipal String email, @PathVariable Long id) {
        ledgerService.deleteBook(userId(email), id);
    }

    /** Flip the per-book include-in-net-worth flag. */
    @PutMapping("/books/{id}/net-worth")
    public BookView setIncludeInNetWorth(@AuthenticationPrincipal String email,
                                         @PathVariable Long id,
                                         @RequestBody IncludeRequest request) {
        return ledgerService.setIncludeInNetWorth(userId(email), id, request.include());
    }

    // ---- register entries ----

    @PostMapping("/books/{id}/entries")
    public BookView addEntry(@AuthenticationPrincipal String email,
                             @PathVariable Long id, @Valid @RequestBody UpsertEntryRequest request) {
        return ledgerService.addEntry(userId(email), id, request);
    }

    @PutMapping("/entries/{entryId}")
    public BookView updateEntry(@AuthenticationPrincipal String email,
                                @PathVariable Long entryId, @Valid @RequestBody UpsertEntryRequest request) {
        return ledgerService.updateEntry(userId(email), entryId, request);
    }

    @DeleteMapping("/entries/{entryId}")
    public BookView deleteEntry(@AuthenticationPrincipal String email, @PathVariable Long entryId) {
        return ledgerService.deleteEntry(userId(email), entryId);
    }

    /** Body of PUT /api/ledger/books/{id}/net-worth. */
    public record IncludeRequest(boolean include) {}
}