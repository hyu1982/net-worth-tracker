package com.networth.backend.repo;

import com.networth.backend.domain.StockEntry;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface StockEntryRepository extends JpaRepository<StockEntry, Long> {
    List<StockEntry> findByUserIdAndSecurityIdOrderByEntryDateDescIdDesc(Long userId, Long securityId);
    void deleteByUserIdAndSecurityId(Long userId, Long securityId);
}