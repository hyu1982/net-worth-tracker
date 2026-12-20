import { Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ApiService } from '../../core/api.service';
import { AppTopbarComponent } from '../../core/topbar.component';
import { RangeChipsComponent } from '../../core/range-chips.component';
import { NotificationService } from '../../core/notification.service';
import { SaleView } from '../../core/models';

/**
 * Realized gain/loss — recorded sales matched against purchase lots
 * FIFO (default) or LIFO. Sales never mutate purchase history; they record
 * which lots they consumed, so the investments page keeps showing accurate
 * purchase details with consumed shares marked.
 */
@Component({
  selector: 'app-realized',
  imports: [AppTopbarComponent, CommonModule, RangeChipsComponent],
  template: `
    <app-topbar />

    <main>
      <h1>Realized gain / loss</h1>
      <p class="muted note">
        Every sale you record (Investments page → expand a position → “+ Record sale”) posts here.
        Shares are matched against your purchase lots <strong>FIFO</strong> (oldest first, the default)
        or <strong>LIFO</strong> (newest first) — purchase history stays intact, and deleting a sale
        releases its lots again.
      </p>

      <section class="toolbar">
        <app-range-chips #rangeChips (range)="onRangeChips($event)" />
        @if (range()) {
          <button class="chip clear" (click)="clearRange()">✕ Clear range</button>
        }
        <button class="ghost" (click)="load()">Refresh</button>
      </section>

      @if (loadError()) { <p class="error">{{ loadError() }}</p> }

      @if (sales().length) {
        <section class="stats">
          <div class="stat">
            <span class="stat-label">Sales</span>
            <span class="stat-value">{{ sales().length }}</span>
          </div>
          <div class="stat">
            <span class="stat-label">Proceeds</span>
            <span class="stat-value">{{ money(totals().proceeds) }}</span>
          </div>
          <div class="stat">
            <span class="stat-label">Cost basis (matched)</span>
            <span class="stat-value">{{ money(totals().cost) }}</span>
          </div>
          <div class="stat">
            <span class="stat-label">Realized P&amp;L</span>
            <span class="stat-value"
                  [class.positive]="totals().pl >= 0"
                  [class.negative]="totals().pl < 0">{{ signedMoney(totals().pl) }}</span>
          </div>
          @if (totals().unknownCount) {
            <div class="stat">
              <span class="stat-label">Cost unknown</span>
              <span class="stat-value">{{ totals().unknownCount }} sale{{ totals().unknownCount === 1 ? '' : 's' }}</span>
            </div>
          }
        </section>

        @for (g of groups(); track g.name) {
          <section class="table-card">
            <div class="group-head">
              <h2>{{ g.name }}</h2>
              <span class="muted small">
                {{ g.sales.length }} sale{{ g.sales.length === 1 ? '' : 's' }} ·
                realized
                <strong [class.positive]="g.pl >= 0" [class.negative]="g.pl < 0">{{ signedMoney(g.pl) }}</strong>
              </span>
            </div>
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Symbol</th>
                  <th>Account</th>
                  <th class="right">Qty</th>
                  <th class="right">Price</th>
                  <th class="right">Proceeds</th>
                  <th class="right">Cost basis</th>
                  <th class="right">Realized</th>
                  <th>Method</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                @for (s of g.sales; track s.id) {
                  <tr>
                    <td class="nowrap">{{ s.saleDate }}</td>
                    <td class="symbol">{{ s.symbol || '—' }}</td>
                    <td class="muted">{{ s.accountName || '—' }}</td>
                    <td class="right num">{{ qty(s.quantity) }}</td>
                    <td class="right num">{{ money(s.pricePerShare) }}</td>
                    <td class="right num">{{ money(s.proceeds) }}</td>
                    <td class="right num">
                      {{ money(s.costBasis) }}
                      @if (s.costBasis === null) {
                        <span class="muted small-note" title="No priced purchase lots matched — add the purchase dates/prices on the Investments page">est.</span>
                      }
                    </td>
                    <td class="right num"
                        [class.positive]="(s.realizedPL ?? 0) >= 0"
                        [class.negative]="(s.realizedPL ?? 0) < 0">
                      @if (s.realizedPL !== null) { {{ signedMoney(s.realizedPL) }} } @else { — }
                    </td>
                    <td><span class="method-badge">{{ s.method }}</span></td>
                    <td class="right">
                      <button class="icon-btn danger" title="Delete this sale (releases its lots)"
                              (click)="removeSale(s)">✕</button>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </section>
        }
      } @else if (!loadError()) {
        <section class="table-card empty">
          <h2>No sales recorded{{ range() ? ' in this range' : '' }}</h2>
          <p class="muted">
            Go to the Investments page, expand a position, and use “+ Record sale” —
            shares are matched against your purchase lots FIFO/LIFO and the realized
            gain or loss lands here, grouped by account type.
          </p>
        </section>
      }
    </main>
  `,
  styles: `
    :host { display: block; padding: 1rem 1.5rem 3rem; }
    h1 { font-size: 1.3rem; margin: 0 0 0.3rem; }
    h2 { font-size: 1rem; margin: 0; }
    .note { font-size: 0.85rem; margin: 0 0 1rem; max-width: 48rem; }
    .toolbar { display: flex; align-items: center; gap: 0.75rem; flex-wrap: wrap; margin-bottom: 1.25rem; }
    .stats { display: flex; gap: 1rem; flex-wrap: wrap; margin-bottom: 1.25rem; }
    .stat {
      background: var(--surface); border-radius: 12px; padding: 0.75rem 1.1rem;
      box-shadow: 0 2px 12px rgb(0 0 0 / 0.06); min-width: 8.5rem;
      display: flex; flex-direction: column; gap: 0.2rem;
    }
    .stat-label { font-size: 0.72rem; text-transform: uppercase; color: var(--muted); }
    .stat-value { font-size: 1.15rem; font-weight: 700; font-variant-numeric: tabular-nums; }
    .table-card {
      background: var(--surface); border-radius: 12px; padding: 1rem 1.25rem 1.25rem;
      box-shadow: 0 2px 12px rgb(0 0 0 / 0.06); margin-bottom: 1.25rem;
    }
    .group-head { display: flex; justify-content: space-between; align-items: baseline; gap: 1rem; flex-wrap: wrap; margin-bottom: 0.5rem; }
    table { width: 100%; border-collapse: collapse; }
    /* Desktop: fixed shared column geometry across the per-group sale tables
       so columns line up; Account absorbs slack; tables span the full content
       width (2026-12-20: pixel cap removed). */
    @media (min-width: 900px) {
      .table-card > table { table-layout: fixed; }
      .table-card > table td:nth-child(3) {
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      }
      .table-card > table th:nth-child(1) { width: 7rem; }    /* Date */
      .table-card > table th:nth-child(2) { width: 8rem; }    /* Symbol */
      .table-card > table th:nth-child(4) { width: 6.5rem; }  /* Qty */
      .table-card > table th:nth-child(5) { width: 7.5rem; }  /* Price */
      .table-card > table th:nth-child(6) { width: 8.5rem; }  /* Proceeds */
      .table-card > table th:nth-child(7) { width: 8.5rem; }  /* Cost basis */
      .table-card > table th:nth-child(8) { width: 8.5rem; }  /* Realized */
      .table-card > table th:nth-child(9) { width: 6.5rem; }  /* Method */
      .table-card > table th:nth-child(10) { width: 3rem; }   /* actions */
    }
    th, td { text-align: left; padding: 0.45rem 0.4rem; border-bottom: 1px solid var(--border); font-size: 0.88rem; }
    th { color: var(--muted); font-size: 0.72rem; text-transform: uppercase; }
    .right { text-align: right; }
    .num { font-variant-numeric: tabular-nums; }
    .nowrap { white-space: nowrap; }
    .symbol { font-weight: 700; }
    .muted { color: var(--muted); }
    .small { font-size: 0.78rem; }
    .small-note { font-size: 0.72rem; }
    .error { color: var(--danger); }
    .positive { color: var(--gain); }
    .negative { color: var(--loss); }
    .method-badge {
      font-size: 0.68rem; border-radius: 999px; padding: 0.1rem 0.5rem; font-weight: 700;
      background: rgb(var(--accent-rgb) / 0.12); color: var(--accent);
    }
    .icon-btn { background: none; border: none; cursor: pointer; color: var(--muted); font-size: 0.9rem; padding: 0.1rem 0.35rem; }
    .icon-btn.danger:hover { color: var(--danger); }
    button.ghost, .chip.clear {
      padding: 0.35rem 0.8rem; border: 1px solid var(--border); border-radius: 8px;
      background: none; color: var(--muted); cursor: pointer; font-size: 0.85rem;
    }
    .chip.clear { border-color: var(--danger); color: var(--danger); border-radius: 999px; }
  `,
})
export class RealizedComponent {
  private readonly api = inject(ApiService);
  private readonly notifications = inject(NotificationService);

  readonly sales = signal<SaleView[]>([]);
  readonly range = signal<{ from: string; to: string } | null>(null);
  readonly loadError = signal<string | null>(null);

  constructor() {
    this.load();
  }

  load(): void {
    const r = this.range();
    this.api.sales(r?.from, r?.to).subscribe({
      next: (list) => {
        this.sales.set(list);
        this.loadError.set(null);
      },
      error: () => this.loadError.set('Could not load sales — is the backend running?'),
    });
  }

  onRangeChips(r: { from: string; to: string }): void {
    this.range.set(r);
    this.load();
  }

  clearRange(): void {
    this.range.set(null);
    this.load();
  }

  readonly totals = computed(() => {
    let proceeds = 0, cost = 0, pl = 0, unknownCount = 0;
    for (const s of this.sales()) {
      proceeds += s.proceeds ?? 0;
      if (s.costBasis !== null) cost += s.costBasis;
      if (s.realizedPL !== null) pl += s.realizedPL;
      else unknownCount++;
    }
    return { proceeds, cost, pl, unknownCount };
  });

  /** Sales grouped by investment account category (Brokerage, Roth IRA, …). */
  readonly groups = computed(() => {
    const byCategory = new Map<string, SaleView[]>();
    for (const s of this.sales()) {
      const key = s.accountCategory && s.accountCategory.trim()
        ? s.accountCategory.trim()
        : (s.accountName ?? 'Other');
      const list = byCategory.get(key) ?? [];
      list.push(s);
      byCategory.set(key, list);
    }
    return Array.from(byCategory.entries())
      .map(([name, sales]) => ({
        name,
        sales,
        pl: sales.reduce((a, s) => a + (s.realizedPL ?? 0), 0),
      }))
      .sort((a, b) => b.pl - a.pl);
  });

  async removeSale(s: SaleView): Promise<void> {
    const ok = await this.notifications.confirm(
      `Delete the ${this.qty(s.quantity)} share sale of ${s.symbol || 'this position'} on ${s.saleDate}? ` +
      `Its lot allocations are released (the shares become available for future sales again).`,
      { confirmLabel: 'Delete', cancelLabel: 'Keep' });
    if (!ok) return;
    this.api.deleteSale(s.id).subscribe({
      next: () => {
        this.notifications.success('Sale deleted');
        this.load();
      },
      error: () => this.notifications.error('Could not delete the sale.'),
    });
  }

  qty(v: number | null | undefined): string {
    if (v === null || v === undefined) return '—';
    return v.toLocaleString('en-US', { maximumFractionDigits: 6 });
  }

  money(v: number | null | undefined): string {
    if (v === null || v === undefined) return '—';
    return v.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
  }

  signedMoney(v: number | null | undefined): string {
    if (v === null || v === undefined) return '—';
    const sign = v > 0 ? '+' : '';
    return sign + this.money(v);
  }
}