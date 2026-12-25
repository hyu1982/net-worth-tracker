import { Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ApiService } from '../../core/api.service';
import { AppTopbarComponent } from '../../core/topbar.component';
import { RangeChipsComponent } from '../../core/range-chips.component';
import { AccountView, HoldingView } from '../../core/models';

interface SymbolAgg {
  symbol: string;
  name: string | null;
  quantity: number;
  costBasis: number;
  value: number;
  /** Today's P&L in dollars (sum of the position's daily changes). */
  dayPL: number;
  pl: number;
  plPct: number | null;
}

interface CategoryGroup {
  category: string;
  costBasis: number;
  value: number;
  /** Today's P&L in dollars for the whole group. */
  dayPL: number;
  pl: number;
  plPct: number | null;
  rows: SymbolAgg[];
}

/** Unrealized gain/loss grouped by investment account category, per symbol. */
@Component({
  selector: 'app-unrealized',
  imports: [AppTopbarComponent, CommonModule, RangeChipsComponent],
  template: `
    <app-topbar />

    <main>
      <h1>Unrealized gain / loss</h1>
      <p class="muted note">
        Current market value minus cost basis, aggregated per symbol across all your accounts.
        Cost basis comes from your purchase lots / imported cost data.
      </p>

      <section class="toolbar">
        <app-range-chips (range)="onRangeChips($event)" />
        @if (rangePerf(); as rp) {
          <button class="chip clear" (click)="clearRange()">✕ Clear range</button>
        }
      </section>

      @if (rangePerf(); as rp) {
        <section class="table-card summary">
          <div class="stats">
            <div class="stat">
              <span class="stat-label">Position change {{ rp.from }} → {{ rp.to }}</span>
              <span class="stat-value big"
                    [class.positive]="rp.change >= 0"
                    [class.negative]="rp.change < 0">
                {{ signedMoney(rp.change) }}
                ({{ rp.pct >= 0 ? '+' : '' }}{{ rp.pct.toFixed(2) }}%)
              </span>
            </div>
          </div>
          <p class="muted small-note">How much your positions moved in value over the selected range (cost basis unchanged).</p>
        </section>
      }

      <section class="table-card summary">
        <div class="stats">
          <div class="stat">
            <span class="stat-label">Total cost basis</span>
            <span class="stat-value">{{ money(totals().costBasis) }}</span>
          </div>
          <div class="stat">
            <span class="stat-label">Market value</span>
            <span class="stat-value">{{ money(totals().value) }}</span>
          </div>
          <div class="stat">
            <span class="stat-label">Unrealized P&amp;L</span>
            <span class="stat-value big"
                  [class.positive]="totals().pl >= 0"
                  [class.negative]="totals().pl < 0">
              {{ signedMoney(totals().pl) }}
              @if (totals().pct !== null) {
                ({{ totals().pct! >= 0 ? '+' : '' }}{{ totals().pct!.toFixed(2) }}%)
              }
            </span>
          </div>
        </div>
      </section>

      @if (!groups().length) {
        <section class="table-card"><p class="muted small">No positions yet.</p></section>
      }

      @for (g of groups(); track g.category) {
        <section class="table-card group-card">
          <div class="group-head">
            <h2>{{ g.category }}</h2>
            <div class="group-stats">
              <span class="muted small">cost {{ money(g.costBasis) }}</span>
              <span class="muted small">value {{ money(g.value) }}</span>
              <span class="muted small day-stat"
                    [class.positive]="g.dayPL >= 0"
                    [class.negative]="g.dayPL < 0">day {{ signedMoney(g.dayPL) }}</span>
              <span class="group-pl"
                    [class.positive]="g.pl >= 0"
                    [class.negative]="g.pl < 0">
                {{ signedMoney(g.pl) }}
                @if (g.plPct !== null) { ({{ g.plPct >= 0 ? '+' : '' }}{{ g.plPct.toFixed(2) }}%) }
              </span>
            </div>
          </div>
          <table>
            <thead>
              <tr>
                <th>Symbol</th><th>Name</th>
                <th class="right">Qty</th>
                <th class="right">Cost basis</th>
                <th class="right">Value</th>
                <th class="right">Day P&amp;L</th>
                <th class="right">Unrealized P&amp;L</th>
                <th class="right">%</th>
              </tr>
            </thead>
            <tbody>
              @for (r of g.rows; track r.symbol) {
                <tr>
                  <td class="symbol">{{ r.symbol }}</td>
                  <td>{{ r.name || '—' }}</td>
                  <td class="right num">{{ qty(r.quantity) }}</td>
                  <td class="right num">{{ money(r.costBasis) }}</td>
                  <td class="right num">{{ money(r.value) }}</td>
                  <td class="right num"
                      [class.positive]="r.dayPL >= 0"
                      [class.negative]="r.dayPL < 0">
                    {{ signedMoney(r.dayPL) }}
                  </td>
                  <td class="right num"
                      [class.positive]="r.pl >= 0"
                      [class.negative]="r.pl < 0">
                    {{ signedMoney(r.pl) }}
                  </td>
                  <td class="right num"
                      [class.positive]="(r.plPct ?? 0) >= 0"
                      [class.negative]="(r.plPct ?? 0) < 0">
                    @if (r.plPct !== null) {
                      {{ r.plPct >= 0 ? '+' : '' }}{{ r.plPct.toFixed(2) }}%
                    } @else { — }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </section>
      }

      @if (groups().length) {
        <p class="muted small-note">Prices as of the last daily refresh — press “↻ Update prices” on the Investments overview for fresh data.</p>
      }
    </main>
  `,
  styles: `
    :host { display: block; padding: 1rem 1.5rem 3rem; }
    h1 { font-size: 1.3rem; margin: 0 0 0.3rem; }
    .note { font-size: 0.85rem; margin: 0 0 1.25rem; max-width: 48rem; }
    .table-card {
      background: var(--surface); border-radius: 12px; padding: 0.75rem 1.25rem 1rem;
      box-shadow: 0 2px 12px rgb(0 0 0 / 0.06); margin-bottom: 1.25rem;
    }
    .toolbar { display: flex; align-items: center; gap: 0.6rem; flex-wrap: wrap; margin-bottom: 1rem; }
    .chip {
      padding: 0.3rem 0.7rem; border: 1px solid var(--border); border-radius: 999px;
      background: var(--surface); color: var(--muted); font-size: 0.78rem; cursor: pointer;
    }
    .chip.clear { color: var(--danger); border-color: var(--danger); }
    .table-card.summary { margin-bottom: 1rem; }
    .group-card { margin-bottom: 1rem; }
    .group-head {
      display: flex; justify-content: space-between; align-items: baseline;
      gap: 1rem; flex-wrap: wrap; padding: 0.35rem 0 0.5rem;
    }
    .group-head h2 { font-size: 0.95rem; margin: 0; }
    .group-stats { display: flex; align-items: baseline; gap: 1rem; flex-wrap: wrap; }
    .group-pl { font-weight: 700; font-variant-numeric: tabular-nums; }
    .stats { display: flex; gap: 2.5rem; flex-wrap: wrap; padding: 0.5rem 0 0.75rem; }
    .stat { display: flex; flex-direction: column; gap: 0.15rem; }
    .stat-label { font-size: 0.72rem; text-transform: uppercase; color: var(--muted); }
    .stat-value { font-size: 1rem; font-weight: 700; font-variant-numeric: tabular-nums; }
    .stat-value.big { font-size: 1.35rem; }
    table { width: 100%; border-collapse: collapse; }
    /* Desktop: fixed shared column geometry across the per-category tables
       so columns line up; Name absorbs slack; tables span the full content
       width (2026-12-20: pixel cap removed). */
    @media (min-width: 900px) {
      .group-card > table { table-layout: fixed; }
      .group-card > table td:nth-child(2) {
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      }
      .group-card > table th:nth-child(1) { width: 8rem; }    /* Symbol */
      .group-card > table th:nth-child(3) { width: 6.5rem; }  /* Qty */
      .group-card > table th:nth-child(4) { width: 8rem; }    /* Cost basis */
      .group-card > table th:nth-child(5) { width: 8.5rem; }  /* Value */
      .group-card > table th:nth-child(6) { width: 7.5rem; }  /* Day P&L */
      .group-card > table th:nth-child(7) { width: 9rem; }    /* Unrealized P&L */
      .group-card > table th:nth-child(8) { width: 6rem; }    /* % */
    }
    th, td { text-align: left; padding: 0.5rem 0.4rem; border-bottom: 1px solid var(--border); font-size: 0.9rem; }
    th { color: var(--muted); font-size: 0.72rem; text-transform: uppercase; }
    .right { text-align: right; }
    .num { font-variant-numeric: tabular-nums; }
    .symbol { font-weight: 700; }
    .muted { color: var(--muted); }
    .small-note { font-size: 0.78rem; }
    .positive { color: var(--gain); }
    .negative { color: var(--loss); }
    .error { color: var(--danger); }
  `,
})
export class UnrealizedComponent {
  private readonly api = inject(ApiService);

  readonly holdings = signal<HoldingView[]>([]);
  readonly loadError = signal<string | null>(null);
  private readonly accounts = signal<AccountView[]>([]);

  /** True for standalone crypto-exchange accounts (they live on the Crypto page). */
  private isCryptoAccount(a: { subtype?: string | null; investmentCategory?: string | null }): boolean {
    return a.subtype === 'crypto exchange' || a.investmentCategory === 'Crypto';
  }
  readonly rangePerf = signal<{ from: string; to: string; change: number; pct: number } | null>(null);

  onRangeChips(r: { from: string; to: string }): void {
    this.api.holdingPerformance(r.from, r.to).subscribe({
      next: (rows) => {
        let startValue = 0;
        let change = 0;
        for (const row of rows) {
          if (row.startPrice !== null && row.quantity !== null) {
            startValue += row.startPrice * row.quantity;
          }
          change += row.positionChange ?? 0;
        }
        this.rangePerf.set({
          from: r.from,
          to: r.to,
          change,
          pct: startValue > 0 ? (change / startValue) * 100 : 0,
        });
      },
      error: () => this.rangePerf.set(null),
    });
  }

  clearRange(): void {
    this.rangePerf.set(null);
  }

  /** Positions aggregated per symbol WITHIN each account category. */
  readonly groups = computed<CategoryGroup[]>(() => {
    // category -> symbol -> agg
    const byCategory = new Map<string, Map<string, SymbolAgg>>();
    for (const h of this.holdings()) {
      const category = h.accountCategory && h.accountCategory.trim()
        ? h.accountCategory
        : (h.accountName ?? 'Other');
      const key = h.symbol || h.securityName || '—';
      let bySymbol = byCategory.get(category);
      if (!bySymbol) {
        bySymbol = new Map();
        byCategory.set(category, bySymbol);
      }
      let agg = bySymbol.get(key);
      if (!agg) {
        agg = { symbol: key, name: h.securityName, quantity: 0, costBasis: 0, value: 0, dayPL: 0, pl: 0, plPct: null };
        bySymbol.set(key, agg);
      }
      agg.quantity += h.quantity ?? 0;
      agg.costBasis += h.costBasis ?? 0;
      agg.value += h.totalValue ?? 0;
      // Position-level dollars: per-share daily change × shares held
      agg.dayPL += (h.dailyChange ?? 0) * (h.quantity ?? 0);
      agg.pl += h.totalPL ?? 0;
    }
    const out: CategoryGroup[] = [];
    for (const [category, bySymbol] of byCategory) {
      const rows = [...bySymbol.values()];
      for (const a of rows) {
        a.plPct = a.costBasis > 0 ? (a.pl / a.costBasis) * 100 : null;
      }
      rows.sort((a, b) => b.value - a.value);
      const costBasis = rows.reduce((s, r) => s + r.costBasis, 0);
      const value = rows.reduce((s, r) => s + r.value, 0);
      const dayPL = rows.reduce((s, r) => s + r.dayPL, 0);
      const pl = value - costBasis;
      out.push({ category, costBasis, value, dayPL, pl, plPct: costBasis > 0 ? (pl / costBasis) * 100 : null, rows });
    }
    return out.sort((a, b) => b.value - a.value);
  });

  readonly totals = computed(() => {
    let costBasis = 0;
    let value = 0;
    for (const g of this.groups()) {
      costBasis += g.costBasis;
      value += g.value;
    }
    const pl = value - costBasis;
    return { costBasis, value, pl, pct: costBasis > 0 ? (pl / costBasis) * 100 : null };
  });

  constructor() {
    // Accounts load FIRST so the crypto filter can run (same pattern as the
    // Investments overview): crypto-exchange positions belong on the Crypto
    // page, not here — user decision 2026-12-24. The range chips already
    // exclude crypto backend-side (HoldingService.performance).
    this.api.accountsAll().subscribe({
      next: (list) => {
        this.accounts.set(list);
        this.loadHoldings();
      },
      // If the account list fails, still show positions (unfiltered would be
      // wrong — show none rather than leak crypto): load nothing on error.
      error: () => this.loadError.set('Could not load accounts.'),
    });
  }

  private loadHoldings(): void {
    const cryptoIds = new Set(
      this.accounts().filter((a) => this.isCryptoAccount(a)).map((a) => a.id),
    );
    this.api.holdings().subscribe({
      next: (list) => {
        this.holdings.set(cryptoIds.size ? list.filter((h) => !cryptoIds.has(h.accountId)) : list);
        this.loadError.set(null);
      },
      error: () => this.loadError.set('Could not load positions.'),
    });
  }

  money(value: number | null | undefined): string {
    if (value === null || value === undefined) return '—';
    return value.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
  }

  signedMoney(value: number | null | undefined): string {
    if (value === null || value === undefined) return '—';
    return (value >= 0 ? '+' : '−') + this.money(Math.abs(value));
  }

  qty(value: number | null | undefined): string {
    if (value === null || value === undefined) return '—';
    return value.toLocaleString('en-US', { maximumFractionDigits: 4 });
  }
}