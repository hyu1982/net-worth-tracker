package com.networth.backend.repo;

import com.networth.backend.domain.Holding;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface HoldingRepository extends JpaRepository<Holding, Long> {
    List<Holding> findByAccountIdIn(List<Long> accountIds);
    List<Holding> findBySecurityId(Long securityId);
    Optional<Holding> findByAccountIdAndSecurityId(Long accountId, Long securityId);
    void deleteByAccountIdIn(List<Long> accountIds);
}