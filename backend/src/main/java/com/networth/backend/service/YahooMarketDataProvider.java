package com.networth.backend.service;

import com.fasterxml.jackson.annotation.JsonProperty;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.util.UriComponentsBuilder;
import tools.jackson.databind.ObjectMapper;

import java.math.BigDecimal;
import java.net.URI;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Yahoo Finance chart API (unofficial, no key required).
 * One request per symbol returns daily bars plus dividend events:
 *   /v8/finance/chart/{symbol}?period1=..&period2=..&interval=1d&events=dividends
 * Index symbols work too (^GSPC, ^IXIC, ^DJI).
 */
@Component
public class YahooMarketDataProvider implements MarketDataProvider {

    private static final Logger log = LoggerFactory.getLogger(YahooMarketDataProvider.class);

    /**
     * Bar timestamps MUST be converted to dates in the market's zone, not UTC.
     * The nightly job runs in the evening ET passes — by then UTC has already rolled over
     * to the NEXT day, and Yahoo's still-forming bars for 24h/late-settling
     * symbols (futures GC=F/SI=F, crypto, money-market funds) carry timestamps
     * inside that new UTC day. Labeling those bars with their UTC date stored
     * them as phantom FUTURE-dated price points at live intraday values,
     * corrupting day-change and charts. In ET they land on the correct day.
     */
    private static final ZoneId MARKET_ZONE = ZoneId.of("America/New_York");

    private final RestClient http;
    private final ObjectMapper mapper;

    public YahooMarketDataProvider(ObjectMapper mapper) {
        this.mapper = mapper;
        this.http = RestClient.builder()
                .baseUrl("https://query1.finance.yahoo.com")
                .defaultHeader("User-Agent",
                        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36")
                .build();
    }

    @Override
    public String name() {
        return "yahoo";
    }

    @Override
    public MarketData fetch(String symbol, LocalDate from, LocalDate to) {
        long period1 = from.atStartOfDay(ZoneOffset.UTC).toEpochSecond();
        long period2 = to.plusDays(1).atStartOfDay(ZoneOffset.UTC).toEpochSecond();

        // Pass a java.net.URI so RestClient sends the URL as-is — passing the
        // encoded String would re-encode %5E (index carets) and Yahoo 404s.
        // includePrePost=false is Yahoo's default, but we state it explicitly:
        // daily bars must be the official 4:00 PM ET regular-session closes,
        // never extended-hours prices.
        URI uri = UriComponentsBuilder.fromPath("/v8/finance/chart/{symbol}")
                .queryParam("period1", period1)
                .queryParam("period2", period2)
                .queryParam("interval", "1d")
                .queryParam("includePrePost", "false")
                .queryParam("events", "dividends|split")
                .buildAndExpand(symbol)
                .encode()
                .toUri();

        String raw = http.get().uri(uri).retrieve().body(String.class);
        ChartResponse resp;
        try {
            resp = mapper.readValue(raw, ChartResponse.class);
        } catch (RuntimeException e) {
            throw new IllegalStateException("Yahoo returned unparseable data for " + symbol, e);
        }
        if (resp == null || resp.chart() == null || resp.chart().result() == null
                || resp.chart().result().isEmpty()) {
            throw new IllegalStateException("Yahoo has no data for symbol: " + symbol);
        }

        ChartResult result = resp.chart().result().get(0);
        List<PricePoint> prices = new ArrayList<>();
        List<Long> timestamps = result.timestamp();
        List<BigDecimal> closes = result.indicators() != null && result.indicators().quote() != null
                && !result.indicators().quote().isEmpty()
                ? result.indicators().quote().get(0).close()
                : List.of();

        if (timestamps != null && closes != null) {
            int n = Math.min(timestamps.size(), closes.size());
            for (int i = 0; i < n; i++) {
                Long ts = timestamps.get(i);
                BigDecimal close = closes.get(i);
                if (ts == null || close == null) continue;
                LocalDate date = Instant.ofEpochSecond(ts).atZone(MARKET_ZONE).toLocalDate();
                if (date.isAfter(to)) continue; // never store a bar dated past the requested window
                prices.add(new PricePoint(date, close));
            }
        }

        // Same-day close fallback: Yahoo's chart leaves the CURRENT day's bar
        // close=null until the next morning (verified 2026-12-22 — the 8:30 PM
        // nightly run got nothing for stocks/ETFs that night). The same
        // response's meta carries the official 4:00 PM close (regularMarketPrice
        // at regularMarketTime). Use it when no bar for `to` made it in and the
        // meta timestamp is at/after the close on that exact day — weekends and
        // holidays (meta from an earlier day) are naturally skipped.
        boolean hasToBar = !prices.isEmpty() && prices.get(prices.size() - 1).date().equals(to);
        Meta meta = result.meta();
        if (!hasToBar && meta != null && meta.regularMarketPrice() != null && meta.regularMarketTime() != null) {
            java.time.ZonedDateTime mkt = Instant.ofEpochSecond(meta.regularMarketTime()).atZone(MARKET_ZONE);
            if (mkt.toLocalDate().equals(to)
                    && !mkt.toLocalTime().isBefore(java.time.LocalTime.of(16, 0))) {
                prices.add(new PricePoint(to, BigDecimal.valueOf(meta.regularMarketPrice())));
            }
        }

        List<DividendPoint> dividends = new ArrayList<>();
        if (result.events() != null && result.events().dividends() != null) {
            for (Map.Entry<String, DividendEvent> entry : result.events().dividends().entrySet()) {
                DividendEvent ev = entry.getValue();
                if (ev == null || ev.amount() == null || ev.date() == null) continue;
                dividends.add(new DividendPoint(
                        Instant.ofEpochSecond(ev.date()).atZone(MARKET_ZONE).toLocalDate(),
                        BigDecimal.valueOf(ev.amount())));
            }
        }

        List<SplitPoint> splits = new ArrayList<>();
        if (result.events() != null && result.events().splits() != null) {
            for (Map.Entry<String, SplitEvent> entry : result.events().splits().entrySet()) {
                SplitEvent ev = entry.getValue();
                if (ev == null || ev.date() == null
                        || ev.numerator() == null || ev.denominator() == null) continue;
                splits.add(new SplitPoint(
                        Instant.ofEpochSecond(ev.date()).atZone(MARKET_ZONE).toLocalDate(),
                        BigDecimal.valueOf(ev.numerator()),
                        BigDecimal.valueOf(ev.denominator()),
                        ev.splitRatio()));
            }
        }

        return new MarketData(symbol, prices, dividends, splits);
    }

    @Override
    public SymbolInfo lookup(String symbol) {
        try {
            long period1 = LocalDate.now().minusDays(10).atStartOfDay(ZoneOffset.UTC).toEpochSecond();
            long period2 = LocalDate.now().plusDays(1).atStartOfDay(ZoneOffset.UTC).toEpochSecond();
            URI uri = UriComponentsBuilder.fromPath("/v8/finance/chart/{symbol}")
                    .queryParam("period1", period1)
                    .queryParam("period2", period2)
                    .queryParam("interval", "1d")
                    .buildAndExpand(symbol)
                    .encode()
                    .toUri();

            String raw = http.get().uri(uri).retrieve().body(String.class);
            ChartResponse resp = mapper.readValue(raw, ChartResponse.class);
            if (resp == null || resp.chart() == null || resp.chart().result() == null
                    || resp.chart().result().isEmpty()) {
                return new SymbolInfo(false, null, null, null);
            }
            Meta meta = resp.chart().result().get(0).meta();
            if (meta == null) {
                return new SymbolInfo(true, null, null, null);
            }
            String name = meta.longName() != null ? meta.longName() : meta.shortName();
            BigDecimal price = meta.regularMarketPrice() != null
                    ? BigDecimal.valueOf(meta.regularMarketPrice()) : null;
            return new SymbolInfo(true, name, price, meta.fullExchangeName());
        } catch (RuntimeException e) {
            log.warn("Yahoo lookup failed for {}: {}", symbol, e.toString());
            return new SymbolInfo(false, null, null, null);
        }
    }

    @Override
    public Quote quote(String symbol) {
        try {
            long period1 = LocalDate.now().minusDays(7).atStartOfDay(ZoneOffset.UTC).toEpochSecond();
            long period2 = LocalDate.now().plusDays(1).atStartOfDay(ZoneOffset.UTC).toEpochSecond();
            URI uri = UriComponentsBuilder.fromPath("/v8/finance/chart/{symbol}")
                    .queryParam("period1", period1)
                    .queryParam("period2", period2)
                    .queryParam("interval", "1d")
                    .queryParam("includePrePost", "false")
                    .buildAndExpand(symbol)
                    .encode()
                    .toUri();
            String raw = http.get().uri(uri).retrieve().body(String.class);
            ChartResponse resp = mapper.readValue(raw, ChartResponse.class);
            if (resp == null || resp.chart() == null || resp.chart().result() == null
                    || resp.chart().result().isEmpty()) {
                return null;
            }
            Meta meta = resp.chart().result().get(0).meta();
            if (meta == null || meta.regularMarketPrice() == null) return null;
            BigDecimal prev = meta.previousClose() != null
                    ? BigDecimal.valueOf(meta.previousClose())
                    : meta.chartPreviousClose() != null
                            ? BigDecimal.valueOf(meta.chartPreviousClose())
                            : null;
            return new Quote(BigDecimal.valueOf(meta.regularMarketPrice()), meta.regularMarketTime(), prev);
        } catch (RuntimeException e) {
            log.warn("Yahoo quote failed for {}: {}", symbol, e.toString());
            return null;
        }
    }

    // ---- option chains (require cookie+crumb handshake) ----

    private volatile String crumbCookie;
    private volatile String crumbToken;
    private volatile Instant crumbFetchedAt = Instant.EPOCH;

    @Override
    public Map<String, Double> optionQuotes(String underlying, Long expirationEpoch) {
        try {
            String[] cc = ensureCrumb();
            String body = fetchOptionChain(underlying, expirationEpoch, cc[0], cc[1]);
            return parseOptionChain(body);
        } catch (RuntimeException e) {
            // Crumb may have expired — refresh once and retry
            invalidateCrumb();
            try {
                String[] cc = ensureCrumb();
                String body = fetchOptionChain(underlying, expirationEpoch, cc[0], cc[1]);
                return parseOptionChain(body);
            } catch (RuntimeException e2) {
                log.warn("Option chain fetch failed for {}: {}", underlying, e2.toString());
                return Map.of();
            }
        }
    }

    private String fetchOptionChain(String underlying, Long expirationEpoch, String cookie, String crumb) {
        UriComponentsBuilder builder = UriComponentsBuilder
                .fromUriString("https://query2.finance.yahoo.com/v7/finance/options/{symbol}")
                .queryParam("crumb", crumb);
        if (expirationEpoch != null) {
            builder.queryParam("date", expirationEpoch);
        }
        URI uri = builder.buildAndExpand(underlying).encode().toUri();
        String body = http.get().uri(uri)
                .header("Cookie", cookie)
                .retrieve()
                .body(String.class);
        if (body != null && body.contains("Invalid Crumb")) {
            throw new IllegalStateException("crumb expired");
        }
        return body;
    }

    private Map<String, Double> parseOptionChain(String body) {
        OptionChainResponse resp;
        try {
            resp = mapper.readValue(body, OptionChainResponse.class);
        } catch (RuntimeException e) {
            throw new IllegalStateException("unparseable option chain", e);
        }
        Map<String, Double> out = new HashMap<>();
        if (resp == null || resp.optionChain() == null || resp.optionChain().result() == null) return out;
        for (OptionChainResult result : resp.optionChain().result()) {
            if (result == null || result.options() == null) continue;
            for (OptionChainOptions options : result.options()) {
                if (options == null) continue;
                collectContractPrices(options.calls(), out);
                collectContractPrices(options.puts(), out);
            }
        }
        return out;
    }

    private static void collectContractPrices(List<OptionContract> contracts, Map<String, Double> out) {
        if (contracts == null) return;
        for (OptionContract c : contracts) {
            if (c == null || c.contractSymbol() == null) continue;
            Double price = c.lastPrice() != null ? c.lastPrice() : c.bid();
            if (price != null) out.put(c.contractSymbol(), price);
        }
    }

    /** Cookie+crumb pair for Yahoo's authenticated endpoints, cached ~1h. */
    private synchronized String[] ensureCrumb() {
        if (crumbToken != null
                && Duration.between(crumbFetchedAt, Instant.now()).toMinutes() < 60) {
            return new String[] { crumbCookie, crumbToken };
        }
        // 1) Grab the session cookie (fc.yahoo.com 404s but sets it)
        String setCookie = http.get().uri("https://fc.yahoo.com")
                .exchange((req, res) -> res.getHeaders().getFirst("Set-Cookie"));
        if (setCookie == null || setCookie.isBlank()) {
            throw new IllegalStateException("no cookie from Yahoo");
        }
        String cookie = setCookie.split(";")[0];
        // 2) Exchange it for a crumb
        String crumb = http.get()
                .uri("https://query2.finance.yahoo.com/v1/test/getcrumb")
                .header("Cookie", cookie)
                .retrieve()
                .body(String.class);
        if (crumb == null || crumb.isBlank() || crumb.contains("<")) {
            throw new IllegalStateException("no crumb from Yahoo");
        }
        crumbCookie = cookie;
        crumbToken = crumb;
        crumbFetchedAt = Instant.now();
        return new String[] { cookie, crumb };
    }

    private synchronized void invalidateCrumb() {
        crumbToken = null;
        crumbFetchedAt = Instant.EPOCH;
    }

    /** The v7 options endpoint wraps everything under "optionChain". */
    record OptionChainResponse(OptionChainNode optionChain) {}

    record OptionChainNode(List<OptionChainResult> result) {}

    record OptionChainResult(List<OptionChainOptions> options) {}

    /** Calls/puts live one level down: result[].options[].calls|puts. */
    record OptionChainOptions(List<OptionContract> calls, List<OptionContract> puts) {}

    record OptionContract(String contractSymbol, Double lastPrice, Double bid) {}

    @Override
    public List<SearchHit> search(String query) {
        try {
            // Absolute URL on query2 — RestClient ignores the baseUrl for absolute URIs.
            URI uri = UriComponentsBuilder.fromUriString("https://query2.finance.yahoo.com/v1/finance/search")
                    .queryParam("q", query)
                    .queryParam("quotesCount", 8)
                    .queryParam("newsCount", 0)
                    .build()
                    .encode()
                    .toUri();
            String raw = http.get().uri(uri).retrieve().body(String.class);
            SearchResponse resp = mapper.readValue(raw, SearchResponse.class);
            if (resp == null || resp.quotes() == null) return List.of();
            return resp.quotes().stream()
                    .filter(q -> q.symbol() != null && !q.symbol().isBlank())
                    .map(q -> new SearchHit(q.symbol(),
                            q.longname() != null && !q.longname().isBlank() ? q.longname() : q.shortname(),
                            q.exchDisp(), q.typeDisp()))
                    .toList();
        } catch (RuntimeException e) {
            log.warn("Yahoo search failed for '{}': {}", query, e.toString());
            return List.of();
        }
    }

    // ---- Yahoo chart API payload ----

    record SearchResponse(List<SearchQuote> quotes) {}

    record SearchQuote(String symbol, String shortname, String longname,
                       String exchDisp, String typeDisp) {}

    record ChartResponse(ChartNode chart) {}

    record ChartNode(List<ChartResult> result) {}

    record ChartResult(List<Long> timestamp, Indicators indicators, Events events, Meta meta) {}

    record Meta(@JsonProperty("longName") String longName,
                @JsonProperty("shortName") String shortName,
                @JsonProperty("regularMarketPrice") Double regularMarketPrice,
                @JsonProperty("fullExchangeName") String fullExchangeName,
                @JsonProperty("previousClose") Double previousClose,
                @JsonProperty("chartPreviousClose") Double chartPreviousClose,
                @JsonProperty("regularMarketTime") Long regularMarketTime) {}

    record Indicators(List<QuoteData> quote) {}

    record QuoteData(List<BigDecimal> close) {}

    record Events(@JsonProperty("dividends") Map<String, DividendEvent> dividends,
                  @JsonProperty("splits") Map<String, SplitEvent> splits) {}

    record DividendEvent(Double amount, Long date) {}

    record SplitEvent(Long date, Double numerator, Double denominator,
                      @JsonProperty("splitRatio") String splitRatio) {}
}