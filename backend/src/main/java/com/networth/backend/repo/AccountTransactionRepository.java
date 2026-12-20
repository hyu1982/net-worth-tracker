package com.networth.backend.repo;

import com.networth.backend.domain.AccountTransaction;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

public interface AccountTransactionRepository extends JpaRepository<AccountTransaction, Long> {
    Optional<AccountTransaction> findByUserIdAndPlaidTransactionId(Long userId, String plaidTransactionId);
    long countByAccountId(Long accountId);
    List<AccountTransaction> findByAccountIdOrderByTxnDateDesc(Long accountId, Pageable pageable);
    List<AccountTransaction> findByAccountIdInOrderByTxnDateDesc(List<Long> accountIds, Pageable pageable);
    List<AccountTransaction> findByAccountIdInOrderByTxnDateDescIdDesc(List<Long> accountIds);
    Optional<AccountTransaction> findByIdAndManualTrue(Long id);
    List<AccountTransaction> findByAccountIdInAndPendingTrueOrderByTxnDateDesc(List<Long> accountIds, Pageable pageable);
    void deleteByUserIdAndPlaidTransactionId(Long userId, String plaidTransactionId);
    void deleteByAccountIdIn(List<Long> accountIds);

    /** Retention prune — manual rows are never deleted. */
    long deleteByManualFalseAndTxnDateBefore(LocalDate cutoff);

    // ---- multi-tenancy (V33) ----
    /** Per-user retention prune — manual rows are never deleted. */
    long deleteByUserIdAndManualFalseAndTxnDateBefore(Long userId, LocalDate cutoff);
}