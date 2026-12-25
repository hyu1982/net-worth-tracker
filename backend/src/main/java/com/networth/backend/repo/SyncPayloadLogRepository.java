package com.networth.backend.repo;

import com.networth.backend.domain.SyncPayloadLog;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;

import java.time.Instant;
import java.util.List;

public interface SyncPayloadLogRepository extends JpaRepository<SyncPayloadLog, Long>,
        JpaSpecificationExecutor<SyncPayloadLog> {
    List<SyncPayloadLog> findAllByOrderByIdDesc(Pageable pageable);
    List<SyncPayloadLog> findAllByOrderByIdAsc();
    long deleteByCreatedAtBefore(Instant cutoff);

    /** Failed entries only (http_status != 'OK'), newest first — powers the Plaid page retry. */
    List<SyncPayloadLog> findByHttpStatusNotAndCreatedAtAfterOrderByIdDesc(String httpStatus, Instant after, Pageable pageable);

    /** Entries newer than the cutoff, newest first — the Plaid page's rolling 72h window. */
    List<SyncPayloadLog> findByCreatedAtAfterOrderByIdDesc(Instant after, Pageable pageable);

    /** Newest entries for one connection — powers the offline consent-expiration backfill. */
    List<SyncPayloadLog> findTop50ByItemIdOrderByIdDesc(String itemId);

    /**
     * Did this connection record a response with the given status ("OK" =
     * success) for the endpoint after the cutoff? Powers the investments
     * retry passes' "did Plaid sync SUCCESSFULLY today?" check — price-based
     * staleness is not a valid signal once the market-data refresh can stamp
     * holdings current on its own, and a FAILED attempt must still retry.
     */
    boolean existsByItemIdAndEndpointAndCreatedAtAfterAndHttpStatus(
            String itemId, String endpoint, Instant after, String httpStatus);
}