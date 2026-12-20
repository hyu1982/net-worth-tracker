package com.networth.backend.repo;

import com.networth.backend.domain.SecuritySplit;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

public interface SecuritySplitRepository extends JpaRepository<SecuritySplit, Long> {
    Optional<SecuritySplit> findBySecurityIdAndExDate(Long securityId, LocalDate exDate);
    List<SecuritySplit> findByExDateAfterOrderByExDateDesc(LocalDate after);
}