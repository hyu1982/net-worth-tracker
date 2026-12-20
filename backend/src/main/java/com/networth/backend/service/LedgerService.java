package com.networth.backend.service;

import com.networth.backend.domain.LedgerBook;
import com.networth.backend.domain.LedgerEntry;
import com.networth.backend.dto.LedgerDto.BookView;
import com.networth.backend.dto.LedgerDto.EntryView;
import com.networth.backend.dto.LedgerDto.UpsertBookRequest;
import com.networth.backend.dto.LedgerDto.UpsertEntryRequest;
import com.networth.backend.repo.LedgerBookRepository;
import com.networth.backend.repo.LedgerEntryRepository;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

/**
 * Generic Plaid-free ledger: books with a signed income/expense register and
 * a computed running balance. Included books' balances feed net worth via
 * totalForNetWorth().
 */
@Service
public class LedgerService {

    private final LedgerBookRepository bookRepo;
    private final LedgerEntryRepository entryRepo;

    public LedgerService(LedgerBookRepository bookRepo, LedgerEntryRepository entryRepo) {
        this.bookRepo = bookRepo;
        this.entryRepo = entryRepo;
    }

    // ==================== queries ====================

    public List<BookView> list(Long userId) {
        return bookRepo.findByUserIdOrderByIdAsc(userId).stream()
                .map(this::toView)
                .toList();
    }

    /** Sum of this user's included books' balances — feeds net worth. */
    public BigDecimal totalForNetWorth(Long userId) {
        return bookRepo.findByUserIdOrderByIdAsc(userId).stream()
                .filter(LedgerBook::isIncludeInNetWorth)
                .map(this::balance)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
    }

    // ==================== book mutations ====================

    @Transactional
    public BookView createBook(Long userId, UpsertBookRequest request) {
        LedgerBook book = new LedgerBook();
        book.setUserId(userId);
        applyBook(book, request, true);
        book.setCreatedAt(Instant.now());
        book.setUpdatedAt(Instant.now());
        bookRepo.save(book);
        return toView(book);
    }

    @Transactional
    public BookView updateBook(Long userId, Long id, UpsertBookRequest request) {
        LedgerBook book = requireBook(userId, id);
        applyBook(book, request, false);
        book.setUpdatedAt(Instant.now());
        bookRepo.save(book);
        return toView(book);
    }

    @Transactional
    public void deleteBook(Long userId, Long id) {
        LedgerBook book = requireBook(userId, id);
        entryRepo.deleteByBookId(book.getId());
        bookRepo.delete(book);
    }

    /** Flip the per-book include-in-net-worth flag. */
    @Transactional
    public BookView setIncludeInNetWorth(Long userId, Long id, boolean include) {
        LedgerBook book = requireBook(userId, id);
        book.setIncludeInNetWorth(include);
        book.setUpdatedAt(Instant.now());
        bookRepo.save(book);
        return toView(book);
    }

    // ==================== entry mutations ====================

    @Transactional
    public BookView addEntry(Long userId, Long bookId, UpsertEntryRequest request) {
        LedgerBook book = requireBook(userId, bookId);
        validateAmount(request.amount());
        LedgerEntry entry = new LedgerEntry();
        entry.setBookId(book.getId());
        entry.setEntryDate(request.entryDate() != null ? request.entryDate() : LocalDate.now());
        entry.setDescription(request.description().trim());
        entry.setCategory(trimToNull(request.category()));
        entry.setAmount(request.amount());
        entry.setCreatedAt(Instant.now());
        entryRepo.save(entry);
        book.setUpdatedAt(Instant.now());
        bookRepo.save(book);
        return toView(book);
    }

    @Transactional
    public BookView updateEntry(Long userId, Long entryId, UpsertEntryRequest request) {
        LedgerEntry entry = entryRepo.findById(entryId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Entry not found"));
        requireBook(userId, entry.getBookId());
        validateAmount(request.amount());
        entry.setEntryDate(request.entryDate() != null ? request.entryDate() : entry.getEntryDate());
        entry.setDescription(request.description().trim());
        entry.setCategory(trimToNull(request.category()));
        entry.setAmount(request.amount());
        entryRepo.save(entry);
        return toView(requireBook(userId, entry.getBookId()));
    }

    @Transactional
    public BookView deleteEntry(Long userId, Long entryId) {
        LedgerEntry entry = entryRepo.findById(entryId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Entry not found"));
        requireBook(userId, entry.getBookId());
        entryRepo.delete(entry);
        return toView(requireBook(userId, entry.getBookId()));
    }

    // ==================== helpers ====================

    private LedgerBook requireBook(Long userId, Long id) {
        LedgerBook book = bookRepo.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Ledger book not found"));
        if (book.getUserId() == null || !book.getUserId().equals(userId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Ledger book not found");
        }
        return book;
    }

    private static void validateAmount(BigDecimal amount) {
        if (amount == null || amount.signum() == 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Amount must be a non-zero number (positive = in, negative = out)");
        }
    }

    private void applyBook(LedgerBook book, UpsertBookRequest request, boolean creating) {
        book.setName(request.name().trim());
        String kind = trimToNull(request.kind());
        book.setKind(kind != null ? kind : "Other");
        if (request.openingBalance() != null || creating) {
            book.setOpeningBalance(request.openingBalance() != null
                    ? request.openingBalance() : BigDecimal.ZERO);
        }
        if (request.openingDate() != null || creating) {
            book.setOpeningDate(request.openingDate());
        }
        if (creating) {
            book.setNotes(trimToNull(request.notes()));
        } else if (request.notes() != null) {
            book.setNotes(trimToNull(request.notes()));
        }
        if (request.includeInNetWorth() != null || creating) {
            book.setIncludeInNetWorth(request.includeInNetWorth() != null
                    ? request.includeInNetWorth() : true);
        }
    }

    /** openingBalance + Σ signed entries. */
    private BigDecimal balance(LedgerBook book) {
        BigDecimal sum = entryRepo.findByBookIdOrderByEntryDateDescIdDesc(book.getId()).stream()
                .map(LedgerEntry::getAmount)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        return book.getOpeningBalance().add(sum);
    }

    private BookView toView(LedgerBook book) {
        List<LedgerEntry> entries = entryRepo.findByBookIdOrderByEntryDateDescIdDesc(book.getId());
        BigDecimal sum = entries.stream()
                .map(LedgerEntry::getAmount)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        return new BookView(
                book.getId(),
                book.getName(),
                book.getKind(),
                book.getOpeningBalance(),
                book.getOpeningDate() != null ? book.getOpeningDate().toString() : null,
                book.getNotes(),
                book.isIncludeInNetWorth(),
                book.getOpeningBalance().add(sum).setScale(2, java.math.RoundingMode.HALF_UP),
                entries.stream()
                        .map(e -> new EntryView(e.getId(), e.getEntryDate().toString(),
                                e.getDescription(), e.getCategory(), e.getAmount()))
                        .toList());
    }

    private static String trimToNull(String value) {
        if (value == null) return null;
        String t = value.trim();
        return t.isEmpty() ? null : t;
    }
}