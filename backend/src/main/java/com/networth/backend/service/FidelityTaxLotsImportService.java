package com.networth.backend.service;

import com.networth.backend.domain.Account;
import com.networth.backend.domain.Holding;
import com.networth.backend.domain.HoldingLot;
import com.networth.backend.domain.HoldingPriceHistory;
import com.networth.backend.domain.Security;
import com.networth.backend.repo.AccountRepository;
import com.networth.backend.repo.HoldingLotRepository;
import com.networth.backend.repo.HoldingPriceHistoryRepository;
import com.networth.backend.repo.HoldingRepository;
import com.networth.backend.repo.SecurityRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

/**
 * Imports Fidelity "Tax Lots" CSV exports (the per-symbol files downloaded
 * from fidelity.com — "NVDA_Tax_Lots_Acct_5200_....csv" style).
 *
 * File shape:
 *   line 1: SYMBOL (Company name)
 *   line 2: Z#########  (Account name)      <- matched to the user's accounts
 *   blank, header row ("Acquired","Term",...), then one quoted row per lot:
 *   "04/17/2024","Long","+$1,919.00","+45.21%","$6,164.00","50","$84.90","$4,245.00"
 *
 * Each lot becomes a holding_lot row (purchase date, quantity, price/share).
 * Term ("Short"/"Long") is the TAX holding period, not a sale — every row is
 * a purchase. The position's holding row is re-aggregated from all lots, and
 * cash is inferred per account: Plaid's daily balance minus position values.
 *
 * Idempotent: lots matching an existing row on (date, quantity, price) are
 * skipped, so re-importing the same files is safe.
 */
@Service
public class FidelityTaxLotsImportService {

    private static final Logger log = LoggerFactory.getLogger(FidelityTaxLotsImportService.class);
    private static final DateTimeFormatter US_DATE = DateTimeFormatter.ofPattern("M/d/yyyy", Locale.US);

    /** One processed file. */
    public record LotFileResult(
            String fileName,
            String symbol,
            String accountLabel,
            String accountName,
            int lotsImported,
            int lotsSkipped,
            BigDecimal positionQty,
            BigDecimal positionCost,
            String error) {}

    /** Inferred cash for one affected account: Plaid balance minus position values. */
    public record AccountCashView(
            String accountName,
            BigDecimal accountBalance,
            BigDecimal positionValue,
            BigDecimal inferredCash) {}

    public record ImportResult(List<LotFileResult> files, List<AccountCashView> accounts) {}

    private final AccountRepository accountRepo;
    private final SecurityRepository securityRepo;
    private final HoldingRepository holdingRepo;
    private final HoldingLotRepository lotRepo;
    private final HoldingPriceHistoryRepository historyRepo;
    private final MarketDataService marketDataService;

    public FidelityTaxLotsImportService(AccountRepository accountRepo,
                                        SecurityRepository securityRepo,
                                        HoldingRepository holdingRepo,
                                        HoldingLotRepository lotRepo,
                                        HoldingPriceHistoryRepository historyRepo,
                                        MarketDataService marketDataService) {
        this.accountRepo = accountRepo;
        this.securityRepo = securityRepo;
        this.holdingRepo = holdingRepo;
        this.lotRepo = lotRepo;
        this.historyRepo = historyRepo;
        this.marketDataService = marketDataService;
    }

    /**
     * Deliberately NOT one big transaction: each file's saves commit as they
     * go, so one unparseable file can never roll back the others (and a
     * mid-file DB error leaves that file's partial lots — which the
     * (date, qty, price) dedupe makes safe to simply re-run).
     */
    public ImportResult importFiles(Long userId, List<MultipartFile> files) {
        if (files == null || files.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "No files uploaded");
        }
        List<Account> myAccounts = accountRepo.findByUserId(userId);
        List<LotFileResult> results = new ArrayList<>();
        Set<Long> touchedAccountIds = new LinkedHashSet<>();
        Map<String, LocalDate> earliestBySymbol = new HashMap<>();

        for (MultipartFile file : files) {
            try {
                results.add(importOne(userId, myAccounts, file, touchedAccountIds, earliestBySymbol));
            } catch (Exception e) {
                log.warn("Fidelity tax-lot import failed for {}: {}", file.getOriginalFilename(), e.toString());
                results.add(new LotFileResult(file.getOriginalFilename(), null, null, null,
                        0, 0, null, null,
                        e instanceof ResponseStatusException rse ? rse.getReason() : "Could not parse the file"));
            }
        }

        // Price history for every symbol seen (Yahoo; idempotent per day)
        for (Map.Entry<String, LocalDate> e : earliestBySymbol.entrySet()) {
            marketDataService.backfillSymbol(e.getKey(), e.getValue().minusMonths(1));
        }

        // Stamp every affected holding with its latest price point — the
        // backfill above ran AFTER the lots landed, so newly created
        // securities had no price when the holding rows were written.
        for (Long accountId : touchedAccountIds) {
            for (Holding h : holdingRepo.findByAccountIdIn(List.of(accountId))) {
                List<HoldingPriceHistory> hist = historyRepo
                        .findBySecurityIdInOrderByPriceDateDesc(List.of(h.getSecurityId()));
                if (!hist.isEmpty() && hist.get(0).getPrice() != null) {
                    h.setPrice(hist.get(0).getPrice());
                    h.setPriceAsOf(hist.get(0).getPriceDate());
                    h.setUpdatedAt(Instant.now());
                    holdingRepo.save(h);
                }
            }
        }

        return new ImportResult(results, cashViews(myAccounts, touchedAccountIds));
    }

    private LotFileResult importOne(Long userId, List<Account> myAccounts, MultipartFile file,
                                    Set<Long> touchedAccountIds, Map<String, LocalDate> earliestBySymbol) {
        String name = file.getOriginalFilename() != null ? file.getOriginalFilename() : "upload.csv";
        List<String> lines;
        try (BufferedReader r = new BufferedReader(new InputStreamReader(file.getInputStream(), StandardCharsets.UTF_8))) {
            lines = r.lines().toList();
        } catch (Exception e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Could not read the file");
        }
        if (lines.size() < 2) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "File too short — not a tax-lots export");
        }

        // Line 1: "NVDA (NVIDIA CORPORATION COM)" — Fidelity exports carry a
        // UTF-8 BOM, so strip it (and any stray non-symbol characters) or the
        // symbol never matches the registry and Yahoo lookups fail on it.
        String first = lines.get(0).replace('\uFEFF', ' ').trim();
        String symbol = (first.contains("(") ? first.substring(0, first.indexOf('(')) : first)
                .toUpperCase()
                .replaceAll("[^A-Z0-9.\\-]", "");
        if (symbol.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "No symbol found on the first line");
        }
        // Line 2: "Z49835200 (Traditional 401K)"
        String second = lines.get(1).trim();
        String accountLabel = second.contains("(") && second.contains(")")
                ? second.substring(second.indexOf('(') + 1, second.lastIndexOf(')')).trim()
                : second;

        Account account = myAccounts.stream()
                .filter(a -> matchesAccountName(accountLabel, a))
                .findFirst()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "No account matching \"" + accountLabel + "\" — is it connected?"));

        // Header row -> column indexes
        int headerIdx = -1;
        for (int i = 2; i < lines.size(); i++) {
            if (lines.get(i).startsWith("\"Acquired\"") || lines.get(i).startsWith("Acquired")) {
                headerIdx = i;
                break;
            }
        }
        if (headerIdx < 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "No \"Acquired\" header row found");
        }
        List<String> header = splitCsv(lines.get(headerIdx));
        int iAcquired = idx(header, "Acquired");
        int iValue = idx(header, "Current value");
        int iQty = idx(header, "Quantity");
        int iAvg = idx(header, "Average cost basis");
        int iBasis = idx(header, "Cost basis total");
        if (iAcquired < 0 || iQty < 0 || iAvg < 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unexpected column layout");
        }

        // Security: prefer the row that already backs a position in THIS account
        // (so imports land on the Plaid-synced / existing position instead of
        // spawning a parallel row), else the oldest row with this symbol
        // (shared price history), else create one.
        List<Security> matches = securityRepo.findAllBySymbolIgnoreCaseOrderByIdAsc(symbol);
        Security security = null;
        for (Security m : matches) {
            if (holdingRepo.findByAccountIdAndSecurityId(account.getId(), m.getId()).isPresent()) {
                security = m;
                break;
            }
        }
        if (security == null) {
            security = !matches.isEmpty() ? matches.get(0) : createSecurity(symbol, first);
        }
        final Security resolvedSecurity = security;

        // Lots: dedupe on (date, quantity, price)
        List<HoldingLot> existing = lotRepo
                .findByAccountIdAndSecurityIdOrderByPurchaseDateAsc(account.getId(), security.getId());
        Map<String, HoldingLot> existingByKey = new HashMap<>();
        for (HoldingLot l : existing) {
            existingByKey.put(lotKey(l.getPurchaseDate(), l.getQuantity(), l.getPricePerShare()), l);
        }

        int imported = 0, skipped = 0;
        LocalDate earliest = null;
        for (int i = headerIdx + 1; i < lines.size(); i++) {
            String line = lines.get(i).trim();
            if (line.isEmpty()) continue;
            List<String> cols = splitCsv(line);
            if (cols.size() <= Math.max(iAcquired, Math.max(iQty, iAvg))) continue;
            LocalDate date = parseUsDate(cols.get(iAcquired));
            BigDecimal qty = parseDecimal(cols.get(iQty));
            BigDecimal avg = parseDecimal(cols.get(iAvg));
            if (date == null || qty == null || qty.signum() <= 0) continue;

            if (earliest == null || date.isBefore(earliest)) earliest = date;

            String key = lotKey(date, qty, avg);
            if (existingByKey.containsKey(key)) {
                skipped++;
                continue;
            }
            HoldingLot lot = new HoldingLot();
            lot.setAccountId(account.getId());
            lot.setSecurityId(security.getId());
            lot.setPurchaseDate(date);
            lot.setQuantity(qty);
            lot.setPricePerShare(avg);
            lot.setCreatedAt(Instant.now());
            lotRepo.save(lot);
            existingByKey.put(key, lot);
            imported++;
        }
        earliestBySymbol.merge(symbol, earliest != null ? earliest : LocalDate.now().minusYears(1),
                (a, b) -> a.isBefore(b) ? a : b);

        // Re-aggregate the position from ALL lots (file + any already stored)
        List<HoldingLot> allLots = lotRepo
                .findByAccountIdAndSecurityIdOrderByPurchaseDateAsc(account.getId(), security.getId());
        BigDecimal totalQty = BigDecimal.ZERO;
        BigDecimal totalCost = BigDecimal.ZERO;
        for (HoldingLot l : allLots) {
            if (l.getQuantity() == null) continue;
            totalQty = totalQty.add(l.getQuantity());
            // Effective cost per lot: user-entered total cost wins over qty × price.
            BigDecimal lotCost = l.effectiveCost();
            if (lotCost != null) {
                totalCost = totalCost.add(lotCost);
            }
        }
        Holding holding = holdingRepo.findByAccountIdAndSecurityId(account.getId(), resolvedSecurity.getId())
                .orElseGet(() -> {
                    Holding h = new Holding();
                    h.setAccountId(account.getId());
                    h.setSecurityId(resolvedSecurity.getId());
                    return h;
                });
        holding.setQuantity(totalQty);
        holding.setCostBasis(totalCost.signum() > 0 ? totalCost.setScale(2, RoundingMode.HALF_UP) : null);
        List<HoldingPriceHistory> hist = historyRepo
                .findBySecurityIdInOrderByPriceDateDesc(List.of(security.getId()));
        if (!hist.isEmpty() && hist.get(0).getPrice() != null) {
            holding.setPrice(hist.get(0).getPrice());
            holding.setPriceAsOf(hist.get(0).getPriceDate());
        }
        holding.setUpdatedAt(Instant.now());
        holdingRepo.save(holding);
        touchedAccountIds.add(account.getId());

        return new LotFileResult(name, symbol, accountLabel, displayName(account),
                imported, skipped,
                totalQty.setScale(6, RoundingMode.HALF_UP),
                totalCost.setScale(2, RoundingMode.HALF_UP),
                imported == 0 && skipped == 0 ? "No lot rows in the file" : null);
    }

    private List<AccountCashView> cashViews(List<Account> myAccounts, Set<Long> touchedIds) {
        List<AccountCashView> out = new ArrayList<>();
        for (Account a : myAccounts) {
            if (!touchedIds.contains(a.getId())) continue;
            BigDecimal positions = BigDecimal.ZERO;
            for (Holding h : holdingRepo.findByAccountIdIn(List.of(a.getId()))) {
                BigDecimal price = h.getPrice();
                if (price == null && h.getQuantity() != null && h.getCostBasis() != null
                        && h.getQuantity().signum() > 0) {
                    price = h.getCostBasis().divide(h.getQuantity(), 4, RoundingMode.HALF_UP);
                }
                if (price != null && h.getQuantity() != null) {
                    positions = positions.add(price.multiply(h.getQuantity()));
                }
            }
            BigDecimal balance = a.getCurrentBalance();
            BigDecimal inferred = balance != null
                    ? balance.subtract(positions).setScale(2, RoundingMode.HALF_UP)
                    : null;
            out.add(new AccountCashView(displayName(a), balance,
                    positions.setScale(2, RoundingMode.HALF_UP), inferred));
        }
        return out;
    }

    private Security createSecurity(String symbol, String firstLine) {
        Security s = new Security();
        s.setSecurityId("FID-" + symbol);
        s.setSymbol(symbol);
        String name = symbol;
        if (firstLine.contains("(")) {
            name = firstLine.substring(firstLine.indexOf('(') + 1,
                    firstLine.contains(")") ? firstLine.indexOf(')') : firstLine.length()).trim();
        }
        s.setName(name.isEmpty() ? symbol : name);
        s.setSecurityType("stock");
        return securityRepo.save(s);
    }

    private static boolean matchesAccountName(String label, Account a) {
        if (label == null || label.isBlank()) return false;
        String norm = label.trim().toLowerCase(Locale.ROOT);
        // Stream.of tolerates nulls (List.of would throw)
        return java.util.stream.Stream.of(a.getName(), a.getOfficialName(), a.getNickname())
                .filter(Objects::nonNull)
                .map(n -> n.trim().toLowerCase(Locale.ROOT))
                .anyMatch(n -> n.equals(norm) || n.contains(norm) || norm.contains(n));
    }

    private static String displayName(Account a) {
        if (a.getNickname() != null && !a.getNickname().isBlank()) return a.getNickname();
        if (a.getOfficialName() != null && !a.getOfficialName().isBlank()) return a.getOfficialName();
        return a.getName();
    }

    private static String lotKey(LocalDate date, BigDecimal qty, BigDecimal price) {
        return date + "|" + scale(qty) + "|" + scale(price);
    }

    private static String scale(BigDecimal v) {
        return v == null ? "" : v.setScale(6, RoundingMode.HALF_UP).stripTrailingZeros().toPlainString();
    }

    private static int idx(List<String> header, String name) {
        for (int i = 0; i < header.size(); i++) {
            if (header.get(i).equalsIgnoreCase(name)) return i;
        }
        return -1;
    }

    /** Quote-aware CSV split (fields like "+$1,919.00" contain commas). */
    static List<String> splitCsv(String line) {
        List<String> out = new ArrayList<>();
        StringBuilder cur = new StringBuilder();
        boolean inQuotes = false;
        for (char c : line.toCharArray()) {
            if (c == '"') {
                inQuotes = !inQuotes;
            } else if (c == ',' && !inQuotes) {
                out.add(cur.toString().trim());
                cur.setLength(0);
            } else {
                cur.append(c);
            }
        }
        out.add(cur.toString().trim());
        return out;
    }

    private static LocalDate parseUsDate(String s) {
        try {
            return LocalDate.parse(s.replace("\"", "").trim(), US_DATE);
        } catch (Exception e) {
            return null;
        }
    }

    /** Parses "$1,919.00", "+$45.21%", "50", "" -> BigDecimal or null. */
    private static BigDecimal parseDecimal(String s) {
        if (s == null) return null;
        String clean = s.replace("\"", "").replace("$", "").replace("%", "")
                .replace("+", "").replace(",", "").trim();
        if (clean.isEmpty()) return null;
        try {
            return new BigDecimal(clean);
        } catch (NumberFormatException e) {
            return null;
        }
    }
}