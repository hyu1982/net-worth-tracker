package com.networth.backend.dto;

/** Tracking preferences: which symbols take part in the daily refresh + snapshots. */
public final class TrackingDto {

    private TrackingDto() {}

    /** One row on the Tracking settings page. */
    public record TrackingItemView(
            Long id,
            String symbol,
            String name,
            String securityType,
            boolean index,
            boolean tracked,
            int positions) {}

    /** Body of PUT /api/tracking/{id}. */
    public record UpdateTrackingRequest(boolean tracked) {}
}