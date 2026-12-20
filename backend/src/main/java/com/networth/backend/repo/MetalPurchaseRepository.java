package com.networth.backend.repo;

import com.networth.backend.domain.MetalPurchase;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface MetalPurchaseRepository extends JpaRepository<MetalPurchase, Long> {
    List<MetalPurchase> findByMetalIdOrderByPurchaseDateDesc(Long metalId);
    void deleteByMetalId(Long metalId);

    // ---- multi-tenancy (V33) ----
    List<MetalPurchase> findByUserId(Long userId);
}