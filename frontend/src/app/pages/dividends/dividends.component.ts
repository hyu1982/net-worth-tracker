import { Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../../core/api.service';
import { AppTopbarComponent } from '../../core/topbar.component';
import { RangeChipsComponent } from '../../core/range-chips.component';
import { DividendIncomeReport } from '../../core/models';

/** Dividend income over a user-selected date range (defaults to year-to-date). */
@Component({
  selector: 'app-dividends',
  imports: [AppTopbarComponent, CommonModule, FormsModule, RangeChipsComponent],
  template: `
    <app-topbar />

    <main>
      <h1>Dividend income</h1>
      <p class="muted note">
        Estimated dividend income across all your positions, based on current share counts.
      </p>

      @if (loadError()) { <p class="error">{{ loadError() }}</p> }

      <section class="toolbar">
        <label>From <input type="date" [ngModel]="from()" (ngModelChange)="from.set($event)" (change)="load()" /></label>
        <label>To <input type="date" [ngModel]="to()" (ngModelChange)="to.set($event)" (change)="load()" /></label>
        <app-range-chips (range)="onRangeChips($event)" />
      </section>

      @if (report(); as r) {
        <section class="table-card summary">
          <div class="stats">
            <div class="stat">
              <span class="stat-label">Total income — {{ fmtDayFull(r.from) }} → {{ fmtDayFull(r.to) }}</span>
              <span class="stat-value big">{{ money(r.totalEstimatedIncome) }}</span>
            </div>
            <div class="stat">
              <span class="stat-label">Account types</span>
              <span class="stat-value">{{ r.groups.length }}</span>
            </div>
          </div>
        </section>

        @if (!r.groups.length) {
          <section class="table-card">
            <p class="muted small">No dividend payments in the selected range.</p>
          </section>
        }

        @if (accountTotals().length) {
          <section class="table-card">
            <div class="group-head">
              <h2>By account</h2>
              <span class="group-total">{{ money(r.totalEstimatedIncome) }}</span>
            </div>
            <table>
              <thead>
                <tr><th>Account</th><th class="right">Est. income</th><th class="right">Share</th></tr>
              </thead>
              <tbody>
                @for (a of accountTotals(); track a.name) {
                  <tr>
                    <td>{{ a.name }}</td>
                    <td class="right num">{{ money(a.total) }}</td>
                    <td class="right num muted">{{ share(a.total) }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </section>
        }

        @for (g of r.groups; track g.category) {
          <section class="table-card group-card">
            <div class="group-head">
              <h2>{{ g.category }}</h2>
              <span class="group-total">{{ money(g.totalIncome) }}</span>
            </div>
            <table>
              <thead>
                <tr>
                  <th>Ex-date</th><th>Account</th><th>Symbol</th><th>Name</th>
                  <th class="right">Qty</th><th class="right">Per share</th><th class="right">Est. income</th>
                </tr>
              </thead>
              <tbody>
                @for (row of g.rows; track row.accountName + row.symbol + row.exDate) {
                  <tr>
                    <td class="nowrap">{{ fmtDayFull(row.exDate) }}</td>
                    <td>{{ row.accountName }}</td>
                    <td class="symbol">{{ row.symbol }}</td>
                    <td>{{ row.securityName }}</td>
                    <td class="right num">{{ qty(row.quantity) }}</td>
                    <td class="right num">{{ money(row.amountPerShare) }}</td>
                    <td class="right num">{{ money(row.estimatedIncome) }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </section>
        }
      }
    </main>
  `,
  styles: `
    :host { display: block; padding: 1rem 1.5rem 3rem; }
    h1 { font-size: 1.3rem; margin: 0 0 0.3rem; }
    .note { font-size: 0.85rem; margin: 0 0 1.25rem; }
    .toolbar { display: flex; align-items: center; gap: 0.75rem; flex-wrap: wrap; margin-bottom: 1rem; }
    .toolbar label { display: flex; align-items: center; gap: 0.4rem; font-size: 0.85rem; color: var(--muted); }
    .toolbar input {
      padding: 0.4rem 0.6rem; border: 1px solid var(--border); border-radius: 8px;
      font-size: 0.9rem; background: var(--surface);
    }
    .chip {
      padding: 0.35rem 0.8rem; border: 1px solid var(--border); border-radius: 999px;
      background: var(--surface); color: var(--muted); font-size: 0.8rem; cursor: pointer;
    }
    .chip:hover { border-color: var(--accent); color: var(--accent); }
    .table-card {
      background: var(--surface); border-radius: 12px; padding: 0.75rem 1.25rem 1rem;
      box-shadow: 0 2px 12px rgb(0 0 0 / 0.06); margin-bottom: 1.25rem;
    }
    .table-card.summary { margin-bottom: 1rem; }
    .group-card { margin-bottom: 1rem; }
    .group-head {
      display: flex; justify-content: space-between; align-items: baseline;
      gap: 1rem; padding: 0.35rem 0 0.5rem;
    }
    .group-head h2 { font-size: 0.95rem; margin: 0; }
    .group-total { font-weight: 700; font-variant-numeric: tabular-nums; font-size: 1.05rem; }
    .stats { display: flex; gap: 2.5rem; flex-wrap: wrap; padding: 0.5rem 0 0.75rem; }
    .stat { display: flex; flex-direction: column; gap: 0.15rem; }
    .stat-label { font-size: 0.72rem; text-transform: uppercase; color: var(--muted); }
    .stat-value { font-size: 1rem; font-weight: 700; font-variant-numeric: tabular-nums; }
    .stat-value.big { font-size: 1.4rem; }
    table { width: 100%; border-collapse: collapse; }
    /* Desktop: fixed shared column geometry (detail tables per category and
       the By-account summary) so columns line up; Name/Account absorb slack;
       tables span the full content width (2026-12-20: pixel caps removed). */
    @media (min-width: 900px) {
      .group-card > table { table-layout: fixed; }
      .group-card > table td:nth-child(1),
      .group-card > table td:nth-child(2),
      .group-card > table td:nth-child(4),
      .table-card:not(.group-card) > table td:nth-child(1) {
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      }
      /* Ex-date renders "12/11/2026 Fri" — 7rem overflowed into Account;
         Account got room for long institution names (ellipsis, never wrap) */
      .group-card > table th:nth-child(1) { width: 9rem; }    /* Ex-date */
      .group-card > table th:nth-child(2) { width: 16rem; }   /* Account */
      .group-card > table th:nth-child(3) { width: 6.5rem; }  /* Symbol */
      .group-card > table th:nth-child(5) { width: 6rem; }    /* Qty */
      .group-card > table th:nth-child(6) { width: 7rem; }    /* Per share */
      .group-card > table th:nth-child(7) { width: 9rem; }    /* Est. income */
      .table-card:not(.group-card) > table { table-layout: fixed; }
      .table-card:not(.group-card) > table th:nth-child(2) { width: 9rem; }  /* Est. income */
      .table-card:not(.group-card) > table th:nth-child(3) { width: 7rem; }  /* Share */
    }
    th, td { text-align: left; padding: 0.5rem 0.4rem; border-bottom: 1px solid var(--border); font-size: 0.9rem; }
    th { color: var(--muted); font-size: 0.72rem; text-transform: uppercase; }
    .right { text-align: right; }
    .num { font-variant-numeric: tabular-nums; }
    .symbol { font-weight: 700; }
    .muted { color: var(--muted); }
    .small { font-size: 0.82rem; }
    .nowrap { white-space: nowrap; }
    .error { color: var(--danger); }
  `,
})
export class DividendsComponent {
  private readonly api = inject(ApiService);

  readonly report = signal<DividendIncomeReport | null>(null);
  readonly loadError = signal<string | null>(null);

  readonly from = signal(`${new Date().getFullYear()}-01-01`);
  readonly to = signal(this.iso(new Date()));

  /** Per-account income totals (rows carry the account name), largest first. */
  readonly accountTotals = computed(() => {
    const r = this.report();
    if (!r) return [];
    const byAccount = new Map<string, number>();
    for (const g of r.groups) {
      for (const row of g.rows) {
        const name = row.accountName ?? 'Unknown';
        byAccount.set(name, (byAccount.get(name) ?? 0) + (row.estimatedIncome ?? 0));
      }
    }
    return [...byAccount.entries()]
      .map(([name, total]) => ({ name, total }))
      .sort((a, b) => b.total - a.total);
  });

  constructor() {
    this.load();
  }

  load(): void {
    this.api.dividendIncome(this.from(), this.to()).subscribe({
      next: (r) => {
        this.report.set(r);
        this.loadError.set(null);
      },
      error: () => this.loadError.set('Could not load dividend income.'),
    });
  }

  onRangeChips(r: { from: string; to: string }): void {
    this.from.set(r.from);
    this.to.set(r.to);
    this.load();
  }

  /** "12/11/2026 Fri" — zero-padded US date, day of week appended. */
  fmtDayFull(iso: string): string {
    const d = new Date(iso + 'T00:00:00');
    if (Number.isNaN(d.getTime())) return iso;
    const numeric = d.toLocaleDateString('en-US',
      { year: 'numeric', month: '2-digit', day: '2-digit' });
    const dow = d.toLocaleDateString('en-US', { weekday: 'short' });
    return numeric + ' ' + dow;
  }

  /** Account income as a share of the grand total. */
  share(value: number): string {
    const r = this.report();
    const total = r?.totalEstimatedIncome ?? 0;
    if (!total) return '—';
    return ((value / total) * 100).toFixed(2) + '%';
  }

  private iso(d: Date): string {
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${m}-${day}`;
  }

  money(value: number | null | undefined): string {
    if (value === null || value === undefined) return '—';
    return value.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
  }

  qty(value: number | null | undefined): string {
    if (value === null || value === undefined) return '—';
    return value.toLocaleString('en-US', { maximumFractionDigits: 4 });
  }
}