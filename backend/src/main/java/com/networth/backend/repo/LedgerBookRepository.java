package com.networth.backend.repo;

import com.networth.backend.domain.LedgerBook;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface LedgerBookRepository extends JpaRepository<LedgerBook, Long> {
    List<LedgerBook> findAllByOrderByIdAsc();

    // ---- multi-tenancy (V33) ----
    List<LedgerBook> findByUserIdOrderByIdAsc(Long userId);
}