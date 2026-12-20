package com.networth.backend.repo;

import com.networth.backend.domain.HoldingSaleLot;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface HoldingSaleLotRepository extends JpaRepository<HoldingSaleLot, Long> {
    List<HoldingSaleLot> findBySaleIdIn(List<Long> saleIds);
    List<HoldingSaleLot> findByLotIdIn(List<Long> lotIds);
    List<HoldingSaleLot> findByLotIdInAndSaleIdIn(List<Long> lotIds, List<Long> saleIds);
}