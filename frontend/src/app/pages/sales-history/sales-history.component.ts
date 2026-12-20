import { Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ApiService } from '../../core/api.service';
import { AppTopbarComponent } from '../../core/topbar.component';
import { SaleHistoryRow } from '../../core/models';

interface SaleGroup {
  name: string;
  rows: SaleHistoryRow[];
  proceeds: number;
  realized: number;
}

/** Combined sale ledger: master totals plus per-category areas (gold, silver, options). */
@Component({
  selector: 'app-sales-history',
  imports: [AppTopbarComponent, CommonModule],
  template: `
    <app-topbar />

    <main>
      <h1>Sales history</h1>
      <p class="muted note">
        Every sale across your precious metals and options ledgers — grouped by category
        with subtotals, plus the master total. A tax-ready summary, newest first.
      </p>

      @if (loadError()) { <p class="error">{{ loadError() }}</p> }

      <!-- ============ MASTER TOTALS ============ -->
      <section class="table-card master">
        <h2>All sales — combined</h2>
        <div class="stats">
          <div class="stat">
            <span class="stat-label">Sales</span>
            <span class="stat-value">{{ rows().length }}</span>
          </div>
          <div class="stat">
            <span class="stat-label">Total proceeds</span>
            <span class="stat-value big">{{ money(totalProceeds()) }}</span>
          </div>
          <div class="stat">
            <span class="stat-label">Total realized P&amp;L</span>
            <span class="stat-value big"
                  [class.positive]="totalRealized() >= 0"
                  [class.negative]="totalRealized() < 0">
              {{ signedMoney(totalRealized()) }}
            </span>
          </div>
        </div>
        @if (groups().length > 1) {
          <div class="master-split">
            @for (g of groups(); track g.name) {
              <span class="split-chip">
                {{ g.name }}:
                <strong [class.positive]="g.realized >= 0" [class.negative]="g.realized < 0">
                  {{ signedMoney(g.realized) }}
                </strong>
                <span class="muted">({{ g.rows.length }} sale{{ g.rows.length === 1 ? '' : 's' }})</span>
              </span>
            }
          </div>
        }
      </section>

      <!-- ============ PER-CATEGORY AREAS ============ -->
      @for (g of groups(); track g.name) {
        <section class="table-card">
          <div class="group-head">
            <h2>{{ g.name }}</h2>
            <div class="group-stats">
              <span class="muted small">{{ g.rows.length }} sale{{ g.rows.length === 1 ? '' : 's' }}</span>
              <span class="muted small">proceeds <strong>{{ money(g.proceeds) }}</strong></span>
              <span class="small" [class.positive]="g.realized >= 0" [class.negative]="g.realized < 0">
                realized <strong>{{ signedMoney(g.realized) }}</strong>
              </span>
            </div>
          </div>
          <table>
            <thead>
              <tr>
                <th>Date</th><th>Item</th><th>Description</th>
                <th class="right">Quantity</th>
                <th class="right">Proceeds</th>
                <th class="right">Realized P&amp;L</th>
              </tr>
            </thead>
            <tbody>
              @for (r of g.rows; track $index) {
                <tr>
                  <td class="nowrap">{{ r.date }}</td>
                  <td>{{ r.item }}</td>
                  <td class="muted">{{ r.description || '—' }}</td>
                  <td class="right num">{{ qty(r.quantity) }}{{ r.unit === 'ct' ? ' ct' : (r.unit ? ' ' + r.unit : '') }}</td>
                  <td class="right num">{{ money(r.proceeds) }}</td>
                  <td class="right num"
                      [class.positive]="(r.realizedPL ?? 0) >= 0"
                      [class.negative]="(r.realizedPL ?? 0) < 0">
                    @if (r.realizedPL !== null) {
                      {{ signedMoney(r.realizedPL) }}
                    } @else { — }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </section>
      }

      @if (!groups().length && !loadError()) {
        <section class="table-card">
          <p class="muted small">
            No sales recorded yet. Sales you enter on the Metals and Options pages show up here automatically.
          </p>
        </section>
      }
    </main>
  `,
  styles: `
    :host { display: block; padding: 1rem 1.5rem 3rem; }
    h1 { font-size: 1.3rem; margin: 0 0 0.3rem; }
    h2 { font-size: 0.95rem; margin: 0; }
    .note { font-size: 0.85rem; margin: 0 0 1.25rem; max-width: 48rem; }
    .table-card {
      background: var(--surface); border-radius: 12px; padding: 0.75rem 1.25rem 1rem;
      box-shadow: 0 2px 12px rgb(0 0 0 / 0.06); margin-bottom: 1.25rem;
    }
    .table-card.master { border: 1px solid rgb(var(--accent-rgb) / 0.35); }
    .master h2 { margin-bottom: 0.25rem; }
    .stats { display: flex; gap: 2.5rem; flex-wrap: wrap; padding: 0.5rem 0 0.5rem; }
    .stat { display: flex; flex-direction: column; gap: 0.15rem; }
    .stat-label { font-size: 0.72rem; text-transform: uppercase; color: var(--muted); }
    .stat-value { font-size: 1rem; font-weight: 700; font-variant-numeric: tabular-nums; }
    .stat-value.big { font-size: 1.5rem; }
    .master-split { display: flex; gap: 1.25rem; flex-wrap: wrap; padding: 0.25rem 0 0.5rem; font-size: 0.85rem; }
    .split-chip { display: inline-flex; gap: 0.35rem; align-items: baseline; }
    .group-head {
      display: flex; justify-content: space-between; align-items: baseline;
      gap: 1rem; flex-wrap: wrap; padding: 0.35rem 0 0.5rem;
    }
    .group-stats { display: flex; gap: 1.1rem; flex-wrap: wrap; align-items: baseline; }
    table { width: 100%; border-collapse: collapse; }
    th, td { text-align: left; padding: 0.45rem 0.4rem; border-bottom: 1px solid var(--border); font-size: 0.88rem; }
    th { color: var(--muted); font-size: 0.7rem; text-transform: uppercase; }
    .right { text-align: right; }
    .num { font-variant-numeric: tabular-nums; }
    .muted { color: var(--muted); }
    .small { font-size: 0.82rem; }
    .positive { color: var(--gain); }
    .negative { color: var(--loss); }
    .error { color: var(--danger); }
    .nowrap { white-space: nowrap; }
  `,
})
export class SalesHistoryComponent {
  private readonly api = inject(ApiService);

  readonly rows = signal<SaleHistoryRow[]>([]);
  readonly loadError = signal<string | null>(null);

  /** Groups in first-seen order (metals keep their registration order, options last). */
  readonly groups = computed<SaleGroup[]>(() => {
    const order: string[] = [];
    const byGroup = new Map<string, SaleHistoryRow[]>();
    for (const r of this.rows()) {
      if (!byGroup.has(r.group)) {
        byGroup.set(r.group, []);
        order.push(r.group);
      }
      byGroup.get(r.group)!.push(r);
    }
    // Options area always last
    order.sort((a, b) => (a === 'Options' ? 1 : 0) - (b === 'Options' ? 1 : 0));
    return order.map((name) => {
      const list = byGroup.get(name)!;
      return {
        name,
        rows: list,
        proceeds: list.reduce((s, r) => s + (r.proceeds ?? 0), 0),
        realized: list.reduce((s, r) => s + (r.realizedPL ?? 0), 0),
      };
    });
  });

  readonly totalProceeds = computed(() =>
    this.rows().reduce((s, r) => s + (r.proceeds ?? 0), 0));
  readonly totalRealized = computed(() =>
    this.rows().reduce((s, r) => s + (r.realizedPL ?? 0), 0));

  constructor() {
    this.api.salesHistory().subscribe({
      next: (rows) => {
        this.rows.set(rows);
        this.loadError.set(null);
      },
      error: () => this.loadError.set('Could not load sales history — is the backend running?'),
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