package com.networth.backend.service;

import com.networth.backend.domain.Account;
import com.networth.backend.domain.AccountTransaction;
import com.networth.backend.domain.Holding;
import com.networth.backend.domain.HoldingLot;
import com.networth.backend.domain.HoldingPriceHistory;
import com.networth.backend.domain.Security;
import com.networth.backend.repo.AccountRepository;
import com.networth.backend.repo.AccountTransactionRepository;
import com.networth.backend.repo.HoldingLotRepository;
import com.networth.backend.repo.HoldingPriceHistoryRepository;
import com.networth.backend.repo.HoldingRepository;
import com.networth.backend.repo.SecurityRepository;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.CellType;
import org.apache.poi.ss.usermodel.DateUtil;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.usermodel.Workbook;
import org.apache.poi.ss.usermodel.WorkbookFactory;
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
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Imports brokerage data from Excel/CSV files for accounts that cannot be
 * linked via Plaid (e.g. HSBC), plus generic price/index files used for
 * benchmark comparison.
 *
 * Recognized formats:
 *  - HSBC/Pershing "Holdings" export (header row contains "Security ID")
 *  - HSBC/Pershing "History" export (header row contains "Activity Description")
 *  - Generic prices: columns Symbol, Date, Price (, optional Type=Index)
 */
@Service
public class ImportService {

    private static final Logger log = LoggerFactory.getLogger(ImportService.class);
    private static final DateTimeFormatter US_DATE = DateTimeFormatter.ofPattern("M/d/yyyy", Locale.US);

    private final AccountRepository accountRepo;
    private final SecurityRepository securityRepo;
    private final HoldingRepository holdingRepo;
    private final HoldingPriceHistoryRepository historyRepo;
    private final AccountTransactionRepository txnRepo;
    private final HoldingLotRepository lotRepo;

    public ImportService(AccountRepository accountRepo,
                         SecurityRepository securityRepo,
                         HoldingRepository holdingRepo,
                         HoldingPriceHistoryRepository historyRepo,
                         AccountTransactionRepository txnRepo,
                         HoldingLotRepository lotRepo) {
        this.accountRepo = accountRepo;
        this.securityRepo = securityRepo;
        this.holdingRepo = holdingRepo;
        this.historyRepo = historyRepo;
        this.txnRepo = txnRepo;
        this.lotRepo = lotRepo;
    }

    public record ImportSummary(String account, int holdings, int activities,
                                int pricePoints, int securitiesCreated) {}

    // ==================== HSBC holdings + history ====================

    @Transactional
    public ImportSummary importHsbc(Long userId, MultipartFile holdingsFile, MultipartFile historyFile) {
        if (holdingsFile == null || holdingsFile.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Holdings file is required");
        }

        try (Workbook wb = openWorkbook(holdingsFile)) {
            Sheet sheet = wb.getSheetAt(0);
            HeaderTable table = findHeader(sheet, "Security ID", "Quantity", "Price");
            if (table == null) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Could not find the holdings header row (expected a 'Security ID' column)");
            }

            List<HsbcRow> rows = new ArrayList<>();
            for (int r = table.headerRow() + 1; r <= sheet.getLastRowNum(); r++) {
                Row row = sheet.getRow(r);
                if (row == null) continue;
                String symbol = str(row, table.cols().get("Security ID"));
                if (symbol == null) continue;
                rows.add(new HsbcRow(
                        symbol.toUpperCase(Locale.ROOT),
                        str(row, table.cols().get("Description")),
                        str(row, table.cols().get("Asset Classification")),
                        str(row, table.cols().get("Account Number")),
                        num(row, table.cols().get("Quantity")),
                        num(row, table.cols().get("Price")),
                        date(row, table.cols().get("Price as of Date")),
                        num(row, table.cols().get("Market Value")),
                        num(row, table.cols().get("Gain/Loss $")),
                        date(row, table.cols().get("Activity Date"))));
            }
            if (rows.isEmpty()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "No holdings rows found in file");
            }

            String accountNumber = rows.stream()
                    .map(HsbcRow::accountNumber)
                    .filter(a -> a != null && !a.isBlank())
                    .findFirst().orElse("MANUAL");
            String plaidAccountId = "HSBC-" + accountNumber.trim();

            Account account = accountRepo.findByPlaidAccountIdAndUserId(plaidAccountId, userId).orElseGet(() -> {
                Account na = new Account();
                na.setPlaidAccountId(plaidAccountId);
                na.setUserId(userId);
                na.setName("HSBC Brokerage");
                na.setOfficialName("HSBC Brokerage (manual import)");
                na.setAccountType("investment");
                na.setSubtype("brokerage");
                na.setCurrency("USD");
                na.setSource("MANUAL");
                na.setAccountGroup("Investments");
                na.setInvestmentCategory("Brokerage (Taxable)");
                return na;
            });
            // Persist now so the generated id is available for holdings/transactions
            final Account acct = accountRepo.save(account);

            int securitiesCreated = 0;
            BigDecimal totalValue = BigDecimal.ZERO;
            for (HsbcRow hr : rows) {
                Security security = securityRepo.findBySymbolIgnoreCase(hr.symbol()).orElseGet(() -> {
                    Security ns = new Security();
                    ns.setSecurityId("MAN-" + hr.symbol());
                    ns.setSymbol(hr.symbol());
                    ns.setName(hr.description() != null ? hr.description() : hr.symbol());
                    ns.setSecurityType("Equity".equalsIgnoreCase(hr.assetClass()) ? "eq" : "other");
                    return securityRepo.save(ns);
                });
                if (security.getId() == null) securitiesCreated++;

                BigDecimal qty = hr.quantity() != null ? BigDecimal.valueOf(hr.quantity()) : null;
                BigDecimal price = hr.price() != null ? BigDecimal.valueOf(hr.price()) : null;
                BigDecimal mv = hr.marketValue() != null ? BigDecimal.valueOf(hr.marketValue()) : null;
                BigDecimal gainLoss = hr.gainLoss() != null ? BigDecimal.valueOf(hr.gainLoss()) : null;
                if (mv != null) totalValue = totalValue.add(mv);

                Holding holding = holdingRepo.findByAccountIdAndSecurityId(acct.getId(), security.getId())
                        .orElseGet(() -> {
                            Holding nh = new Holding();
                            nh.setAccountId(acct.getId());
                            nh.setSecurityId(security.getId());
                            return nh;
                        });
                if (qty != null) holding.setQuantity(qty);
                if (mv != null && gainLoss != null) {
                    holding.setCostBasis(mv.subtract(gainLoss));
                }
                if (price != null) holding.setPrice(price);
                if (hr.priceAsOf() != null) holding.setPriceAsOf(hr.priceAsOf());
                holding.setUpdatedAt(Instant.now());
                holdingRepo.save(holding);

                if (price != null && hr.priceAsOf() != null) {
                    upsertPriceHistory(security.getId(), hr.priceAsOf(), price);
                }

                // Purchase lots: seed one lot for newly imported positions (using
                // the file's Activity Date as the purchase date when present) and
                // refresh the date of a single seeded lot on re-imports. Positions
                // with user-managed lots (2+) are never touched.
                if (qty != null) {
                    List<HoldingLot> existingLots = lotRepo
                            .findByAccountIdAndSecurityIdOrderByPurchaseDateAsc(acct.getId(), security.getId());
                    LocalDate lotDate = hr.activityDate() != null ? hr.activityDate()
                            : hr.priceAsOf() != null ? hr.priceAsOf() : LocalDate.now();
                    // True purchase price per share = (market value - gain/loss) / qty;
                    // fall back to the file's current price when not derivable.
                    BigDecimal lotPrice = price;
                    if (mv != null && gainLoss != null && qty.signum() > 0) {
                        lotPrice = mv.subtract(gainLoss)
                                .divide(qty, 4, java.math.RoundingMode.HALF_UP);
                    }
                    if (existingLots.isEmpty()) {
                        HoldingLot lot = new HoldingLot();
                        lot.setAccountId(acct.getId());
                        lot.setSecurityId(security.getId());
                        lot.setPurchaseDate(lotDate);
                        lot.setQuantity(qty);
                        lot.setPricePerShare(lotPrice);
                        lot.setCreatedAt(Instant.now());
                        lotRepo.save(lot);
                    } else if (existingLots.size() == 1) {
                        // Single import-derived lot: keep date/price in sync with the file
                        HoldingLot lot = existingLots.get(0);
                        if (hr.activityDate() != null) {
                            lot.setPurchaseDate(hr.activityDate());
                        }
                        if (lotPrice != null) {
                            lot.setPricePerShare(lotPrice);
                        }
                        lotRepo.save(lot);
                    }
                }
            }

            acct.setCurrentBalance(totalValue);
            acct.setUpdatedAt(Instant.now());
            accountRepo.save(acct);

            int activities = 0;
            if (historyFile != null && !historyFile.isEmpty()) {
                activities = importHistory(historyFile, acct);
            }

            log.info("HSBC import: account={} holdings={} activities={}", plaidAccountId, rows.size(), activities);
            return new ImportSummary(acct.getName(), rows.size(), activities, rows.size(), securitiesCreated);

        } catch (ResponseStatusException e) {
            throw e;
        } catch (Exception e) {
            log.error("HSBC import failed", e);
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Could not parse holdings file: " + e.getMessage());
        }
    }

    private int importHistory(MultipartFile historyFile, Account account) throws Exception {
        try (Workbook wb = openWorkbook(historyFile)) {
            Sheet sheet = wb.getSheetAt(0);
            HeaderTable table = findHeader(sheet, "Date", "Activity Description");
            if (table == null) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Could not find the history header row (expected 'Date' + 'Activity Description' columns)");
            }

            int count = 0;
            for (int r = table.headerRow() + 1; r <= sheet.getLastRowNum(); r++) {
                Row row = sheet.getRow(r);
                if (row == null) continue;
                String symbol = str(row, table.cols().get("Security ID"));
                LocalDate txnDate = date(row, table.cols().get("Date"));
                String description = str(row, table.cols().get("Activity Description"));
                Double netAmount = num(row, table.cols().get("Net Amount"));
                if (symbol == null || txnDate == null || netAmount == null) continue;

                symbol = symbol.toUpperCase(Locale.ROOT);
                Security security = securityRepo.findBySymbolIgnoreCase(symbol).orElse(null);

                // Store as a transaction (Plaid convention: negative = money in)
                String syntheticId = "HSBC-" + txnDate + "-" + symbol + "-"
                        + Math.abs((description + netAmount).hashCode());
                AccountTransaction txn = txnRepo.findByUserIdAndPlaidTransactionId(account.getUserId(), syntheticId).orElseGet(() -> {
                    AccountTransaction nt = new AccountTransaction();
                    nt.setUserId(account.getUserId());
                    nt.setPlaidTransactionId(syntheticId);
                    return nt;
                });
                txn.setAccountId(account.getId());
                txn.setAmount(BigDecimal.valueOf(netAmount).negate());
                txn.setTxnDate(txnDate);
                txn.setName(description);
                txn.setMerchantName(symbol);
                txn.setCategory(categoryFor(description));
                txn.setPending(false);
                txnRepo.save(txn);
                count++;

                // Trades carry a price — record it as a price point too
                Double qty = num(row, table.cols().get("Quantity"));
                Double price = num(row, table.cols().get("Price"));
                LocalDate tradeDate = date(row, table.cols().get("Trade Date"));
                if (security != null && qty != null && qty > 0 && price != null && price > 0) {
                    upsertPriceHistory(security.getId(), tradeDate != null ? tradeDate : txnDate,
                            BigDecimal.valueOf(price));
                }
            }
            return count;
        }
    }

    private static String categoryFor(String description) {
        if (description == null) return "Other";
        String d = description.toLowerCase(Locale.ROOT);
        if (d.contains("dividend")) return "Dividends";
        if (d.startsWith("buy") || d.startsWith("sell")) return "Trades";
        if (d.contains("fee") || d.contains("commission")) return "Fees";
        if (d.contains("interest")) return "Interest";
        return "Other";
    }

    // ==================== Generic prices / indices ====================

    /**
     * Imports rows of Symbol, Date, Price (, optional Type) from CSV or XLSX.
     * When benchmark=true (or the Type column says index), securities are flagged
     * as indices for comparison tracking.
     */
    @Transactional
    public ImportSummary importPrices(MultipartFile file, boolean benchmark) {
        List<String[]> records;
        String filename = file.getOriginalFilename() == null ? "" : file.getOriginalFilename().toLowerCase(Locale.ROOT);
        if (filename.endsWith(".csv")) {
            records = parseCsv(file);
        } else {
            records = parsePriceSheet(file);
        }
        if (records.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "No data rows found (expected header: Symbol, Date, Price)");
        }

        int created = 0;
        int points = 0;
        for (String[] rec : records) {
            // rec = [symbol, dateIso, pricePlainString, typeOrNull]
            String symbol = rec[0].toUpperCase(Locale.ROOT);
            LocalDate d;
            try {
                d = LocalDate.parse(rec[1]);
            } catch (Exception e) {
                continue;
            }
            BigDecimal price;
            try {
                price = new BigDecimal(rec[2].replace("$", "").replace(",", "").trim());
            } catch (Exception e) {
                continue;
            }

            boolean isIndex = benchmark || (rec.length > 3 && rec[3] != null
                    && (rec[3].toLowerCase(Locale.ROOT).contains("index")
                        || rec[3].toLowerCase(Locale.ROOT).contains("benchmark")));

            Security security = securityRepo.findBySymbolIgnoreCase(symbol).orElseGet(() -> {
                Security ns = new Security();
                ns.setSecurityId("MAN-" + symbol);
                ns.setSymbol(symbol);
                ns.setName(symbol);
                ns.setSecurityType(isIndex ? "index" : "eq");
                return securityRepo.save(ns);
            });
            if (security.getId() == null) created++;
            if (isIndex && !security.isIndex()) {
                security.setIndex(true);
                securityRepo.save(security);
            }

            upsertPriceHistory(security.getId(), d, price);
            points++;
        }
        log.info("Price import: {} rows, {} securities created, {} price points", records.size(), created, points);
        return new ImportSummary(null, 0, 0, points, created);
    }

    private List<String[]> parseCsv(MultipartFile file) {
        List<String[]> out = new ArrayList<>();
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(file.getInputStream(), StandardCharsets.UTF_8))) {
            String line;
            boolean headerSeen = false;
            while ((line = reader.readLine()) != null) {
                if (line.isBlank()) continue;
                String[] parts = line.split(",", -1);
                for (int i = 0; i < parts.length; i++) parts[i] = parts[i].trim().replace("\"", "");
                if (!headerSeen) {
                    headerSeen = true;
                    // skip header line unless it accidentally looks like data
                    if (parts.length >= 3 && !parts[0].equalsIgnoreCase("Symbol")) continue;
                }
                if (parts.length >= 3) {
                    out.add(new String[]{parts[0], normalizeDate(parts[1]), parts[2],
                            parts.length >= 4 ? parts[3] : null});
                }
            }
        } catch (Exception e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Could not read CSV: " + e.getMessage());
        }
        return out;
    }

    private List<String[]> parsePriceSheet(MultipartFile file) {
        List<String[]> out = new ArrayList<>();
        try (Workbook wb = openWorkbook(file)) {
            Sheet sheet = wb.getSheetAt(0);
            HeaderTable table = findHeader(sheet, "Symbol", "Date", "Price");
            if (table == null) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Could not find header row (expected columns: Symbol, Date, Price)");
            }
            int symCol = table.cols().get("Symbol");
            int dateCol = table.cols().get("Date");
            int priceCol = table.cols().get("Price");
            Integer typeCol = table.cols().containsKey("Type") ? table.cols().get("Type") : null;

            for (int r = table.headerRow() + 1; r <= sheet.getLastRowNum(); r++) {
                Row row = sheet.getRow(r);
                if (row == null) continue;
                String symbol = str(row, symCol);
                LocalDate d = date(row, dateCol);
                Double price = num(row, priceCol);
                if (symbol == null || d == null || price == null) continue;
                String type = typeCol != null ? str(row, typeCol) : null;
                out.add(new String[]{symbol, d.toString(), BigDecimal.valueOf(price).toPlainString(), type});
            }
        } catch (ResponseStatusException e) {
            throw e;
        } catch (Exception e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Could not parse price file: " + e.getMessage());
        }
        return out;
    }

    // ==================== Shared helpers ====================

    private void upsertPriceHistory(Long securityId, LocalDate date, BigDecimal price) {
        HoldingPriceHistory php = historyRepo.findBySecurityIdAndPriceDate(securityId, date)
                .orElseGet(() -> {
                    HoldingPriceHistory np = new HoldingPriceHistory();
                    np.setSecurityId(securityId);
                    np.setPriceDate(date);
                    return np;
                });
        php.setPrice(price);
        historyRepo.save(php);
    }

    private static Workbook openWorkbook(MultipartFile file) throws Exception {
        return WorkbookFactory.create(file.getInputStream());
    }

    private record HeaderTable(int headerRow, Map<String, Integer> cols) {}

    private record HsbcRow(String symbol, String description, String assetClass, String accountNumber,
                           Double quantity, Double price, LocalDate priceAsOf,
                           Double marketValue, Double gainLoss, LocalDate activityDate) {}

    private static HeaderTable findHeader(Sheet sheet, String... required) {
        int max = (int) Math.min(sheet.getLastRowNum(), 40);
        for (int r = 0; r <= max; r++) {
            Row row = sheet.getRow(r);
            if (row == null) continue;
            Map<String, Integer> cols = new HashMap<>();
            for (int c = 0; c < row.getLastCellNum(); c++) {
                String v = str(row, c);
                if (v != null) cols.putIfAbsent(v, c);
            }
            if (Arrays.stream(required).allMatch(cols::containsKey)) {
                return new HeaderTable(r, cols);
            }
        }
        return null;
    }

    private static String str(Row row, Integer idx) {
        if (idx == null || idx < 0 || idx >= row.getLastCellNum()) return null;
        Cell cell = row.getCell(idx);
        if (cell == null) return null;
        return switch (cell.getCellType()) {
            case STRING -> {
                String v = cell.getStringCellValue().trim();
                yield v.isEmpty() ? null : v;
            }
            case NUMERIC -> DateUtil.isCellDateFormatted(cell)
                    ? null
                    : BigDecimal.valueOf(cell.getNumericCellValue()).stripTrailingZeros().toPlainString();
            default -> null;
        };
    }

    private static Double num(Row row, Integer idx) {
        if (idx == null || idx < 0 || idx >= row.getLastCellNum()) return null;
        Cell cell = row.getCell(idx);
        if (cell == null) return null;
        return switch (cell.getCellType()) {
            case NUMERIC -> cell.getNumericCellValue();
            case STRING -> {
                String v = cell.getStringCellValue().replace("$", "").replace(",", "").replace("%", "").trim();
                try {
                    yield v.isEmpty() ? null : Double.parseDouble(v);
                } catch (NumberFormatException e) {
                    yield null;
                }
            }
            default -> null;
        };
    }

    private static LocalDate date(Row row, Integer idx) {
        if (idx == null || idx < 0 || idx >= row.getLastCellNum()) return null;
        Cell cell = row.getCell(idx);
        if (cell == null) return null;
        if (cell.getCellType() == CellType.NUMERIC && DateUtil.isCellDateFormatted(cell)) {
            return cell.getLocalDateTimeCellValue().toLocalDate();
        }
        if (cell.getCellType() == CellType.STRING) {
            String v = cell.getStringCellValue().trim();
            if (v.isEmpty()) return null;
            try {
                return LocalDate.parse(v); // ISO
            } catch (Exception ignored) {
            }
            try {
                return LocalDate.parse(v, US_DATE);
            } catch (Exception ignored) {
            }
        }
        return null;
    }

    private static String normalizeDate(String value) {
        // M/D/YYYY or M/D/YY -> ISO
        String[] mdy = value.split("/");
        if (mdy.length == 3) {
            int year = Integer.parseInt(mdy[2]);
            if (year < 100) year += 2000;
            return String.format("%04d-%02d-%02d", year, Integer.parseInt(mdy[0]), Integer.parseInt(mdy[1]));
        }
        return value;
    }
}