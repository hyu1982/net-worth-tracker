package com.networth.backend.repo;

import com.networth.backend.domain.HoldingLot;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface HoldingLotRepository extends JpaRepository<HoldingLot, Long> {

    List<HoldingLot> findByAccountIdInOrderByPurchaseDateAsc(List<Long> accountIds);

    List<HoldingLot> findByAccountIdAndSecurityIdOrderByPurchaseDateAsc(Long accountId, Long securityId);

    long countByAccountIdAndSecurityId(Long accountId, Long securityId);

    void deleteByAccountIdAndSecurityId(Long accountId, Long securityId);
    void deleteByAccountIdIn(List<Long> accountIds);
}