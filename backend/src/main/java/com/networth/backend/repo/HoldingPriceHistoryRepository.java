package com.networth.backend.repo;

import com.networth.backend.domain.HoldingPriceHistory;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

public interface HoldingPriceHistoryRepository extends JpaRepository<HoldingPriceHistory, Long> {
    Optional<HoldingPriceHistory> findBySecurityIdAndPriceDate(Long securityId, LocalDate priceDate);
    List<HoldingPriceHistory> findBySecurityIdInOrderByPriceDateDesc(List<Long> securityIds);
    List<HoldingPriceHistory> findBySecurityIdInAndPriceDateBetweenOrderByPriceDateAsc(
            List<Long> securityIds, LocalDate from, LocalDate to);
}