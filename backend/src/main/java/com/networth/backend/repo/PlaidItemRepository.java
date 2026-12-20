package com.networth.backend.repo;

import com.networth.backend.domain.PlaidItem;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface PlaidItemRepository extends JpaRepository<PlaidItem, Long> {
    List<PlaidItem> findByUserId(Long userId);
    Optional<PlaidItem> findByItemId(String itemId);
}