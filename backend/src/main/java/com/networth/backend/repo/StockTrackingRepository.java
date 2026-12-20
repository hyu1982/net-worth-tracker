package com.networth.backend.repo;

import com.networth.backend.domain.StockTracking;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface StockTrackingRepository extends JpaRepository<StockTracking, Long> {
    List<StockTracking> findByUserIdOrderByIdAsc(Long userId);
    Optional<StockTracking> findByUserIdAndSecurityId(Long userId, Long securityId);
}