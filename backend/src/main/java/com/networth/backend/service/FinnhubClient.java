package com.networth.backend.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.stereotype.Service;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.util.Map;

/**
 * Minimal Finnhub client for LIVE quotes only (GET /quote —
 * https://finnhub.io/docs/api/quote). Display-only source for the live
 * snapshot page; nothing is ever persisted. Every failure mode (bad key,
 * rate limit, unknown symbol, empty payload) yields a null quote so the
 * caller can fall back to Yahoo Finance.
 *
 * The response is decoded into a plain Map — Spring Boot 4 speaks Jackson 3
 * (tools.jackson), so Jackson 2 types like com.fasterxml JsonNode are NOT
 * valid HTTP message-conversion targets here.
 *
 * Response shape: { "c": current, "d": change, "dp": changePercent,
 *                  "h": high, "l": low, "o": open, "pc": previousClose,
 *                  "t": unixTimestamp }
 */
@Service
public class FinnhubClient {

    private static final Logger log = LoggerFactory.getLogger(FinnhubClient.class);
    private static final String BASE_URL = "https://finnhub.io/api/v1";
    private static final ParameterizedTypeReference<Map<String, Object>> MAP_TYPE =
            new ParameterizedTypeReference<>() {};

    private final RestClient http = RestClient.builder().baseUrl(BASE_URL).build();

    /** One parsed Finnhub quote. */
    public record Quote(
            BigDecimal current,
            BigDecimal change,
            BigDecimal changePct,
            BigDecimal previousClose,
            Instant asOf) {}

    /**
     * Outcome of one /quote call. `quote == null` means "no value from
     * Finnhub — fall back"; `rateLimited` tells the caller to stop hitting
     * Finnhub for the rest of the batch (free tier is ~60 calls/min).
     */
    public record Result(Quote quote, boolean rateLimited, String error) {}

    /** One /quote call; never throws — failures come back as Result(null, …). */
    public Result quote(String symbol, String apiKey) {
        if (symbol == null || symbol.isBlank() || apiKey == null || apiKey.isBlank()) {
            return new Result(null, false, "missing symbol or key");
        }
        try {
            Map<String, Object> node = http.get()
                    .uri("/quote?symbol={s}&token={t}", symbol.trim(), apiKey.trim())
                    .retrieve()
                    .body(MAP_TYPE);
            if (node == null || node.isEmpty()) {
                return new Result(null, false, "empty response");
            }
            if (node.get("error") instanceof String err && !err.isBlank()) {
                return new Result(null, false, err);
            }
            Double current = asDouble(node.get("c"));
            // Finnhub returns zeros/nulls for symbols it does not cover
            if (current == null || current <= 0) {
                return new Result(null, false, "no price for " + symbol);
            }
            Double prev = asDouble(node.get("pc"));
            Double dp = asDouble(node.get("dp"));
            Double d = asDouble(node.get("d"));
            Object t = node.get("t");
            return new Result(new Quote(
                    BigDecimal.valueOf(current),
                    d != null ? BigDecimal.valueOf(d) : null,
                    dp != null ? BigDecimal.valueOf(dp).setScale(2, RoundingMode.HALF_UP) : null,
                    prev != null && prev > 0 ? BigDecimal.valueOf(prev) : null,
                    t instanceof Number n && n.longValue() > 0 ? Instant.ofEpochSecond(n.longValue()) : null),
                    false, null);
        } catch (HttpClientErrorException.TooManyRequests e) {
            return new Result(null, true, "rate limited");
        } catch (HttpClientErrorException e) {
            // 401/403 = bad key; 400 = unknown symbol — all "fall back" cases
            return new Result(null, false, "HTTP " + e.getStatusCode().value());
        } catch (Exception e) {
            log.debug("Finnhub quote failed for {}: {}", symbol, e.getMessage());
            return new Result(null, false, e.getClass().getSimpleName());
        }
    }

    private static Double asDouble(Object v) {
        return v instanceof Number n ? n.doubleValue() : null;
    }
}