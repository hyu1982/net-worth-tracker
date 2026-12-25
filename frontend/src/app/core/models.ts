export interface AccountView {
  id: number;
  name: string | null;
  officialName: string | null;
  nickname: string | null;
  group: string | null;
  investmentCategory: string | null;
  mask: string | null;
  type: string | null;
  subtype: string | null;
  balance: number | null;
  /** Plaid "available" — for Fidelity-style investment accounts this is the CASH position. */
  availableBalance: number | null;
  currency: string | null;
  cashBalance: number | null;
  visible: boolean;
  source: string | null;
}

export interface TransactionView {
  id: number;
  accountId: number;
  accountName: string | null;
  amount: number;
  date: string;
  name: string | null;
  merchantName: string | null;
  category: string | null;
  pending: boolean;
  /** Effective cash-flow type: override or name-based guess. */
  txnType: 'DEPOSIT' | 'WITHDRAWAL' | null;
  /** True when the type was set explicitly (override or manual row). */
  txnTypeExplicit: boolean;
  /** True for user-entered deposit/withdrawal rows. */
  manual: boolean;
  description: string | null;
}

export interface AccountPerformance {
  accountId: number | null;
  accountName: string;
  startValue: number;
  endValue: number;
  depositsIn: number;
  withdrawalsOut: number;
  netContributions: number;
  flowCount: number;
  modifiedDietzPct: number | null;
  twrPct: number | null;
  irrPct: number | null;
}

export interface PerformanceDailyPoint {
  date: string;
  value: number;
  change: number | null;
  depositsIn: number;
  withdrawalsOut: number;
  exContributions: number;
}

export interface PerformanceDailyReport {
  from: string;
  to: string;
  startValue: number;
  endValue: number;
  depositsIn: number;
  withdrawalsOut: number;
  netContributions: number;
  growth: number;
  growthExContributions: number;
  points: PerformanceDailyPoint[];
  /** Symbols with price data in the range (asset-class pages use them as chips). */
  symbols: string[];
}

export interface MoneyWeightedReport {
  from: string;
  to: string;
  total: AccountPerformance;
  accounts: AccountPerformance[];
}

export interface TransactionSummary {
  depositsIn: number;
  withdrawalsOut: number;
  netContributed: number;
}

export interface NetWorthSummary {
  assets: number;
  liabilities: number;
  netWorth: number;
  /** Net worth excluding precious metals and crypto-exchange accounts. */
  investmentNetWorth: number;
}

export interface NetWorthPoint {
  date: string;
  netWorth: number;
  /** Net worth excluding metals + crypto. Null on snapshots recorded before
   *  the column existed (V43) — never reconstructed. */
  investmentNetWorth?: number | null;
}

export interface HoldingLot {
  id: number;
  purchaseDate: string | null;
  quantity: number | null;
  pricePerShare: number | null;
  /** User-entered total cost (null = not set); wins over qty × price for cost basis. */
  totalCost: number | null;
  costBasis: number | null;
  /** Shares of THIS lot consumed by recorded sales (FIFO/LIFO). */
  soldQuantity?: number | null;
}

/** One recorded sale with FIFO/LIFO-matched cost basis. */
export interface SaleView {
  id: number;
  holdingId: number | null;
  saleDate: string;
  quantity: number;
  pricePerShare: number | null;
  proceeds: number | null;
  costBasis: number | null;
  realizedPL: number | null;
  method: 'FIFO' | 'LIFO';
  note: string | null;
  accountId: number;
  accountName: string | null;
  accountCategory: string | null;
  symbol: string | null;
  securityName: string | null;
}

/** One manual line in the stock ledger (reference journal, metals-style). */
export interface StockLedgerEntry {
  id: number;
  side: 'PURCHASE' | 'SALE';
  entryDate: string;
  quantity: number;
  pricePerShare: number | null;
  total: number | null;
  description: string | null;
}

/** One ledger-tracked stock with derived totals (mirrors the metals ledger). */
export interface StockLedgerView {
  securityId: number;
  symbol: string | null;
  name: string | null;
  purchasedQty: number;
  soldQty: number;
  currentQty: number;
  avgCost: number | null;
  totalCost: number | null;
  price: number | null;
  priceDate: string | null;
  dayPct: number | null;
  currentValue: number | null;
  unrealizedPL: number | null;
  unrealizedPLPct: number | null;
  realizedPL: number | null;
  totalProceeds: number;
  entries: StockLedgerEntry[];
}

/** Result of POST /api/import/fidelity-tax-lots. */
export interface FidelityImportResult {
  files: {
    fileName: string;
    symbol: string | null;
    accountLabel: string | null;
    accountName: string | null;
    lotsImported: number;
    lotsSkipped: number;
    positionQty: number | null;
    positionCost: number | null;
    error: string | null;
  }[];
  accounts: {
    accountName: string;
    accountBalance: number | null;
    positionValue: number | null;
    inferredCash: number | null;
  }[];
}

/** Body of POST /api/holdings/positions — manual position for Plaid-less accounts. */
export interface AddPositionRequest {
  accountId: number;
  symbol: string;
  quantity: number;
  pricePerShare?: number | null;
  purchaseDate?: string | null;
}

/** Body of POST /api/holdings/{id}/sales. */
export interface RecordSaleRequest {
  saleDate?: string | null;
  quantity: number;
  pricePerShare?: number | null;
  /** User-entered total proceeds; wins over qty × pricePerShare when set. */
  proceeds?: number | null;
  method?: 'FIFO' | 'LIFO' | null;
  note?: string | null;
  /** Targeted sale: consume exactly this purchase lot (partial allowed). */
  lotId?: number | null;
}

export interface HoldingView {
  id: number;
  accountId: number;
  accountName: string | null;
  accountCategory: string | null;
  accountSource: string | null;
  accountCashBalance: number | null;
  purchaseDate: string | null;
  saleDate: string | null;
  lots: HoldingLot[];
  symbol: string | null;
  securityName: string | null;
  securityType: string | null;
  /** Cash position: explicit flag, or undecided + cash-sweep name. */
  cash: boolean;
  /** Undecided but the name looks like cash — review-queue candidate. */
  cashAuto: boolean;
  quantity: number | null;
  price: number | null;
  priceAsOf: string | null;
  costBasis: number | null;
  totalValue: number | null;
  dailyChange: number | null;
  dailyChangePct: number | null;
  totalPL: number | null;
  totalPLPct: number | null;
  /** Shares covered by recorded sales (FIFO/LIFO). */
  soldQuantity?: number | null;
}

export interface PerformanceView {
  holdingId: number;
  accountId: number;
  accountName: string | null;
  symbol: string | null;
  securityName: string | null;
  quantity: number | null;
  startDate: string | null;
  startPrice: number | null;
  endDate: string | null;
  endPrice: number | null;
  changePerShare: number | null;
  changePct: number | null;
  positionChange: number | null;
  valueAtEnd: number | null;
}

export interface SyncLogSummary {
  id: number;
  createdAt: string;
  itemId: string | null;
  endpoint: string;
  httpStatus: string;
  errorMessage: string | null;
  bodySize: number;
}

export interface SyncLogDetail extends SyncLogSummary {
  responseBody: string | null;
}

export interface BenchmarkView {
  symbol: string;
  name: string | null;
  price: number | null;
  priceDate: string | null;
  dailyChangePct: number | null;
}

export interface BenchmarkPerformanceView {
  symbol: string;
  name: string | null;
  changePct: number | null;
  startDate: string;
  startPrice: number;
  endDate: string;
  endPrice: number;
}

export interface DailySyncSettings {
  marketData: boolean;
}

export interface RetentionSettings {
  retentionDays: number;
  /** Global sync-payload-log cap in days; 0 = keep everything (default). */
  payloadDays: number;
}

export interface PruneResult {
  payloadsDeleted: number;
  transactionsDeleted: number;
}

export interface PlaidConnection {
  id: number;
  itemId: string;
  label: string;
  /** User-defined nickname (null when not set); wins over the derived label. */
  nickname: string | null;
  dailySync: boolean;
  /** Plaid consent expiration (ISO date-time); null = Plaid reports no expiry. */
  consentExpiration: string | null;
}

/** Result of POST /api/plaid/replay-payload-log (offline, idempotent). */
export interface PlaidReplayResult {
  entriesScanned: number;
  entriesApplied: number;
  accountsUpserted: number;
  transactionsAdded: number;
  transactionsModified: number;
  transactionsRemoved: number;
  holdingsApplied: number;
  errors: string[];
}

/** Result of POST /api/plaid/retry-failed (per-connection re-sync from payload logs). */
export interface PlaidRetryResult {
  itemsRetried: number;
  items: string[];
  added: number;
  modified: number;
  removed: number;
  accountsUpdated: number;
  errors: string[];
}

export interface CryptoCoin {
  id: number;
  symbol: string;
  name: string | null;
}

export interface CryptoPrice {
  symbol: string;
  price: number;
  previousClose: number | null;
  changePct: number | null;
  asOf: string | null;
}

export interface CryptoHolding {
  accountName: string | null;
  securityName: string | null;
  symbol: string;
  quantity: number | null;
  costBasis: number | null;
  livePrice: number;
  value: number | null;
  unrealizedPL: number | null;
}

export interface CryptoPricesReport {
  prices: CryptoPrice[];
  holdings: CryptoHolding[];
}

export interface MetalLiveQuote {
  metalId: number;
  symbol: string;
  name: string | null;
  livePrice: number;
  previousClose: number | null;
  changePct: number | null;
  asOf: string | null;
  holdingOz: number | null;
  valueAtLive: number | null;
  unrealizedVsAvgCost: number | null;
}

export interface MetalTransaction {
  id: number;
  kind: 'purchase' | 'sale';
  date: string;
  description: string | null;
  quantity: number | null;
  unit: string | null;
  amount: number | null;
  costPerOz: number | null;
  realizedPL: number | null;
}

export interface MetalView {
  id: number;
  securityId: number;
  symbol: string | null;
  name: string | null;
  purchasedOz: number | null;
  soldOz: number | null;
  currentOz: number | null;
  avgCostPerOz: number | null;
  totalCost: number | null;
  price: number | null;
  priceDate: string | null;
  dailyChangePct: number | null;
  currentValue: number | null;
  unrealizedPL: number | null;
  unrealizedPLPct: number | null;
  realizedPL: number | null;
  totalProceeds: number | null;
  transactions: MetalTransaction[];
}

export interface OptionTxn {
  id: number;
  underlying: string;
  optionType: string;
  strike: number;
  expiration: string;
  action: string;
  contracts: number;
  premium: number;
  tradeDate: string;
  description: string | null;
  realizedPL: number | null;
}

export interface SaleHistoryRow {
  source: string;
  group: string;
  item: string;
  date: string;
  description: string | null;
  quantity: number | null;
  unit: string | null;
  proceeds: number | null;
  realizedPL: number | null;
}

export interface OptionPosition {
  underlying: string;
  optionType: string;
  strike: number;
  expiration: string;
  openContracts: number;
  avgCostPerShare: number | null;
  currentPrice: number | null;
  expired: boolean;
  marketValue: number | null;
  unrealizedPL: number | null;
  costBasis: number | null;
  realizedPL: number | null;
}

export interface OptionReport {
  positions: OptionPosition[];
  transactions: OptionTxn[];
  totalMarketValue: number;
  totalUnrealized: number;
  realizedPL: number;
}

export interface TrackingItem {
  id: number;
  symbol: string | null;
  name: string | null;
  securityType: string | null;
  index: boolean;
  tracked: boolean;
  positions: number;
}

/** One stored daily close (symbol-history page). */
export interface PricePoint {
  date: string;
  price: number;
}

export interface MarketQuote {
  symbol: string;
  name: string | null;
  price: number | null;
  previousClose: number | null;
  changePct: number | null;
  asOf: string | null;
  /** Which feed answered: 'finnhub' or 'yahoo'. */
  source?: string | null;
}

/** Masked Finnhub live-quote settings (the key itself is never returned). */
export interface FinnhubSettings {
  configured: boolean;
  maskedKey: string | null;
}

/** Result of the Finnhub test-quote endpoint. */
export interface FinnhubTestResult {
  ok: boolean;
  message: string;
  symbol: string;
  price: number | null;
  changePct: number | null;
  latencyMs: number | null;
}

export interface SearchHit {
  symbol: string;
  name: string | null;
  exchange: string | null;
  type: string | null;
}

export interface SymbolLookup {
  valid: boolean;
  symbol: string;
  name: string | null;
  lastPrice: number | null;
  exchange: string | null;
}

export interface ImportSummary {
  account: string | null;
  holdings: number;
  activities: number;
  pricePoints: number;
  securitiesCreated: number;
}

export interface PortfolioView {
  id: number;
  name: string;
  nickname: string | null;
  investmentCategory: string | null;
  positions: number;
  value: number;
  cashBalance: number | null;
  visible: boolean;
}

export interface AddHoldingRequest {
  symbol: string;
  name?: string | null;
  quantity: number;
  costBasis?: number | null;
  price?: number | null;
  purchaseDate?: string | null;
  saleDate?: string | null;
}

export interface BackfillResult {
  symbols: number;
  pricePoints: number;
  dividends: number;
  adjustments: string[];
  errors: string[];
}

export interface DividendIncomeRow {
  accountName: string | null;
  symbol: string;
  securityName: string | null;
  exDate: string;
  amountPerShare: number;
  quantity: number | null;
  estimatedIncome: number;
}

export interface DividendCategoryGroup {
  category: string;
  totalIncome: number;
  rows: DividendIncomeRow[];
}

export interface DividendIncomeReport {
  from: string;
  to: string;
  totalEstimatedIncome: number;
  groups: DividendCategoryGroup[];
}

export interface LedgerEntry {
  id: number;
  date: string;
  description: string;
  category: string | null;
  /** Signed: income +, expense −. */
  amount: number;
}

export interface LedgerBook {
  id: number;
  name: string;
  kind: string;
  openingBalance: number;
  openingDate: string | null;
  notes: string | null;
  includeInNetWorth: boolean;
  balance: number;
  entries: LedgerEntry[];
}

export interface LedgerBookUpsert {
  name: string;
  kind?: string | null;
  openingBalance?: number | null;
  openingDate?: string | null;
  notes?: string | null;
  includeInNetWorth?: boolean;
}

export interface LedgerEntryUpsert {
  description: string;
  category?: string | null;
  entryDate?: string | null;
  /** Signed: positive = in, negative = out. */
  amount: number;
}

export interface RealEstateExpense {
  id: number;
  date: string;
  category: string | null;
  description: string;
  amount: number;
}

export interface RealEstateProperty {
  id: number;
  nickname: string | null;
  address: string;
  city: string | null;
  state: string | null;
  zipCode: string | null;
  country: string;
  propertyType: 'PRIMARY' | 'INVESTMENT' | 'LAND';
  estimatedValue: number | null;
  purchasePrice: number | null;
  purchaseDate: string | null;
  mortgageRemaining: number | null;
  includeInNetWorth: boolean;
  totalImprovements: number;
  equity: number | null;
  expenses: RealEstateExpense[];
}

export interface OtherAsset {
  id: number;
  name: string;
  category: string;
  estimatedValue: number | null;
  notes: string | null;
  includeInNetWorth: boolean;
}

export interface OtherAssetUpsertRequest {
  name: string;
  category?: string | null;
  estimatedValue?: number | null;
  notes?: string | null;
  includeInNetWorth?: boolean;
}

export interface RealEstateSettings {
  includeInNetWorth: boolean;
  equityIncluded: number;
}

export interface RealEstateUpsertRequest {
  nickname?: string | null;
  address: string;
  city?: string | null;
  state?: string | null;
  zipCode?: string | null;
  country?: string | null;
  propertyType?: string;
  estimatedValue?: number | null;
  purchasePrice?: number | null;
  purchaseDate?: string | null;
  mortgageRemaining?: number | null;
  includeInNetWorth?: boolean;
}

export interface AuthResponse {
  token: string | null;
  email: string;
  /** True when 2FA is enabled: token is null, use pendingToken + code. */
  twoFactorRequired?: boolean;
  pendingToken?: string | null;
  /** Present when the 2FA login trusted this browser — store and replay at login. */
  trustToken?: string | null;
}

export interface Profile {
  email: string;
  firstName: string | null;
  lastName: string | null;
  twoFactorEnabled: boolean;
}

export interface TwoFactorSetup {
  secret: string;
  otpauthUri: string;
}

export interface SyncResult {
  added: number;
  modified: number;
  removed: number;
  accountsUpdated: number;
  errors: string[];
}