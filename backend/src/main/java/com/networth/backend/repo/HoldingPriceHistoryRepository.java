package com.networth.backend.repo;

import com.networth.backend.domain.HoldingPriceHistory;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

public interface HoldingPriceHistoryRepository extends JpaRepository<HoldingPriceHistory, Long> {
    Optional<HoldingPriceHistory> findBySecurityIdAndPriceDate(Long securityId, LocalDate priceDate);

    /** Most recent stored close for one security — the Finnhub fallback's sanity anchor. */
    Optional<HoldingPriceHistory> findFirstBySecurityIdOrderByPriceDateDesc(Long securityId);
    List<HoldingPriceHistory> findBySecurityIdInOrderByPriceDateDesc(List<Long> securityIds);
    List<HoldingPriceHistory> findBySecurityIdInAndPriceDateBetweenOrderByPriceDateAsc(
            List<Long> securityIds, LocalDate from, LocalDate to);

    /**
     * Newest stored closes STRICTLY BEFORE a date — feeds the lagging-feed
     * echo detection in PlaidHoldingsService (an institution price that
     * matches one of these to the cent belongs to THAT day, not to the
     * date the feed stamped it with).
     */
    List<HoldingPriceHistory> findTop8BySecurityIdAndPriceDateLessThanOrderByPriceDateDesc(
            Long securityId, LocalDate before);
}