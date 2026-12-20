package com.networth.backend.repo;

import com.networth.backend.domain.OptionTransaction;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface OptionTransactionRepository extends JpaRepository<OptionTransaction, Long> {
    List<OptionTransaction> findAllByOrderByTradeDateDescIdDesc();

    // ---- multi-tenancy (V33) ----
    List<OptionTransaction> findByUserIdOrderByTradeDateDescIdDesc(Long userId);
}