package com.networth.backend.service;

import com.networth.backend.domain.Account;
import com.networth.backend.domain.CryptoWatch;
import com.networth.backend.domain.Holding;
import com.networth.backend.domain.Security;
import com.networth.backend.dto.CryptoDto.AddCryptoRequest;
import com.networth.backend.dto.CryptoDto.CryptoCoinView;
import com.networth.backend.dto.CryptoDto.CryptoHoldingView;
import com.networth.backend.dto.CryptoDto.CryptoPriceView;
import com.networth.backend.dto.CryptoDto.CryptoPricesReport;
import com.networth.backend.dto.MarketDataDto.SymbolView;
import com.networth.backend.repo.AccountRepository;
import com.networth.backend.repo.CryptoWatchRepository;
import com.networth.backend.repo.HoldingRepository;
import com.networth.backend.repo.SecurityRepository;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Crypto home: a Yahoo price watchlist (fetched on demand — nothing is
 * polled or persisted) plus on-demand valuation of the Plaid-synced
 * crypto-exchange account holdings. Standalone crypto accounts are kept
 * out of the investments totals; the Crypto page owns them.
 */
@Service
public class CryptoService {

    /** Common coin names (as Plaid reports them) -> Yahoo symbol roots. */
    private static final Map<String, String> NAME_ALIASES = Map.ofEntries(
            Map.entry("bitcoin", "BTC"), Map.entry("ethereum", "ETH"),
            Map.entry("solana", "SOL"), Map.entry("dogecoin", "DOGE"),
            Map.entry("ripple", "XRP"), Map.entry("cardano", "ADA"),
            Map.entry("litecoin", "LTC"), Map.entry("chainlink", "LINK"),
            Map.entry("polkadot", "DOT"), Map.entry("avalanche", "AVAX"),
            Map.entry("uniswap", "UNI"), Map.entry("binancecoin", "BNB"));

    private final CryptoWatchRepository repo;
    private final MarketDataService marketDataService;
    private final MarketDataProvider provider;
    private final HoldingRepository holdingRepo;
    private final AccountRepository accountRepo;
    private final SecurityRepository securityRepo;

    public CryptoService(CryptoWatchRepository repo,
                         MarketDataService marketDataService,
                         MarketDataProvider provider,
                         HoldingRepository holdingRepo,
                         AccountRepository accountRepo,
                         SecurityRepository securityRepo) {
        this.repo = repo;
        this.marketDataService = marketDataService;
        this.provider = provider;
        this.holdingRepo = holdingRepo;
        this.accountRepo = accountRepo;
        this.securityRepo = securityRepo;
    }

    public List<CryptoCoinView> coins(Long userId) {
        return repo.findByUserIdOrderByIdAsc(userId).stream()
                .map(c -> new CryptoCoinView(c.getId(), c.getSymbol(), c.getName()))
                .toList();
    }

    @Transactional
    public CryptoCoinView add(Long userId, AddCryptoRequest request) {
        String symbol = request.symbol().trim().toUpperCase();
        SymbolView info = marketDataService.lookupSymbol(symbol);
        if (!info.valid()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "'" + symbol + "' was not found on Yahoo Finance");
        }
        if (repo.findByUserIdAndSymbolIgnoreCase(userId, symbol).isPresent()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    symbol + " is already on the watchlist");
        }
        CryptoWatch coin = new CryptoWatch();
        coin.setUserId(userId);
        coin.setSymbol(symbol);
        coin.setName(info.name() != null && !info.name().isBlank() ? info.name() : symbol);
        coin.setCreatedAt(Instant.now());
        repo.save(coin);
        return new CryptoCoinView(coin.getId(), coin.getSymbol(), coin.getName());
    }

    @Transactional
    public void remove(Long userId, Long id) {
        repo.findByIdAndUserId(id, userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Coin not found"));
        repo.deleteById(id);
    }

    /**
     * On-demand report: live prices for the watchlist PLUS any Plaid-reported
     * crypto holdings valued at those live prices. Display-only — nothing is
     * persisted. One fetch covers both.
     */
    public CryptoPricesReport prices(Long userId) {
        List<CryptoWatch> coins = repo.findByUserIdOrderByIdAsc(userId);

        List<CryptoPriceView> priceViews = new ArrayList<>();
        Map<String, MarketDataProvider.Quote> quotes = new HashMap<>();
        for (CryptoWatch coin : coins) {
            try {
                MarketDataProvider.Quote q = provider.quote(coin.getSymbol());
                if (q == null || q.price() == null) continue;
                quotes.put(coin.getSymbol(), q);
                double price = q.price().doubleValue();
                Double changePct = null;
                if (q.previousClose() != null && q.previousClose().signum() != 0) {
                    changePct = BigDecimal.valueOf(
                                    (price - q.previousClose().doubleValue()) * 100
                                            / q.previousClose().doubleValue())
                            .setScale(2, RoundingMode.HALF_UP).doubleValue();
                }
                String asOf = q.asOfEpochSecond() != null
                        ? Instant.ofEpochSecond(q.asOfEpochSecond())
                                .atZone(ZoneId.of("America/New_York"))
                                .toLocalDateTime().toString()
                        : null;
                priceViews.add(new CryptoPriceView(coin.getSymbol(), price,
                        q.previousClose() != null ? q.previousClose().doubleValue() : null,
                        changePct, asOf));
            } catch (RuntimeException e) {
                // Skip coins whose quote fails; the rest still render
            }
        }

        return new CryptoPricesReport(priceViews, matchHoldings(coins, quotes, userId));
    }

    /**
     * Find Plaid holdings that are crypto (by symbol root or name, against the
     * watchlist + alias table) and value them at the live quotes.
     */
    private List<CryptoHoldingView> matchHoldings(List<CryptoWatch> coins,
                                                  Map<String, MarketDataProvider.Quote> quotes,
                                                  Long userId) {
        if (coins.isEmpty()) return List.of();

        Set<Long> visibleAccountIds = accountRepo.findByUserId(userId).stream()
                .filter(Account::isVisible)
                .map(Account::getId)
                .collect(Collectors.toSet());
        if (visibleAccountIds.isEmpty()) return List.of();

        Map<Long, Account> accountsById = accountRepo.findAllById(visibleAccountIds).stream()
                .collect(Collectors.toMap(Account::getId, a -> a));

        List<CryptoHoldingView> out = new ArrayList<>();
        for (Holding h : holdingRepo.findByAccountIdIn(List.copyOf(visibleAccountIds))) {
            if (h.getQuantity() == null) continue;
            Security sec = securityRepo.findById(h.getSecurityId()).orElse(null);
            if (sec == null) continue;

            CryptoWatch coin = matchCoin(sec, coins);
            if (coin == null) continue;
            MarketDataProvider.Quote q = quotes.get(coin.getSymbol());
            if (q == null || q.price() == null) continue;

            Account account = accountsById.get(h.getAccountId());
            double price = q.price().doubleValue();
            BigDecimal value = q.price().multiply(h.getQuantity()).setScale(2, RoundingMode.HALF_UP);
            BigDecimal unrealized = h.getCostBasis() != null
                    ? value.subtract(h.getCostBasis()).setScale(2, RoundingMode.HALF_UP)
                    : null;
            out.add(new CryptoHoldingView(
                    account != null ? displayName(account) : null,
                    sec.getName(),
                    coin.getSymbol(),
                    h.getQuantity(),
                    h.getCostBasis(),
                    price, value, unrealized));
        }
        return out;
    }

    /** Match a Plaid security to a watchlist coin: symbol root, name, or alias. */
    private static CryptoWatch matchCoin(Security sec, List<CryptoWatch> coins) {
        String symRoot = sec.getSymbol() != null && !sec.getSymbol().isBlank()
                ? sec.getSymbol().trim().toUpperCase().split("-")[0] : null;
        String name = sec.getName() != null ? sec.getName().trim().toLowerCase() : null;

        for (CryptoWatch c : coins) {
            String root = c.getSymbol().toUpperCase().split("-")[0];
            if (symRoot != null && symRoot.equals(root)) return c;

            if (name != null && name.length() > 3) {
                String coinName = c.getName() != null ? c.getName().trim().toLowerCase() : "";
                if (coinName.length() > 3
                        && (name.contains(coinName) || coinName.contains(name))) {
                    return c;
                }
                for (Map.Entry<String, String> alias : NAME_ALIASES.entrySet()) {
                    if (name.contains(alias.getKey()) && alias.getValue().equals(root)) {
                        return c;
                    }
                }
            }
        }
        return null;
    }

    private static String displayName(Account a) {
        if (a.getNickname() != null && !a.getNickname().isBlank()) return a.getNickname();
        if (a.getOfficialName() != null && !a.getOfficialName().isBlank()) return a.getOfficialName();
        return a.getName();
    }
}