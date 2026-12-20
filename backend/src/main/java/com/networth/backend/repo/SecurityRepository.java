package com.networth.backend.repo;

import com.networth.backend.domain.Security;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface SecurityRepository extends JpaRepository<Security, Long> {
    Optional<Security> findBySecurityId(String securityId);
    Optional<Security> findBySymbolIgnoreCase(String symbol);
    /**
     * Symbol is NOT globally unique in the registry (Plaid securities and
     * manual/import rows can share a symbol) — use this and pick deliberately
     * instead of findBySymbolIgnoreCase, which throws on duplicates.
     */
    List<Security> findAllBySymbolIgnoreCaseOrderByIdAsc(String symbol);
    List<Security> findBySymbolIgnoreCaseIn(java.util.Collection<String> symbols);
    List<Security> findByIndexTrue();
}