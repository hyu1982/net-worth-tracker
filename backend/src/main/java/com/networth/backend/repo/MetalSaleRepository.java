package com.networth.backend.repo;

import com.networth.backend.domain.MetalSale;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface MetalSaleRepository extends JpaRepository<MetalSale, Long> {
    List<MetalSale> findByMetalIdOrderBySaleDateDesc(Long metalId);
    void deleteByMetalId(Long metalId);

    // ---- multi-tenancy (V33) ----
    List<MetalSale> findByUserId(Long userId);
}