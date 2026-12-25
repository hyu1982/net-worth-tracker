import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import {
  AccountView,
  AddHoldingRequest,
  BackfillResult,
  CryptoCoin,
  CryptoPricesReport,
  DailySyncSettings,
  FinnhubSettings,
  FinnhubTestResult,
  PruneResult,
  RetentionSettings,
  BenchmarkPerformanceView,
  BenchmarkView,
  DividendIncomeReport,
  HoldingView,
  ImportSummary,
  NetWorthPoint,
  NetWorthSummary,
  PerformanceView,
  AuthResponse,
  PlaidConnection,
  PlaidReplayResult,
  PlaidRetryResult,
  PortfolioView,
  Profile,
  TwoFactorSetup,
  SaleHistoryRow,
  SyncLogDetail,
  SyncLogSummary,
  TransactionSummary,
  MarketQuote,
  MetalLiveQuote,
  MetalView,
  MoneyWeightedReport,
  PerformanceDailyReport,
  LedgerBook,
  LedgerBookUpsert,
  LedgerEntryUpsert,
  OtherAsset,
  OtherAssetUpsertRequest,
  RealEstateProperty,
  RecordSaleRequest,
  SaleView,
  StockLedgerView,
  FidelityImportResult,
  AddPositionRequest,
  RealEstateSettings,
  RealEstateUpsertRequest,
  OptionReport,
  PricePoint,
  SearchHit,
  SyncResult,
  SymbolLookup,
  TrackingItem,
  TransactionView,
} from './models';

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);

  accounts(): Observable<AccountView[]> {
    return this.http.get<AccountView[]>('/api/accounts');
  }

  accountsAll(): Observable<AccountView[]> {
    return this.http.get<AccountView[]>('/api/accounts/all');
  }

  setAccountVisible(id: number, visible: boolean): Observable<AccountView> {
    return this.http.put<AccountView>(`/api/accounts/${id}/visibility`, { visible });
  }

  updateAccount(
    id: number,
    body: { nickname: string | null; group: string | null; investmentCategory: string | null },
  ): Observable<AccountView> {
    return this.http.put<AccountView>(`/api/accounts/${id}`, body);
  }

  updateCashBalance(id: number, cashBalance: number | null): Observable<AccountView> {
    return this.http.put<AccountView>(`/api/accounts/${id}/cash-balance`, { cashBalance });
  }

  updateHoldingDates(
    id: number,
    body: { purchaseDate: string | null; saleDate: string | null },
  ): Observable<HoldingView> {
    return this.http.put<HoldingView>(`/api/holdings/${id}/dates`, body);
  }

  addLot(
    holdingId: number,
    body: { purchaseDate?: string | null; quantity: number; pricePerShare?: number | null; totalCost?: number | null },
  ): Observable<void> {
    return this.http.post<void>(`/api/holdings/${holdingId}/lots`, body);
  }

  deleteLot(lotId: number): Observable<void> {
    return this.http.delete<void>(`/api/holdings/lots/${lotId}`);
  }

  transactions(accountId?: number | null, limit = 100): Observable<TransactionView[]> {
    let params: Record<string, string> = { limit: String(limit) };
    if (accountId != null) params['accountId'] = String(accountId);
    return this.http.get<TransactionView[]>('/api/transactions', { params });
  }

  pendingInvestmentTrades(): Observable<TransactionView[]> {
    return this.http.get<TransactionView[]>('/api/transactions/pending-investments');
  }

  transactionSummary(accountId?: number | null): Observable<TransactionSummary> {
    const params: Record<string, string> = {};
    if (accountId != null) params['accountId'] = String(accountId);
    return this.http.get<TransactionSummary>('/api/transactions/summary', { params });
  }

  addTransaction(body: {
    accountId: number; txnType: string; amount: number; date?: string | null; description?: string | null;
  }): Observable<TransactionView> {
    return this.http.post<TransactionView>('/api/transactions', body);
  }

  updateTransaction(
    id: number,
    body: { txnType?: string | null; amount?: number | null; date?: string | null; description?: string | null },
  ): Observable<TransactionView> {
    return this.http.put<TransactionView>(`/api/transactions/${id}`, body);
  }

  deleteTransaction(id: number): Observable<void> {
    return this.http.delete<void>(`/api/transactions/${id}`);
  }

  setTransactionType(id: number, txnType: string | null): Observable<TransactionView> {
    return this.http.put<TransactionView>(`/api/transactions/${id}/type`, { txnType });
  }

  metals(): Observable<MetalView[]> {
    return this.http.get<MetalView[]>('/api/metals');
  }

  metalLiveQuotes(): Observable<MetalLiveQuote[]> {
    return this.http.get<MetalLiveQuote[]>('/api/metals/live-quotes');
  }

  cryptoCoins(): Observable<CryptoCoin[]> {
    return this.http.get<CryptoCoin[]>('/api/crypto');
  }

  cryptoPrices(): Observable<CryptoPricesReport> {
    return this.http.get<CryptoPricesReport>('/api/crypto/prices');
  }

  addCrypto(symbol: string): Observable<CryptoCoin> {
    return this.http.post<CryptoCoin>('/api/crypto', { symbol });
  }

  deleteCrypto(id: number): Observable<void> {
    return this.http.delete<void>(`/api/crypto/${id}`);
  }

  addMetal(body: { symbol: string; name?: string }): Observable<MetalView> {
    return this.http.post<MetalView>('/api/metals', body);
  }

  deleteMetal(id: number): Observable<void> {
    return this.http.delete<void>(`/api/metals/${id}`);
  }

  addMetalPurchase(
    metalId: number,
    body: { quantity: number; unit: string; purchaseDate?: string | null; description?: string | null; purchaseTotal?: number | null },
  ): Observable<MetalView> {
    return this.http.post<MetalView>(`/api/metals/${metalId}/purchases`, body);
  }

  addMetalSale(
    metalId: number,
    body: { quantity: number; unit: string; saleDate?: string | null; description?: string | null; proceeds?: number | null },
  ): Observable<MetalView> {
    return this.http.post<MetalView>(`/api/metals/${metalId}/sales`, body);
  }

  deleteMetalPurchase(purchaseId: number): Observable<void> {
    return this.http.delete<void>(`/api/metals/purchases/${purchaseId}`);
  }

  deleteMetalSale(saleId: number): Observable<void> {
    return this.http.delete<void>(`/api/metals/sales/${saleId}`);
  }

  options(): Observable<OptionReport> {
    return this.http.get<OptionReport>('/api/options');
  }

  addOption(body: {
    underlying: string;
    optionType: string;
    strike: number;
    expiration: string;
    action: string;
    contracts: number;
    premium: number;
    tradeDate?: string | null;
    description?: string | null;
  }): Observable<OptionReport> {
    return this.http.post<OptionReport>('/api/options', body);
  }

  deleteOption(id: number): Observable<void> {
    return this.http.delete<void>(`/api/options/${id}`);
  }

  salesHistory(): Observable<SaleHistoryRow[]> {
    return this.http.get<SaleHistoryRow[]>('/api/sales-history');
  }

  backfillPrices(from = '2025-01-01'): Observable<BackfillResult> {
    return this.http.post<BackfillResult>('/api/market-data/backfill', null, { params: { from } });
  }

  dividendIncome(from?: string, to?: string): Observable<DividendIncomeReport> {
    const params: Record<string, string> = {};
    if (from) params['from'] = from;
    if (to) params['to'] = to;
    return this.http.get<DividendIncomeReport>('/api/dividends/income', { params });
  }

  lookupSymbol(symbol: string): Observable<SymbolLookup> {
    return this.http.get<SymbolLookup>('/api/market-data/lookup', { params: { symbol } });
  }

  /** Resolve free text (ticker or name) to the exact Yahoo symbol. */
  resolveSymbol(q: string): Observable<SymbolLookup> {
    return this.http.get<SymbolLookup>('/api/market-data/resolve', { params: { q } });
  }

  searchSymbols(q: string): Observable<SearchHit[]> {
    return this.http.get<SearchHit[]>('/api/market-data/search', { params: { q } });
  }

  /**
   * On-demand live quotes. No symbols = the whole tracked universe;
   * pass specific tickers for a per-account refresh.
   */
  quotes(symbols?: string[]): Observable<MarketQuote[]> {
    const params: Record<string, string> = {};
    if (symbols && symbols.length) params['symbols'] = symbols.join(',');
    return this.http.get<MarketQuote[]>('/api/market-data/quotes', { params });
  }

  tracking(): Observable<TrackingItem[]> {
    return this.http.get<TrackingItem[]>('/api/tracking');
  }

  /** Stored daily closes for one symbol over a date range (symbol-history page). */
  priceHistory(symbol: string, from: string, to: string): Observable<PricePoint[]> {
    return this.http.get<PricePoint[]>('/api/market-data/history', { params: { symbol, from, to } });
  }

  dailySettings(): Observable<DailySyncSettings> {
    return this.http.get<DailySyncSettings>('/api/settings/daily');
  }

  updateDailySettings(body: { marketData?: boolean }): Observable<DailySyncSettings> {
    return this.http.put<DailySyncSettings>('/api/settings/daily', body);
  }

  retentionSettings(): Observable<RetentionSettings> {
    return this.http.get<RetentionSettings>('/api/settings/retention');
  }

  updateRetentionSettings(retentionDays: number, payloadDays?: number): Observable<RetentionSettings> {
    const body: Record<string, number> = { retentionDays };
    if (payloadDays !== undefined) body['payloadDays'] = payloadDays;
    return this.http.put<RetentionSettings>('/api/settings/retention', body);
  }

  runRetentionPrune(payloadDays?: number): Observable<PruneResult> {
    const url = payloadDays !== undefined
      ? `/api/settings/retention/prune?payloadDays=${payloadDays}`
      : '/api/settings/retention/prune';
    return this.http.post<PruneResult>(url, {});
  }

  // ---- Finnhub live-quote key (global setting) ----

  finnhubSettings(): Observable<FinnhubSettings> {
    return this.http.get<FinnhubSettings>('/api/settings/finnhub');
  }

  /** Save (or clear with an empty string) the Finnhub API key. */
  updateFinnhubKey(apiKey: string): Observable<FinnhubSettings> {
    return this.http.put<FinnhubSettings>('/api/settings/finnhub', { apiKey });
  }

  /** Live test quote — proves the saved key works and shows latency. */
  testFinnhub(symbol = 'AAPL'): Observable<FinnhubTestResult> {
    return this.http.post<FinnhubTestResult>(`/api/settings/finnhub/test?symbol=${encodeURIComponent(symbol)}`, {});
  }

  plaidConnections(): Observable<PlaidConnection[]> {
    return this.http.get<PlaidConnection[]>('/api/plaid/connections');
  }

  setPlaidConnectionDailySync(id: number, dailySync: boolean): Observable<PlaidConnection> {
    return this.http.put<PlaidConnection>(`/api/plaid/connections/${id}/daily-sync`, { dailySync });
  }

  /** Set (or clear with an empty string) a connection's user-defined nickname. */
  setPlaidConnectionNickname(id: number, nickname: string): Observable<PlaidConnection> {
    return this.http.put<PlaidConnection>(`/api/plaid/connections/${id}/nickname`, { nickname });
  }

  setTracked(id: number, tracked: boolean): Observable<void> {
    return this.http.put<void>(`/api/tracking/${id}`, { tracked });
  }

  addBenchmark(symbol: string): Observable<void> {
    return this.http.post<void>('/api/benchmarks', { symbol });
  }

  removeBenchmark(symbol: string): Observable<void> {
    return this.http.delete<void>(`/api/benchmarks/${encodeURIComponent(symbol)}`);
  }

  benchmarks(): Observable<BenchmarkView[]> {
    return this.http.get<BenchmarkView[]>('/api/benchmarks');
  }

  benchmarkPerformance(from: string, to: string): Observable<BenchmarkPerformanceView[]> {
    return this.http.get<BenchmarkPerformanceView[]>('/api/benchmarks/performance', { params: { from, to } });
  }

  importHsbc(holdings: File, history: File | null): Observable<ImportSummary> {
    const form = new FormData();
    form.append('holdings', holdings, holdings.name);
    if (history) form.append('history', history, history.name);
    return this.http.post<ImportSummary>('/api/import/hsbc', form);
  }

  importPrices(file: File, benchmark: boolean): Observable<ImportSummary> {
    const form = new FormData();
    form.append('file', file, file.name);
    return this.http.post<ImportSummary>('/api/import/prices', form, {
      params: { benchmark },
    });
  }

  portfolios(): Observable<PortfolioView[]> {
    return this.http.get<PortfolioView[]>('/api/portfolios');
  }

  createPortfolio(name: string, investmentCategory: string): Observable<PortfolioView> {
    return this.http.post<PortfolioView>('/api/portfolios', { name, investmentCategory });
  }

  deletePortfolio(id: number): Observable<void> {
    return this.http.delete<void>(`/api/portfolios/${id}`);
  }

  addHolding(portfolioId: number, body: AddHoldingRequest): Observable<PortfolioView> {
    return this.http.post<PortfolioView>(`/api/portfolios/${portfolioId}/holdings`, body);
  }

  updateHolding(
    holdingId: number,
    body: { quantity?: number; costBasis?: number; price?: number; symbol?: string },
  ): Observable<PortfolioView> {
    return this.http.put<PortfolioView>(`/api/holdings/${holdingId}`, body);
  }

  updateLot(
    lotId: number,
    body: { purchaseDate?: string | null; quantity?: number; pricePerShare?: number | null; totalCost?: number | null },
  ): Observable<void> {
    return this.http.put<void>(`/api/holdings/lots/${lotId}`, body);
  }

  deleteHolding(holdingId: number): Observable<void> {
    return this.http.delete<void>(`/api/holdings/${holdingId}`);
  }

  /** Manually assign a Yahoo-validated symbol to any holding (Plaid funds). */
  setHoldingSymbol(id: number, symbol: string): Observable<HoldingView> {
    return this.http.put<HoldingView>(`/api/holdings/${id}/symbol`, { symbol });
  }

  /** Classify a position: true = cash, false = not cash, null = undecided (name detection applies). */
  setHoldingCash(id: number, cash: boolean | null): Observable<HoldingView> {
    return this.http.put<HoldingView>(`/api/holdings/${id}/cash`, { cash });
  }

  holdings(includeHidden = false): Observable<HoldingView[]> {
    const params: Record<string, string> = {};
    if (includeHidden) params['includeHidden'] = 'true';
    return this.http.get<HoldingView[]>('/api/holdings', { params });
  }

  holdingPerformance(from: string, to: string): Observable<PerformanceView[]> {
    return this.http.get<PerformanceView[]>('/api/holdings/performance', { params: { from, to } });
  }

  netWorth(): Observable<NetWorthSummary> {
    return this.http.get<NetWorthSummary>('/api/net-worth');
  }

  netWorthHistory(): Observable<NetWorthPoint[]> {
    return this.http.get<NetWorthPoint[]>('/api/net-worth/history');
  }

  // ---- profile & 2FA ----

  profile(): Observable<Profile> {
    return this.http.get<Profile>('/api/profile');
  }

  updateProfile(body: { firstName: string | null; lastName: string | null; email: string }): Observable<AuthResponse> {
    return this.http.put<AuthResponse>('/api/profile', body);
  }

  /** Returns a fresh session token (the old one dies with the password epoch). */
  changePassword(body: { currentPassword: string; newPassword: string }): Observable<AuthResponse> {
    return this.http.put<AuthResponse>('/api/profile/password', body);
  }

  setup2fa(password: string): Observable<TwoFactorSetup> {
    return this.http.post<TwoFactorSetup>('/api/profile/2fa/setup', { password });
  }

  enable2fa(code: string): Observable<Profile> {
    return this.http.post<Profile>('/api/profile/2fa/enable', { code });
  }

  disable2fa(password: string): Observable<void> {
    return this.http.post<void>('/api/profile/2fa/disable', { password });
  }

  twoFactorLogin(token: string, code: string): Observable<AuthResponse> {
    return this.http.post<AuthResponse>('/api/auth/2fa/login', { token, code });
  }

  /** Unlink a Plaid connection (removes its accounts, transactions, positions). */
  deletePlaidConnection(id: number): Observable<void> {
    return this.http.delete<void>(`/api/plaid/connections/${id}`);
  }

  /** Full sync of ONE Plaid connection (transactions + balances + holdings). */
  syncPlaidConnection(id: number): Observable<SyncResult> {
    return this.http.post<SyncResult>(`/api/plaid/connections/${id}/sync`, {});
  }

  /** Recent failed Plaid payload-log entries for my connections (newest first). */
  plaidFailedLogs(limit = 25): Observable<SyncLogSummary[]> {
    return this.http.get<SyncLogSummary[]>(`/api/plaid/failed-logs?limit=${limit}`);
  }

  /** Re-run syncs for connections with failed payload-log entries, as if fresh updates arrived. */
  retryPlaidFailed(): Observable<PlaidRetryResult> {
    return this.http.post<PlaidRetryResult>('/api/plaid/retry-failed', {});
  }

  /** All recent payload-log entries for my connections (newest first). */
  plaidPayloadLogs(limit = 100): Observable<SyncLogSummary[]> {
    return this.http.get<SyncLogSummary[]>(`/api/plaid/payload-logs?limit=${limit}`);
  }

  /** One payload-log entry with its raw stored response. */
  plaidPayloadLog(id: number): Observable<SyncLogDetail> {
    return this.http.get<SyncLogDetail>(`/api/plaid/payload-logs/${id}`);
  }

  /** Idempotent offline re-run of ONE stored payload (zero Plaid calls). */
  replayPayload(logId: number): Observable<PlaidReplayResult> {
    return this.http.post<PlaidReplayResult>(`/api/plaid/replay-payload-log/${logId}`, {});
  }

  /** Idempotent offline replay of EVERY stored payload (zero Plaid calls). */
  replayAllPayloads(): Observable<PlaidReplayResult> {
    return this.http.post<PlaidReplayResult>('/api/plaid/replay-payload-log', {});
  }

  linkToken(): Observable<{ linkToken: string }> {
    return this.http.post<{ linkToken: string }>('/api/plaid/link-token', {});
  }

  exchangePublicToken(publicToken: string): Observable<SyncResult> {
    return this.http.post<SyncResult>('/api/plaid/exchange', { publicToken });
  }

  sync(): Observable<SyncResult> {
    return this.http.post<SyncResult>('/api/plaid/sync', {});
  }

  syncInvestments(): Observable<SyncResult> {
    return this.http.post<SyncResult>('/api/plaid/sync-investments', {});
  }

  /**
   * Stored Plaid payloads with optional troubleshooting filters: ISO
   * from/to dates (inclusive) and an exact itemId (connection).
   */
  syncLogs(limit = 100, filters?: { from?: string; to?: string; itemId?: string }): Observable<SyncLogSummary[]> {
    const params: Record<string, string> = { limit: String(limit) };
    if (filters?.from) params['from'] = filters.from;
    if (filters?.to) params['to'] = filters.to;
    if (filters?.itemId) params['itemId'] = filters.itemId;
    return this.http.get<SyncLogSummary[]>('/api/sync-logs', { params });
  }

  /** Contribution-aware performance (Dietz / TWR / IRR) per portfolio + overall. */
  moneyWeightedPerformance(from: string, to: string): Observable<MoneyWeightedReport> {
    return this.http.get<MoneyWeightedReport>('/api/performance/money-weighted', { params: { from, to } });
  }

  /** Daily valuation series for the growth chart (accountId scopes to one portfolio). */
  performanceDaily(from: string, to: string, accountId?: number | null): Observable<PerformanceDailyReport> {
    const params: Record<string, string> = { from, to };
    if (accountId != null) params['accountId'] = String(accountId);
    return this.http.get<PerformanceDailyReport>('/api/performance/daily', { params });
  }

  /** Asset-class daily series (metals / crypto); symbol optionally scopes to one. */
  assetDaily(asset: string, from: string, to: string, symbol?: string | null): Observable<PerformanceDailyReport> {
    const params: Record<string, string> = { asset, from, to };
    if (symbol) params['symbol'] = symbol;
    return this.http.get<PerformanceDailyReport>('/api/performance/asset-daily', { params });
  }

  /**
   * Deep-import past Plaid transaction history (feeds money-weighted
   * performance). Pass { months } for the trailing window, or
   * { startDate, endDate } (ISO) for an explicit range — the range wins.
   */
  plaidImportHistory(body: { months?: number; startDate?: string; endDate?: string }): Observable<{ imported: number; from: string; to: string }> {
    return this.http.post<{ imported: number; from: string; to: string }>('/api/plaid/import-history', body);
  }

  // ---- sales / realized gain-loss ----

  /** Record a sale (FIFO default, or LIFO) matched against purchase lots. */
  recordSale(holdingId: number, body: RecordSaleRequest): Observable<SaleView> {
    return this.http.post<SaleView>(`/api/holdings/${holdingId}/sales`, body);
  }

  /** All recorded sales, newest first; optional date bounds. */
  sales(from?: string, to?: string): Observable<SaleView[]> {
    const params = new URLSearchParams();
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    const qs = params.toString();
    return this.http.get<SaleView[]>(`/api/holdings/sales${qs ? '?' + qs : ''}`);
  }

  /** Delete a recorded sale (releases its lot allocations). */
  deleteSale(saleId: number): Observable<void> {
    return this.http.delete<void>(`/api/holdings/sales/${saleId}`);
  }

  // ---- manual stock ledger (metals-style reference journal) ----

  stockLedger(): Observable<StockLedgerView[]> {
    return this.http.get<StockLedgerView[]>('/api/stock-ledger');
  }

  addStockLedgerStock(symbol: string): Observable<StockLedgerView> {
    return this.http.post<StockLedgerView>('/api/stock-ledger', { symbol });
  }

  deleteStockLedgerStock(securityId: number): Observable<void> {
    return this.http.delete<void>(`/api/stock-ledger/${securityId}`);
  }

  addStockLedgerEntry(securityId: number, body: {
    side: string; entryDate?: string | null; quantity: number;
    pricePerShare?: number | null; description?: string | null;
  }): Observable<StockLedgerView> {
    return this.http.post<StockLedgerView>(`/api/stock-ledger/${securityId}/entries`, body);
  }

  deleteStockLedgerEntry(entryId: number): Observable<void> {
    return this.http.delete<void>(`/api/stock-ledger/entries/${entryId}`);
  }

  // ---- Fidelity tax-lots bulk import + manual positions ----

  /** Upload Fidelity "Tax Lots" CSV exports (multiple) for bulk lot import. */
  importFidelityTaxLots(files: File[]): Observable<FidelityImportResult> {
    const form = new FormData();
    for (const f of files) form.append('files', f, f.name);
    return this.http.post<FidelityImportResult>('/api/import/fidelity-tax-lots', form);
  }

  /** Manually add a position to an account Plaid returns no holdings for. */
  addPosition(body: AddPositionRequest): Observable<HoldingView> {
    return this.http.post<HoldingView>('/api/holdings/positions', body);
  }

  /** Re-derive a position's quantity/cost basis from its purchase lots. */
  syncFromLots(holdingId: number): Observable<HoldingView> {
    return this.http.post<HoldingView>(`/api/holdings/${holdingId}/sync-from-lots`, {});
  }

  syncLog(id: number): Observable<SyncLogDetail> {
    return this.http.get<SyncLogDetail>(`/api/sync-logs/${id}`);
  }

  // ---- real estate holdings ----

  realEstate(): Observable<RealEstateProperty[]> {
    return this.http.get<RealEstateProperty[]>('/api/real-estate');
  }

  createRealEstate(body: RealEstateUpsertRequest): Observable<RealEstateProperty> {
    return this.http.post<RealEstateProperty>('/api/real-estate', body);
  }

  updateRealEstate(id: number, body: RealEstateUpsertRequest): Observable<RealEstateProperty> {
    return this.http.put<RealEstateProperty>(`/api/real-estate/${id}`, body);
  }

  deleteRealEstate(id: number): Observable<void> {
    return this.http.delete<void>(`/api/real-estate/${id}`);
  }

  setRealEstateInclude(id: number, include: boolean): Observable<RealEstateProperty> {
    return this.http.put<RealEstateProperty>(`/api/real-estate/${id}/net-worth`, { include });
  }

  realEstateSettings(): Observable<RealEstateSettings> {
    return this.http.get<RealEstateSettings>('/api/real-estate/settings');
  }

  updateRealEstateSettings(includeInNetWorth: boolean): Observable<RealEstateSettings> {
    return this.http.put<RealEstateSettings>('/api/real-estate/settings', { includeInNetWorth });
  }

  addRealEstateExpense(
    propertyId: number,
    body: { description: string; category?: string | null; expenseDate?: string | null; amount: number },
  ): Observable<RealEstateProperty> {
    return this.http.post<RealEstateProperty>(`/api/real-estate/${propertyId}/expenses`, body);
  }

  updateRealEstateExpense(
    expenseId: number,
    body: { description?: string | null; category?: string | null; expenseDate?: string | null; amount?: number | null },
  ): Observable<RealEstateProperty> {
    return this.http.put<RealEstateProperty>(`/api/real-estate/expenses/${expenseId}`, body);
  }

  deleteRealEstateExpense(expenseId: number): Observable<RealEstateProperty> {
    return this.http.delete<RealEstateProperty>(`/api/real-estate/expenses/${expenseId}`);
  }

  // ---- generic ledger (Plaid-free books) ----

  ledgerBooks(): Observable<LedgerBook[]> {
    return this.http.get<LedgerBook[]>('/api/ledger/books');
  }

  createLedgerBook(body: LedgerBookUpsert): Observable<LedgerBook> {
    return this.http.post<LedgerBook>('/api/ledger/books', body);
  }

  updateLedgerBook(id: number, body: LedgerBookUpsert): Observable<LedgerBook> {
    return this.http.put<LedgerBook>(`/api/ledger/books/${id}`, body);
  }

  deleteLedgerBook(id: number): Observable<void> {
    return this.http.delete<void>(`/api/ledger/books/${id}`);
  }

  setLedgerBookInclude(id: number, include: boolean): Observable<LedgerBook> {
    return this.http.put<LedgerBook>(`/api/ledger/books/${id}/net-worth`, { include });
  }

  addLedgerEntry(bookId: number, body: LedgerEntryUpsert): Observable<LedgerBook> {
    return this.http.post<LedgerBook>(`/api/ledger/books/${bookId}/entries`, body);
  }

  updateLedgerEntry(entryId: number, body: LedgerEntryUpsert): Observable<LedgerBook> {
    return this.http.put<LedgerBook>(`/api/ledger/entries/${entryId}`, body);
  }

  deleteLedgerEntry(entryId: number): Observable<LedgerBook> {
    return this.http.delete<LedgerBook>(`/api/ledger/entries/${entryId}`);
  }

  // ---- other assets (general manual ledger) ----

  otherAssets(): Observable<OtherAsset[]> {
    return this.http.get<OtherAsset[]>('/api/other-assets');
  }

  createOtherAsset(body: OtherAssetUpsertRequest): Observable<OtherAsset> {
    return this.http.post<OtherAsset>('/api/other-assets', body);
  }

  updateOtherAsset(id: number, body: OtherAssetUpsertRequest): Observable<OtherAsset> {
    return this.http.put<OtherAsset>(`/api/other-assets/${id}`, body);
  }

  deleteOtherAsset(id: number): Observable<void> {
    return this.http.delete<void>(`/api/other-assets/${id}`);
  }

  setOtherAssetInclude(id: number, include: boolean): Observable<OtherAsset> {
    return this.http.put<OtherAsset>(`/api/other-assets/${id}/net-worth`, { include });
  }
}