package com.networth.backend.repo;

import com.networth.backend.domain.CryptoWatch;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface CryptoWatchRepository extends JpaRepository<CryptoWatch, Long> {
    List<CryptoWatch> findAllByOrderByIdAsc();
    Optional<CryptoWatch> findBySymbolIgnoreCase(String symbol);

    // ---- multi-tenancy (V33) ----
    List<CryptoWatch> findByUserIdOrderByIdAsc(Long userId);
    Optional<CryptoWatch> findByUserIdAndSymbolIgnoreCase(Long userId, String symbol);
    Optional<CryptoWatch> findByIdAndUserId(Long id, Long userId);
}