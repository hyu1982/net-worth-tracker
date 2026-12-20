package com.networth.backend.dto;

import java.time.Instant;

public final class SyncLogDto {

    private SyncLogDto() {}

    public record SummaryView(
            Long id,
            Instant createdAt,
            String itemId,
            String endpoint,
            String httpStatus,
            String errorMessage,
            int bodySize) {}

    public record DetailView(
            Long id,
            Instant createdAt,
            String itemId,
            String endpoint,
            String httpStatus,
            String errorMessage,
            String responseBody) {}
}