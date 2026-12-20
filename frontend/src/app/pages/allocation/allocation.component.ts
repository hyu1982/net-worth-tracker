import { Component, computed, ElementRef, inject, OnDestroy, signal, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ArcElement, Chart, DoughnutController, Tooltip } from 'chart.js';
import { ApiService } from '../../core/api.service';
import { AppTopbarComponent } from '../../core/topbar.component';
import { AccountView, HoldingView } from '../../core/models';

Chart.register(DoughnutController, ArcElement, Tooltip);

interface AllocRow {
  key: string;
  label: string;
  name: string;
  value: number;
  /** Total shares/units held for the symbol across accounts (null for cash). */
  qty: number | null;
  /** true for the cash wedge and for cash-equivalent positions. */
  cashLike: boolean;
  color: string;
}

/** Well-known cash-equivalent ETFs/tickers, flagged on the table. */
const CASH_EQUIVALENTS = new Set([
  'SGOV', 'BIL', 'SHV', 'VBIL', 'TBIL', 'USFR', 'JPST', 'CASHX',
]);

const CASH_COLOR = '#64748b';

/**
 * Dedicated allocation view for the investment side: every symbol as its own
 * slice (no cap) plus a cash wedge for the editable cash balances held in
 * manual accounts, with percentages against the combined total. Cash-
 * equivalent positions (T-bill ETFs, money-market tickers, …) are flagged.
 */
@Component({
  selector: 'app-investment-allocation',
  imports: [AppTopbarComponent, CommonModule],
  template: `
    <app-topbar />

    <main>
      <h1>Investment allocation</h1>
      <p class="muted note">
        Every position, one slice per symbol, plus the cash held in manual accounts as its own
        wedge. Percentages are against the combined total — pick a portfolio below to scope the
        view to a single account.
      </p>

      @if (loadError()) { <p class="error">{{ loadError() }}</p> }

      @if (accountOptions().length > 1) {
        <section class="chips portfolio-chips">
          <button class="chip" [class.active]="selectedId() === null"
                  (click)="select(null)">All portfolios</button>
          @for (a of accountOptions(); track a.id) {
            <button class="chip" [class.active]="selectedId() === a.id"
                    (click)="select(a.id)" title="{{ a.name }}">
              {{ a.name }} <span class="chip-value">{{ money(a.value) }}</span>
            </button>
          }
        </section>
        <!-- Mobile: the same picker as a dropdown — the chip row wraps into a
             wall of buttons on phones. Desktop keeps the chips. -->
        <section class="portfolio-picker">
          <label>Portfolio
            <select [value]="selectedId() ?? ''" (change)="pickPortfolio($any($event.target).value)">
              <option value="">All portfolios</option>
              @for (a of accountOptions(); track a.id) {
                <option [value]="a.id">{{ a.name }} — {{ money(a.value) }}</option>
              }
            </select>
          </label>
        </section>
      }

      <section class="cards">
        <div class="card highlight">
          <span class="label">Total</span>
          <span class="value">{{ money(grandTotal()) }}</span>
          <span class="sub">{{ rows().length - (cashRow() ? 1 : 0) }} symbols
            @if (cashRow()) { + cash }</span>
        </div>
        <div class="card">
          <span class="label">Positions</span>
          <span class="value">{{ money(positionsTotal()) }}</span>
        </div>
        <div class="card">
          <span class="label">Cash</span>
          <span class="value">{{ money(cashTotal()) }}</span>
        </div>
        <div class="card">
          <span class="label">Cash &amp; equivalents</span>
          <span class="value">{{ pctOfTotal(cashAndEq()) }}</span>
          <span class="sub">{{ money(cashAndEq()) }} incl. flagged T-bill / money-market positions</span>
        </div>
      </section>

      @if (rows().length) {
        <section class="table-card">
          <div class="alloc">
            <div class="alloc-chart"><canvas #allocCanvas></canvas></div>
            <table class="alloc-table">
              <thead>
                <tr>
                  <th></th><th>Symbol</th><th>Name</th>
                  <th class="right">Shares</th>
                  <th class="right">Price</th>
                  <th class="right">Value</th><th class="right">% of total</th>
                </tr>
              </thead>
              <tbody>
                @for (r of rows(); track r.key) {
                  <tr>
                    <td><span class="swatch" [style.background]="r.color"></span></td>
                    <td class="symbol-cell">
                      {{ r.label }}
                      @if (r.cashLike && r.key !== 'CASH') { <span class="eq-badge">cash-eq</span> }
                      @if (r.key === 'CASH') { <span class="eq-badge cash">cash</span> }
                    </td>
                    <td class="muted name-cell">{{ r.name }}</td>
                    <td class="right num">{{ qty(r.qty) }}</td>
                    <td class="right num">{{ price(r) }}</td>
                    <td class="right num">{{ money(r.value) }}</td>
                    <td class="right num strong">{{ pct(r) }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </section>
      } @else if (!loadError()) {
        <section class="table-card">
          <p class="muted">No positions yet — link or import an investment account first.</p>
        </section>
      }
    </main>
  `,
  styles: `
    :host { display: block; padding: 1rem 1.5rem 3rem; }
    h1 { font-size: 1.3rem; margin: 0 0 0.3rem; }
    .note { font-size: 0.85rem; margin: 0 0 1rem; max-width: 48rem; }
    .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 1rem; margin-bottom: 1.25rem; }
    .card {
      background: var(--surface); border-radius: 12px; padding: 1rem 1.25rem;
      display: flex; flex-direction: column; gap: 0.3rem;
      box-shadow: 0 2px 12px rgb(0 0 0 / 0.06);
    }
    .card.highlight { background: var(--accent); color: var(--on-accent); }
    .card.highlight .label { color: var(--on-accent); opacity: 0.8; }
    .card.highlight .sub { color: var(--on-accent); opacity: 0.75; }
    .label { font-size: 0.8rem; color: var(--muted); }
    .value { font-size: 1.4rem; font-weight: 700; font-variant-numeric: tabular-nums; }
    .sub { font-size: 0.75rem; }
    .table-card {
      background: var(--surface); border-radius: 12px; padding: 1rem 1.25rem 1.25rem;
      box-shadow: 0 2px 12px rgb(0 0 0 / 0.06); margin-bottom: 1.25rem;
    }
    .alloc { display: flex; gap: 1.75rem; align-items: flex-start; flex-wrap: wrap; }
    .alloc-chart { width: 280px; max-width: 100%; flex-shrink: 0; position: sticky; top: 1rem; }
    /* The sticky donut is a desktop nicety — the chart follows you while
       reading the long table. On phones a pinned 280px chart eats most of
       the screen, so it returns to normal flow at the mobile-nav breakpoint
       (kept in sync with styles.scss/topbar MOBILE_NAV_MQ). */
    @media (max-width: 899px), (pointer: coarse) and (max-width: 1023px) {
      .alloc-chart { position: static; }
    }
    .alloc-table { flex: 1; min-width: 320px; border-collapse: collapse; }
    .alloc-table th, .alloc-table td {
      text-align: left; padding: 0.4rem 0.45rem; border-bottom: 1px solid var(--border); font-size: 0.88rem;
    }
    .alloc-table th { color: var(--muted); font-size: 0.68rem; text-transform: uppercase; }
    /* NOTE: must be .alloc-table .right — a bare .right loses to the
       more specific ".alloc-table th/td" rule above and silently stops
       right-aligning numeric columns. */
    .alloc-table .right { text-align: right; }
    .num { font-variant-numeric: tabular-nums; }
    .strong { font-weight: 700; }
    .symbol-cell { font-weight: 700; white-space: nowrap; }
    .name-cell { max-width: 16rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .swatch { display: inline-block; width: 0.7rem; height: 0.7rem; border-radius: 3px; }
    .eq-badge {
      display: inline-block; margin-left: 0.3rem; padding: 0.02rem 0.4rem;
      font-size: 0.6rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.03em;
      color: #166534; background: #dcfce7; border-radius: 999px; vertical-align: middle;
    }
    .eq-badge.cash { color: #334155; background: #e2e8f0; }
    .muted { color: var(--muted); }
    .error { color: var(--danger); }
    .chips { display: flex; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 1rem; }
    .chip {
      padding: 0.35rem 0.8rem; border: 1px solid var(--border); border-radius: 999px;
      background: var(--surface); color: var(--muted); font-size: 0.8rem; cursor: pointer;
    }
    .chip:hover { border-color: var(--accent); color: var(--accent); }
    .chip.active { border-color: var(--accent); color: var(--accent); background: rgb(var(--accent-rgb) / 0.08); font-weight: 700; }
    .chip-value { opacity: 0.65; font-variant-numeric: tabular-nums; font-weight: 400; margin-left: 0.25rem; }
    /* Mobile: portfolio picker collapses to a dropdown (chips become a wall
       of buttons on phones); desktop chips stay exactly as they are. */
    .portfolio-picker { display: none; }
    /* Same mobile-nav query as styles.scss/topbar: narrow viewports AND
       coarse-pointer devices up to 1023px (landscape phones). */
    @media (max-width: 899px), (pointer: coarse) and (max-width: 1023px) {
      .portfolio-chips { display: none; }
      .portfolio-picker { display: block; margin-bottom: 1rem; }
      .portfolio-picker label {
        display: flex; flex-direction: column; gap: 0.3rem;
        font-size: 0.72rem; text-transform: uppercase; color: var(--muted);
      }
      .portfolio-picker select {
        padding: 0.5rem 0.6rem; border: 1px solid var(--border); border-radius: 8px;
        background: var(--surface); color: var(--text); font-size: 0.9rem; width: 100%;
      }
    }
  `,
})
export class InvestmentAllocationComponent implements OnDestroy {
  private readonly api = inject(ApiService);

  readonly holdings = signal<HoldingView[]>([]);
  readonly accounts = signal<AccountView[]>([]);
  readonly loadError = signal<string | null>(null);

  /**
   * The holdings feed only returns accounts that have positions, so a manual
   * account holding just a cash balance would be invisible here. Surface those
   * as synthetic zero-value holdings so they get a chip and a cash wedge.
   */
  readonly syntheticCashHoldings = computed<HoldingView[]>(() => {
    const withPositions = new Set(this.holdings().map((h) => h.accountId));
    return this.accounts()
      .filter((a) => a.source === 'MANUAL' && !withPositions.has(a.id) && (a.cashBalance ?? 0) !== 0)
      .map((a) => ({
        id: -a.id,
        accountId: a.id,
        accountName: a.nickname || a.officialName || a.name || 'Account #' + a.id,
        accountCategory: null,
        accountSource: 'MANUAL',
        accountCashBalance: a.cashBalance,
        cash: true,
        cashAuto: false,
        purchaseDate: null,
        saleDate: null,
        lots: [],
        symbol: null,
        securityName: null,
        securityType: null,
        quantity: null,
        price: null,
        priceAsOf: null,
        costBasis: null,
        totalValue: 0,
        dailyChange: null,
        dailyChangePct: null,
        totalPL: null,
        totalPLPct: null,
      }));
  });

  /** Crypto-exchange accounts live on the Crypto page — never in this view. */
  private readonly cryptoAccountIds = computed(() =>
    new Set(this.accounts()
      .filter((a) => a.subtype === 'crypto exchange' || a.investmentCategory === 'Crypto')
      .map((a) => a.id)));

  /** Positions + cash-only accounts — the full picture for this page. */
  readonly allHoldings = computed<HoldingView[]>(() => {
    const crypto = this.cryptoAccountIds();
    return [
      ...this.holdings().filter((h) => !crypto.has(h.accountId)),
      ...this.syntheticCashHoldings(),
    ];
  });

  /** null = all portfolios; otherwise the selected accountId. */
  readonly selectedId = signal<number | null>(null);

  /** Holdings for the current scope (all or one account). */
  readonly filtered = computed<HoldingView[]>(() => {
    const id = this.selectedId();
    return id === null
      ? this.allHoldings()
      : this.allHoldings().filter((h) => h.accountId === id);
  });

  /** One chip per account with positions, sorted by total value desc. */
  readonly accountOptions = computed(() => {
    const byAccount = new Map<number, { id: number; name: string; value: number }>();
    for (const h of this.allHoldings()) {
      const existing = byAccount.get(h.accountId);
      if (existing) {
        existing.value += h.totalValue ?? 0;
      } else {
        byAccount.set(h.accountId, {
          id: h.accountId,
          name: h.accountName ?? 'Account #' + h.accountId,
          value: h.totalValue ?? 0,
        });
      }
    }
    return [...byAccount.values()].sort((a, b) => b.value - a.value);
  });

  select(accountId: number | null): void {
    if (this.selectedId() === accountId) return;
    this.selectedId.set(accountId);
    // Chart updates once the template reflects the new scope
    setTimeout(() => this.renderChart());
  }

  /** Mobile dropdown handler — same code path as the desktop chips. */
  pickPortfolio(value: string): void {
    this.select(value ? Number(value) : null);
  }

  @ViewChild('allocCanvas') allocCanvas?: ElementRef<HTMLCanvasElement>;
  private allocChart: Chart | null = null;

  /** Cash held in manual accounts (Plaid balances already include cash). */
  private cashByAccount(): number {
    const seen = new Set<number>();
    let cash = 0;
    for (const h of this.filtered()) {
      if (h.accountSource === 'MANUAL' && !seen.has(h.accountId)) {
        seen.add(h.accountId);
        cash += h.accountCashBalance ?? 0;
      }
    }
    return cash;
  }

  /** Cash-sweep positions ("U S Dollar", manually marked) inside Plaid accounts. */
  private plaidCashTotal(): number {
    return this.filtered()
      .filter((h) => h.cash)
      .reduce((s, h) => s + (h.totalValue ?? 0), 0);
  }

  readonly cashTotal = computed(() => this.cashByAccount() + this.plaidCashTotal());

  readonly positionsTotal = computed(() =>
    this.filtered().reduce((s, h) => s + (h.totalValue ?? 0), 0));

  readonly grandTotal = computed(() => this.positionsTotal() + this.cashTotal());

  /** Cash wedge row (only when there is cash). */
  private cashRow(): AllocRow | null {
    const cash = this.cashTotal();
    return cash > 0
      ? { key: 'CASH', label: 'Cash', name: 'cash balances in manual accounts', value: cash, qty: null, cashLike: true, color: CASH_COLOR }
      : null;
  }

  /** All rows: every symbol (uncapped) + cash, sorted by value, colored. */
  readonly rows = computed<AllocRow[]>(() => {
    const bySymbol = new Map<string, AllocRow>();
    for (const h of this.filtered()) {
      const value = h.totalValue ?? 0;
      // Cash-sweep positions fold into the Cash wedge, not a symbol slice
      if (value <= 0 || h.cash) continue;
      // Plaid sometimes sends an empty symbol — fall back to the security name
      const sym = (h.symbol && h.symbol.trim()) ? h.symbol : (h.securityName || '?');
      const existing = bySymbol.get(sym);
      if (existing) {
        existing.value += value;
        if (h.quantity != null) existing.qty = (existing.qty ?? 0) + h.quantity;
      } else {
        bySymbol.set(sym, {
          key: sym, label: sym, name: h.securityName ?? '', value,
          qty: h.quantity, cashLike: CASH_EQUIVALENTS.has(sym), color: '',
        });
      }
    }
    const list = [...bySymbol.values()].sort((a, b) => b.value - a.value);
    const cash = this.cashRow();
    if (cash) list.push(cash);
    // Golden-angle hues for symbols; cash keeps its slate color
    let hue = 0;
    for (const row of list) {
      if (row.key === 'CASH') continue;
      row.color = `hsl(${Math.round((hue * 137.508) % 360)}, 62%, 52%)`;
      hue++;
    }
    return list;
  });

  /** Cash + cash-equivalent positions combined. */
  readonly cashAndEq = computed(() =>
    this.rows().reduce((s, r) => s + (r.cashLike ? r.value : 0), 0));

  pct(row: AllocRow): string {
    return this.pctOfTotal(row.value);
  }

  /** Effective per-share price (value / shares); dash for cash / no-share rows. */
  price(row: AllocRow): string {
    if (!row.qty || row.qty <= 0) return '—';
    return this.money(row.value / row.qty);
  }

  pctOfTotal(value: number): string {
    const total = this.grandTotal();
    if (!total) return '—';
    return ((value / total) * 100).toFixed(2) + '%';
  }

  constructor() {
    this.api.accounts().subscribe({
      next: (list) => this.accounts.set(list),
      error: () => this.accounts.set([]),
    });
    this.api.holdings().subscribe({
      next: (list) => {
        this.holdings.set(list);
        this.loadError.set(null);
        // Canvas is inserted by CD after the @if flips — render one macrotask later
        setTimeout(() => this.renderChart());
      },
      error: () => this.loadError.set('Could not load holdings — is the backend running?'),
    });
  }

  private renderChart(): void {
    const canvas = this.allocCanvas?.nativeElement;
    if (!canvas) return;
    const rows = this.rows();
    const data = {
      labels: rows.map((r) => r.label),
      datasets: [{
        data: rows.map((r) => r.value),
        backgroundColor: rows.map((r) => r.color),
        borderWidth: 0,
      }],
    };
    if (this.allocChart) {
      this.allocChart.data = data;
      this.allocChart.update();
      return;
    }
    this.allocChart = new Chart(canvas, {
      type: 'doughnut',
      data,
      options: {
        responsive: true,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (item) => {
                const total = this.grandTotal();
                const value = Number(item.parsed);
                const pct = total ? ((value / total) * 100).toFixed(2) + '%' : '';
                return ` ${item.label}: $${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${pct})`;
              },
            },
          },
        },
      },
    });
  }

  money(value: number | null | undefined): string {
    if (value === null || value === undefined) return '—';
    return value.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  /** Share/unit count: integers stay clean, fractional units keep precision. */
  qty(value: number | null | undefined): string {
    if (value === null || value === undefined) return '—';
    return value.toLocaleString('en-US', { maximumFractionDigits: 8 });
  }

  ngOnDestroy(): void {
    this.allocChart?.destroy();
  }
}