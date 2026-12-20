package com.networth.backend.repo;

import com.networth.backend.domain.Account;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface AccountRepository extends JpaRepository<Account, Long> {
    List<Account> findByItemIdIn(List<Long> itemIds);
    List<Account> findBySourceOrderById(String source);
    Optional<Account> findByPlaidAccountIdAndUserId(String plaidAccountId, Long userId);

    // ---- multi-tenancy (V33): per-user scoped queries ----
    List<Account> findByUserId(Long userId);
    Optional<Account> findByIdAndUserId(Long id, Long userId);
    List<Account> findByUserIdAndSource(Long userId, String source);
}