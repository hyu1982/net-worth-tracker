package com.networth.backend.repo;

import com.networth.backend.domain.MetalHolding;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface MetalHoldingRepository extends JpaRepository<MetalHolding, Long> {
    List<MetalHolding> findAllByOrderByIdAsc();
    Optional<MetalHolding> findBySecurityId(Long securityId);

    // ---- multi-tenancy (V33) ----
    List<MetalHolding> findByUserIdOrderByIdAsc(Long userId);
    Optional<MetalHolding> findByUserIdAndSecurityId(Long userId, Long securityId);
}