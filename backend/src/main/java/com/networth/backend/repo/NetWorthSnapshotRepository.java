package com.networth.backend.repo;

import com.networth.backend.domain.NetWorthSnapshot;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

public interface NetWorthSnapshotRepository extends JpaRepository<NetWorthSnapshot, Long> {
    Optional<NetWorthSnapshot> findByUserIdAndSnapshotDate(Long userId, LocalDate snapshotDate);
    List<NetWorthSnapshot> findByUserIdOrderBySnapshotDate(Long userId);
}