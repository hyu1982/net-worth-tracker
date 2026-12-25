package com.networth.backend.service;

import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

/**
 * Guard logic for the Finnhub same-day close fallback in
 * MarketDataService.sameDayCloseGuard — pure decisions, no network.
 * Written 2026-12-22 after the nightly job left the daily check list a day
 * behind and a live probe showed Finnhub returning $20.79 for "BTC".
 */
class MarketDataServiceFallbackTest {

    private static final ZoneId NY = ZoneId.of("America/New_York");
    private static final LocalDate DAY = LocalDate.of(2026, 12, 22);

    /** 2026-12-22 16:00 ET — the official close moment of DAY. */
    private static Instant closeMoment() {
        return DAY.atTime(16, 0).atZone(NY).toInstant();
    }

    private static FinnhubClient.Quote quote(String current, Instant asOf) {
        return new FinnhubClient.Quote(
                current == null ? null : new BigDecimal(current),
                null, null, null, asOf);
    }

    @Test
    void freshQuoteOnTheDayIsAccepted() {
        BigDecimal out = MarketDataService.sameDayCloseGuard(
                quote("341.54", closeMoment()), DAY, new BigDecimal("345.00"), "AAPL");
        assertEquals(new BigDecimal("341.54"), out);
    }

    @Test
    void noLastCloseStillAcceptsFreshQuote() {
        BigDecimal out = MarketDataService.sameDayCloseGuard(
                quote("475.64", closeMoment()), DAY, null, "AMD");
        assertEquals(new BigDecimal("475.64"), out);
    }

    @Test
    void staleQuoteFromAnotherDayIsRejected() {
        // Friday's close offered for Monday's slot — never mislabel it.
        Instant friday = LocalDate.of(2026, 12, 18).atTime(16, 0).atZone(NY).toInstant();
        assertNull(MarketDataService.sameDayCloseGuard(quote("341.54", friday), DAY, null, "AAPL"));
    }

    @Test
    void junkPriceFarFromLastCloseIsRejected() {
        // The real Finnhub "BTC" probe: $20.79 against a ~$45.6K asset.
        assertNull(MarketDataService.sameDayCloseGuard(
                quote("20.79", closeMoment()), DAY, new BigDecimal("45600.00"), "BTC"));
    }

    @Test
    void plausibleMoveWithinBandIsAccepted() {
        BigDecimal out = MarketDataService.sameDayCloseGuard(
                quote("1118.57", closeMoment()), DAY, new BigDecimal("1150.00"), "BLK");
        assertEquals(new BigDecimal("1118.57"), out);
    }

    @Test
    void exactlyFiftyPercentDriftIsAccepted() {
        BigDecimal out = MarketDataService.sameDayCloseGuard(
                quote("50.00", closeMoment()), DAY, new BigDecimal("100.00"), "X");
        assertEquals(new BigDecimal("50.00"), out);
    }

    @Test
    void nullOrNonPositiveQuotesAreRejected() {
        assertNull(MarketDataService.sameDayCloseGuard(null, DAY, null, "X"));
        assertNull(MarketDataService.sameDayCloseGuard(quote(null, closeMoment()), DAY, null, "X"));
        assertNull(MarketDataService.sameDayCloseGuard(quote("0", closeMoment()), DAY, null, "X"));
        assertNull(MarketDataService.sameDayCloseGuard(quote("-5", closeMoment()), DAY, null, "X"));
        assertNull(MarketDataService.sameDayCloseGuard(quote("341.54", null), DAY, null, "X"));
    }
}