import { Component, inject, signal, viewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { AppTopbarComponent } from '../../core/topbar.component';
import { RangeChipsComponent } from '../../core/range-chips.component';
import { HoldingView, PerformanceDailyPoint, PerformanceDailyReport } from '../../core/models';

const PAGE_SIZE = 250;

/**
 * Daily breakdown: the growth-chart series as a plain table — every day's
 * value, change, flows, and contribution-adjusted value. No graph.
 */
@Component({
  selector: 'app-breakdown',
  imports: [AppTopbarComponent, CommonModule, FormsModule, RangeChipsComponent],
  template: `
    <app-topbar />

    <main>
      <h1>{{ pageTitle() }}</h1>
      <p class="muted note">
        @if (asset === 'investments') {
          The investment portfolios' value every day as plain numbers — day-over-day
          change, deposits/withdrawals, and the value without contributions.
        } @else {
          Every trading day as plain numbers — day-over-day change and total value.
        }
      </p>

      @if (asset === 'investments' && accountOptions().length > 1) {
        <section class="chips portfolio-chips">
          <button class="chip pick" [class.active]="selectedId() === null"
                  (click)="select(null)">All portfolios</button>
          @for (a of accountOptions(); track a.id) {
            <button class="chip pick" [class.active]="selectedId() === a.id"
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
      @if (asset !== 'investments' && symbolOptions().length > 1) {
        <section class="chips">
          <button class="chip pick" [class.active]="selectedSymbol() === null"
                  (click)="selectSymbol(null)">All</button>
          @for (s of symbolOptions(); track s) {
            <button class="chip pick" [class.active]="selectedSymbol() === s"
                    (click)="selectSymbol(s)">{{ s }}</button>
          }
        </section>
      }

      <section class="table-card">
        <div class="controls">
          <app-range-chips #rangeChips (range)="onRange($event)" />
          <label>From <input type="date" [ngModel]="from()" (ngModelChange)="onManualDate()" /></label>
          <label>To <input type="date" [ngModel]="to()" (ngModelChange)="onManualDate()" /></label>
          <button class="chip refresh" (click)="load()" [disabled]="busy()">
            {{ busy() ? 'Loading…' : 'Show' }}
          </button>
          @if (error()) { <span class="err">{{ error() }}</span> }
        </div>

        @if (report(); as r) {
          <div class="stats">
            <div class="pstat"><span class="stat-label">Start ({{ fmtDayFull(r.from) }})</span><span class="stat-value">{{ money(r.startValue) }}</span></div>
            <div class="pstat"><span class="stat-label">End ({{ fmtDayFull(r.to) }})</span><span class="stat-value">{{ money(r.endValue) }}</span></div>
            <div class="pstat hl"><span class="stat-label">Change</span>
              <span class="stat-value" [class.positive]="r.growth >= 0" [class.negative]="r.growth < 0">{{ signedMoney(r.growth) }}</span></div>
            @if (asset === 'investments') {
              <div class="pstat hl"><span class="stat-label">Without contributions</span>
                <span class="stat-value" [class.positive]="r.growthExContributions >= 0" [class.negative]="r.growthExContributions < 0">{{ signedMoney(r.growthExContributions) }}</span></div>
              <div class="pstat"><span class="stat-label">Deposits in</span><span class="stat-value">{{ money(r.depositsIn) }}</span></div>
              <div class="pstat"><span class="stat-label">Withdrawals out</span><span class="stat-value">{{ money(r.withdrawalsOut) }}</span></div>
            }
          </div>

          @if (r.points.length) {
            <div class="table-head">
              <span class="muted small-note">{{ r.points.length }} days</span>
              <label class="sort-toggle">
                <input type="checkbox" [checked]="newestFirst()" (change)="newestFirst.set($any($event.target).checked)" />
                Newest first
              </label>
            </div>
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th class="right">Value</th>
                  <th class="right">Daily change</th>
                  <th class="right">Change %</th>
                  @if (asset === 'investments') {
                    <th class="right">Deposits in</th>
                    <th class="right">Withdrawals out</th>
                    <th class="right">Without contributions</th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (row of visibleRows(); track row.p.date) {
                  <tr>
                    <td class="nowrap">{{ fmtDayFull(row.p.date) }}</td>
                    <td class="right num strong">{{ money(row.p.value) }}</td>
                    <td class="right num"
                        [class.positive]="(row.p.change ?? 0) > 0"
                        [class.negative]="(row.p.change ?? 0) < 0">
                      @if (row.p.change === null) { — } @else { {{ signedMoney(row.p.change) }} }
                    </td>
                    <td class="right num"
                        [class.positive]="(row.pct ?? 0) > 0"
                        [class.negative]="(row.pct ?? 0) < 0">
                      @if (row.pct === null) { — } @else { {{ pctText(row.pct) }} }
                    </td>
                    @if (asset === 'investments') {
                      <td class="right num dep">{{ row.p.depositsIn > 0 ? signedMoneyPos(row.p.depositsIn) : '—' }}</td>
                      <td class="right num wd">{{ row.p.withdrawalsOut > 0 ? '−' + money(row.p.withdrawalsOut) : '—' }}</td>
                      <td class="right num muted">{{ money(row.p.exContributions) }}</td>
                    }
                  </tr>
                }
              </tbody>
            </table>
            @if (visibleRows().length < sortedPoints().length) {
              <div class="more-row">
                <button class="chip refresh" (click)="showMore()" [disabled]="busy()">
                  Show more ({{ sortedPoints().length - visibleRows().length }} remaining)
                </button>
              </div>
            }
          } @else {
            <p class="muted">No data in this range.</p>
          }
        }
      </section>
    </main>
  `,
  styles: `
    :host { display: block; padding: 1rem 1.5rem 3rem; }
    h1 { font-size: 1.3rem; margin: 0 0 0.3rem; }
    .note { font-size: 0.85rem; margin: 0 0 1rem; max-width: 52rem; }
    .chips { display: flex; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 1rem; }
    .chip.pick {
      padding: 0.35rem 0.8rem; border: 1px solid var(--border); border-radius: 999px;
      background: var(--surface); color: var(--muted); font-size: 0.8rem; cursor: pointer;
    }
    .chip.pick:hover { border-color: var(--accent); color: var(--accent); }
    .chip.pick.active { border-color: var(--accent); color: var(--accent); background: rgb(var(--accent-rgb) / 0.08); font-weight: 700; }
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
    .table-card {
      background: var(--surface); border-radius: 12px; padding: 1rem 1.25rem 1.25rem;
      box-shadow: 0 2px 12px rgb(0 0 0 / 0.06); margin-bottom: 1.25rem;
    }
    .controls { display: flex; gap: 0.6rem; align-items: end; flex-wrap: wrap; margin-bottom: 0.9rem; }
    .controls label { display: flex; flex-direction: column; gap: 0.2rem; font-size: 0.72rem; color: var(--muted); }
    .controls input { padding: 0.35rem 0.5rem; border: 1px solid var(--border); border-radius: 8px; font-size: 0.85rem; background: var(--bg); }
    .chip.refresh {
      padding: 0.4rem 0.9rem; border: 1px solid var(--accent); border-radius: 999px;
      background: none; color: var(--accent); font-size: 0.82rem; cursor: pointer;
    }
    .chip.refresh:disabled { opacity: 0.5; cursor: default; }
    .err { color: var(--danger); font-size: 0.82rem; }
    .stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 0.75rem; margin-bottom: 1rem; }
    .pstat { display: flex; flex-direction: column; gap: 0.15rem; padding: 0.5rem 0.75rem; border: 1px solid var(--border); border-radius: 10px; }
    .pstat.hl { border-color: rgb(var(--accent-rgb) / 0.4); background: rgb(var(--accent-rgb) / 0.05); }
    .stat-label { font-size: 0.68rem; text-transform: uppercase; color: var(--muted); }
    .stat-value { font-size: 1.05rem; font-weight: 700; font-variant-numeric: tabular-nums; }
    .table-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.4rem; }
    .sort-toggle { display: flex; align-items: center; gap: 0.35rem; font-size: 0.78rem; color: var(--muted); cursor: pointer; }
    table { width: 100%; border-collapse: collapse; }
    th, td { text-align: left; padding: 0.4rem 0.45rem; border-bottom: 1px solid var(--border); font-size: 0.86rem; }
    th { color: var(--muted); font-size: 0.68rem; text-transform: uppercase; }
    .right { text-align: right; }
    .num { font-variant-numeric: tabular-nums; }
    .strong { font-weight: 700; }
    .nowrap { white-space: nowrap; }
    .positive { color: var(--gain); }
    .negative { color: var(--loss); }
    .dep { color: #166534; }
    .wd { color: #991b1b; }
    .muted { color: var(--muted); }
    .small-note { font-size: 0.75rem; }
    .more-row { text-align: center; margin-top: 0.75rem; }
  `,
})
export class BreakdownComponent {
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);

  /** 'investments' | 'metals' | 'crypto' — inferred from the route URL. */
  readonly asset: 'investments' | 'metals' | 'crypto' = (() => {
    const paths = this.route.snapshot.url.map((s) => s.path);
    if (paths.includes('metals')) return 'metals';
    if (paths.includes('crypto')) return 'crypto';
    return 'investments';
  })();

  pageTitle(): string {
    return this.asset === 'metals' ? 'Metals daily breakdown'
      : this.asset === 'crypto' ? 'Crypto daily breakdown'
      : 'Daily breakdown';
  }

  /** Selected metal/coin symbol (asset-mode chips); null = all. */
  readonly selectedSymbol = signal<string | null>(null);
  readonly symbolOptions = signal<string[]>([]);

  selectSymbol(sym: string | null): void {
    if (this.selectedSymbol() === sym) return;
    this.selectedSymbol.set(sym);
    this.load();
  }

  private readonly rangeChips = viewChild(RangeChipsComponent);

  readonly from = signal(new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10));
  readonly to = signal(new Date().toISOString().slice(0, 10));
  readonly report = signal<PerformanceDailyReport | null>(null);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  /** null = all portfolios; otherwise the selected accountId. */
  readonly selectedId = signal<number | null>(null);
  readonly accountOptions = signal<{ id: number; name: string; value: number }[]>([]);

  readonly newestFirst = signal(true);
  readonly visibleCount = signal(PAGE_SIZE);

  constructor() {
    this.loadAccountOptions();
    this.load();
  }

  private loadAccountOptions(): void {
    if (this.asset !== 'investments') return;
    // Crypto-exchange accounts live on the Crypto page (own growth/breakdown
    // routes) — the backend also excludes them from the investments series;
    // the chips must match. Same rule as the holdings/dashboard pages.
    this.api.accountsAll().subscribe({
      next: (accounts) => {
        const cryptoIds = new Set(
          accounts
            .filter((a) => a.subtype === 'crypto exchange' || a.investmentCategory === 'Crypto')
            .map((a) => a.id),
        );
        this.loadChips(cryptoIds);
      },
      error: () => this.loadChips(new Set()),
    });
  }

  private loadChips(cryptoIds: Set<number>): void {
    this.api.holdings().subscribe({
      next: (list: HoldingView[]) => {
        const byAccount = new Map<number, { id: number; name: string; value: number }>();
        for (const h of list) {
          if (cryptoIds.has(h.accountId)) continue;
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
        this.accountOptions.set([...byAccount.values()].sort((a, b) => b.value - a.value));
      },
      error: () => this.accountOptions.set([]),
    });
  }

  select(id: number | null): void {
    if (this.selectedId() === id) return;
    this.selectedId.set(id);
    this.load();
  }

  /** Mobile dropdown handler — same code path as the desktop chips. */
  pickPortfolio(value: string): void {
    this.select(value ? Number(value) : null);
  }

  onRange(range: { from: string; to: string }): void {
    this.from.set(range.from);
    this.to.set(range.to);
    this.load();
  }

  onManualDate(): void {
    this.rangeChips()?.clear();
  }

  load(): void {
    const f = this.from();
    const t = this.to();
    if (!f || !t) return;
    this.busy.set(true);
    this.error.set(null);
    const req = this.asset === 'investments'
      ? this.api.performanceDaily(f, t, this.selectedId())
      : this.api.assetDaily(this.asset, f, t, this.selectedSymbol());
    req.subscribe({
      next: (r) => {
        this.busy.set(false);
        this.report.set(r);
        this.symbolOptions.set(r.symbols ?? []);
        this.visibleCount.set(PAGE_SIZE);
      },
      error: () => {
        this.busy.set(false);
        this.error.set('Could not load the breakdown — is the backend running?');
      },
    });
  }

  showMore(): void {
    this.visibleCount.update((n) => n + PAGE_SIZE);
  }

  /** Points with day-over-day percent, in display order. */
  sortedPoints(): { p: PerformanceDailyPoint; pct: number | null }[] {
    const r = this.report();
    if (!r) return [];
    const rows = r.points.map((p, i) => {
      const prev = i > 0 ? r.points[i - 1].value : null;
      const pct = p.change !== null && prev !== null && prev !== 0
        ? (p.change / prev) * 100 : null;
      return { p, pct };
    });
    return this.newestFirst() ? [...rows].reverse() : rows;
  }

  visibleRows() {
    return this.sortedPoints().slice(0, this.visibleCount());
  }

  pctText(v: number): string {
    return (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(2) + '%';
  }

  /** "12/11/2026 Fri" — zero-padded US date, day of week appended. */
  fmtDayFull(iso: string): string {
    const d = new Date(iso + 'T00:00:00');
    if (Number.isNaN(d.getTime())) return iso;
    const numeric = d.toLocaleDateString('en-US',
      { year: 'numeric', month: '2-digit', day: '2-digit' }); // 12/11/2026, zero-padded
    const dow = d.toLocaleDateString('en-US', { weekday: 'short' });
    return numeric + ' ' + dow;
  }

  money(value: number | null | undefined): string {
    if (value === null || value === undefined) return '—';
    return value.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  signedMoney(value: number | null | undefined): string {
    if (value === null || value === undefined) return '—';
    return (value >= 0 ? '+' : '−') +
      Math.abs(value).toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  signedMoneyPos(value: number): string {
    return '+' + value.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
}