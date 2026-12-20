package com.networth.backend.repo;

import com.networth.backend.domain.HoldingSale;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface HoldingSaleRepository extends JpaRepository<HoldingSale, Long> {
    List<HoldingSale> findByAccountIdIn(List<Long> accountIds);
}