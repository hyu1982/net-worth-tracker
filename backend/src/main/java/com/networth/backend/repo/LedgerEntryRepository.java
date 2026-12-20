package com.networth.backend.repo;

import com.networth.backend.domain.LedgerEntry;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface LedgerEntryRepository extends JpaRepository<LedgerEntry, Long> {
    List<LedgerEntry> findByBookIdOrderByEntryDateDescIdDesc(Long bookId);
    void deleteByBookId(Long bookId);
}