package com.networth.backend.repo;

import com.networth.backend.domain.SecurityDividend;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

public interface SecurityDividendRepository extends JpaRepository<SecurityDividend, Long> {
    Optional<SecurityDividend> findBySecurityIdAndExDate(Long securityId, LocalDate exDate);
    List<SecurityDividend> findBySecurityIdInAndExDateBetweenOrderByExDateDesc(
            List<Long> securityIds, LocalDate from, LocalDate to);
}