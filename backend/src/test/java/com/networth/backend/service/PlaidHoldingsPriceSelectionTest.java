package com.networth.backend.service;

import com.networth.backend.domain.HoldingPriceHistory;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Price/date selection between Plaid's institution_price (+ as_of) and
 * security.close_price (+ as_of) — PlaidHoldingsService.selectsClosePrice.
 * Written 2026-12-24 after the Fidelity feed was observed echoing the prior
 * session's close while stamping it with TODAY's date, which made the
 * investments page show a stale price under a fresh "Sync date".
 */
class PlaidHoldingsPriceSelectionTest {

    private static final LocalDate YESTERDAY = LocalDate.of(2026, 12, 23);
    private static final LocalDate TODAY = LocalDate.of(2026, 12, 24);

    private static BigDecimal px(String v) {
        return v == null ? null : new BigDecimal(v);
    }

    /** Fidelity echo: identical price, feed date mislabeled as today → close wins (its real date). */
    @Test
    void echoingInstitutionPricePrefersCloseDate() {
        assertTrue(PlaidHoldingsService.selectsClosePrice(
                px("342.43"), px("342.43"), TODAY, YESTERDAY));
    }

    /** Echo detection is cent-tight: a $0.01 difference is a genuinely different quote. */
    @Test
    void oneCentDifferenceIsNotAnEcho() {
        assertFalse(PlaidHoldingsService.selectsClosePrice(
                px("342.44"), px("342.43"), TODAY, YESTERDAY));
    }

    /** Robinhood-style live quote (differs from the close, dated newer) keeps the institution price. */
    @Test
    void newerDistinctInstitutionQuoteIsKept() {
        assertFalse(PlaidHoldingsService.selectsClosePrice(
                px("345.05"), px("342.43"), TODAY, YESTERDAY));
    }

    /** Genuinely newer close still wins (pre-existing rule). */
    @Test
    void newerCloseWins() {
        assertTrue(PlaidHoldingsService.selectsClosePrice(
                px("340.00"), px("342.43"), YESTERDAY, TODAY));
    }

    /** Equal dates prefer the close (pre-existing rule). */
    @Test
    void equalDatesPreferClose() {
        assertTrue(PlaidHoldingsService.selectsClosePrice(
                px("345.05"), px("342.43"), TODAY, TODAY));
    }

    /** No close at all → institution price is the only choice. */
    @Test
    void noCloseKeepsInstitution() {
        assertFalse(PlaidHoldingsService.selectsClosePrice(px("345.05"), null, TODAY, null));
    }

    /** No institution price but a close → use the close. */
    @Test
    void closeOnlyIsUsed() {
        assertTrue(PlaidHoldingsService.selectsClosePrice(null, px("342.43"), null, YESTERDAY));
    }

    /** Neither date known but prices echo → close (real date is null anyway; price is equal). */
    @Test
    void echoWithoutDatesPrefersClose() {
        assertTrue(PlaidHoldingsService.selectsClosePrice(px("1.00"), px("1.00"), null, null));
    }

    // --- matchEchoDay: lagging-feed detection (Wells Fargo, 2026-12-24) ---

    private static HoldingPriceHistory point(String date, String price) {
        HoldingPriceHistory h = new HoldingPriceHistory();
        h.setPriceDate(LocalDate.parse(date));
        h.setPrice(price == null ? null : new BigDecimal(price));
        return h;
    }

    /** Wells case: 438.72 stamped 12/24 but it is the 12/22 close → real day 12/22. */
    @Test
    void laggingFeedMatchesOlderClose() {
        List<HoldingPriceHistory> recent = List.of(
                point("2026-12-23", "440.76"),
                point("2026-12-22", "438.72"),
                point("2026-12-21", "432.70"));
        assertEquals(LocalDate.of(2026, 12, 22),
                PlaidHoldingsService.matchEchoDay(recent, px("438.72"), TODAY));
    }

    /** A genuine live quote that matches no recent close keeps its stamp. */
    @Test
    void genuineQuoteKeepsItsStamp() {
        List<HoldingPriceHistory> recent = List.of(
                point("2026-12-23", "440.76"),
                point("2026-12-22", "438.72"));
        assertNull(PlaidHoldingsService.matchEchoDay(recent, px("447.41"), TODAY));
    }

    /** Newest match wins when the same price appears on multiple days. */
    @Test
    void newestMatchingCloseWins() {
        List<HoldingPriceHistory> recent = List.of(
                point("2026-12-23", "10.00"),
                point("2026-12-22", "10.00"),
                point("2026-12-16", "10.00"));
        assertEquals(LocalDate.of(2026, 12, 23),
                PlaidHoldingsService.matchEchoDay(recent, px("10.00"), TODAY));
    }

    /** Matches older than the 7-day lookback are ignored — stamp believed. */
    @Test
    void matchesBeyondLookbackAreIgnored() {
        List<HoldingPriceHistory> recent = List.of(point("2026-12-16", "438.72"));
        assertNull(PlaidHoldingsService.matchEchoDay(recent, px("438.72"), TODAY));
    }

    /** A one-cent difference is not an echo (near-exact matching). */
    @Test
    void oneCentOffIsNotAnEcho() {
        List<HoldingPriceHistory> recent = List.of(point("2026-12-23", "438.73"));
        assertNull(PlaidHoldingsService.matchEchoDay(recent, px("438.72"), TODAY));
    }

    /**
     * The Robinhood NLY trap (verified 2026-12-24): a genuine live quote
     * 18.155 sitting half a cent from the 18.16 close of 12/22 must NOT be
     * re-dated — only near-exact copies count as feed echoes.
     */
    @Test
    void halfCentNearMatchIsNotAnEcho() {
        List<HoldingPriceHistory> recent = List.of(
                point("2026-12-23", "17.99"),
                point("2026-12-22", "18.16"));
        assertNull(PlaidHoldingsService.matchEchoDay(recent, px("18.155"), TODAY));
    }

    /** Null prices in history are skipped safely. */
    @Test
    void nullHistoryPricesSkipped() {
        List<HoldingPriceHistory> recent = List.of(
                point("2026-12-23", null),
                point("2026-12-22", "438.72"));
        assertEquals(LocalDate.of(2026, 12, 22),
                PlaidHoldingsService.matchEchoDay(recent, px("438.72"), TODAY));
    }
}