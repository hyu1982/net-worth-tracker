import { Component, ElementRef, OnDestroy, effect, inject, signal, viewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  Filler,
  LineController,
  LineElement,
  LinearScale,
  PointElement,
  Tooltip,
} from 'chart.js';
import { ActivatedRoute } from '@angular/router';
import { forkJoin } from 'rxjs';
import { ApiService } from '../../core/api.service';
import { AppTopbarComponent } from '../../core/topbar.component';
import { RangeChipsComponent } from '../../core/range-chips.component';
import { ThemeService } from '../../core/theme.service';
import { HoldingView, MoneyWeightedReport, PerformanceDailyReport } from '../../core/models';

Chart.register(BarController, BarElement, LineController, LineElement, PointElement,
  LinearScale, CategoryScale, Tooltip, Filler);

/**
 * Growth & contributions: daily portfolio value over a date range with a
 * contribution-adjusted line (value − cumulative net contributions) and a
 * green/red daily-change histogram — the financial-chart view of "how much
 * did I actually make, with and without the money I put in".
 */
@Component({
  selector: 'app-growth',
  imports: [AppTopbarComponent, CommonModule, FormsModule, RangeChipsComponent],
  template: `
    <app-topbar />

    <main>
      <h1>{{ pageTitle() }}</h1>
      <p class="muted note">
        @if (asset === 'investments') {
          Daily value of your investment portfolios, with and without contributions.
          The solid line is the portfolio value; the dashed line strips out the money you
          put in (value − cumulative net contributions) — that's your actual profit/loss.
          The bars show each day's change.
        } @else if (asset === 'metals') {
          Daily value of your precious metals holdings — ledger quantities (purchases minus
          sales, oz-normalized) priced from the daily metal refresh. Trading days only.
        } @else {
          Daily value of your crypto holdings priced from the daily crypto refresh.
          Trading days only — weekend moves fold into Monday.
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
            <div class="pstat"><span class="stat-label">Start value</span><span class="stat-value">{{ money(r.startValue) }}</span></div>
            <div class="pstat"><span class="stat-label">End value</span><span class="stat-value">{{ money(r.endValue) }}</span></div>
            @if (asset === 'investments') {
              <div class="pstat"><span class="stat-label">Deposits in</span><span class="stat-value">{{ money(r.depositsIn) }}</span></div>
              <div class="pstat"><span class="stat-label">Withdrawals out</span><span class="stat-value">{{ money(r.withdrawalsOut) }}</span></div>
            }
            <div class="pstat hl"><span class="stat-label">{{ asset === 'investments' ? 'Profit / loss (with contributions)' : 'Change over range' }}</span>
              <span class="stat-value" [class.positive]="r.growth >= 0" [class.negative]="r.growth < 0">{{ signedMoney(r.growth) }}</span></div>
            @if (asset === 'investments') {
              <div class="pstat hl"><span class="stat-label">Profit / loss (without contributions)</span>
                <span class="stat-value" [class.positive]="r.growthExContributions >= 0" [class.negative]="r.growthExContributions < 0">{{ signedMoney(r.growthExContributions) }}</span></div>
            }
          </div>

          @if (hasData()) {
            <div class="chart-wrap"><canvas #chartCanvas></canvas></div>
            <p class="muted small-note">
              Valuations reconstructed from purchase lots &amp; daily prices (sales aren't tracked
              yet — buy-and-hold assumption). Deposit/withdrawal days come from the transaction ledger.
            </p>
          } @else {
            <p class="muted">No priced positions in this range yet.</p>
          }
        }
      </section>

      @if (mw(); as m) {
        <section class="table-card returns-card">
          <h2>Returns
            <span class="muted small-note" style="font-weight: 400">· Dietz / time-weighted / money-weighted over the same range</span>
          </h2>
          <div class="stats">
            <div class="pstat hl"><span class="stat-label">Modified Dietz</span>
              <span class="stat-value" [class.positive]="(selRow(m).modifiedDietzPct ?? 0) >= 0" [class.negative]="(selRow(m).modifiedDietzPct ?? 0) < 0">{{ pctVal(selRow(m).modifiedDietzPct) }}</span></div>
            <div class="pstat hl"><span class="stat-label">Time-weighted (TWR)</span>
              <span class="stat-value" [class.positive]="(selRow(m).twrPct ?? 0) >= 0" [class.negative]="(selRow(m).twrPct ?? 0) < 0">{{ pctVal(selRow(m).twrPct) }}</span></div>
            <div class="pstat hl"><span class="stat-label">Money-weighted (IRR)</span>
              <span class="stat-value" [class.positive]="(selRow(m).irrPct ?? 0) >= 0" [class.negative]="(selRow(m).irrPct ?? 0) < 0">{{ pctVal(selRow(m).irrPct) }}</span></div>
            <div class="pstat"><span class="stat-label">Cash flows counted</span>
              <span class="stat-value">{{ selRow(m).flowCount }}</span></div>
          </div>
          @if (selectedId() !== null) {
            <p class="muted small-note">Tiles show the selected portfolio — the table breaks every portfolio down.</p>
          }
          @if (m.accounts.length > 1) {
            <table class="returns-table">
              <thead>
                <tr>
                  <th>Portfolio</th><th class="right">Start</th><th class="right">End</th>
                  <th class="right">Net contrib.</th><th class="right">Dietz</th><th class="right">TWR</th><th class="right">IRR</th>
                </tr>
              </thead>
              <tbody>
                @for (a of m.accounts; track a.accountId) {
                  <tr [class.sel-row]="a.accountId === selectedId()">
                    <td>{{ a.accountName }}</td>
                    <td class="right num">{{ money(a.startValue) }}</td>
                    <td class="right num">{{ money(a.endValue) }}</td>
                    <td class="right num">{{ signedMoney(a.netContributions) }}</td>
                    <td class="right num" [class.positive]="(a.modifiedDietzPct ?? 0) >= 0" [class.negative]="(a.modifiedDietzPct ?? 0) < 0">{{ pctVal(a.modifiedDietzPct) }}</td>
                    <td class="right num" [class.positive]="(a.twrPct ?? 0) >= 0" [class.negative]="(a.twrPct ?? 0) < 0">{{ pctVal(a.twrPct) }}</td>
                    <td class="right num" [class.positive]="(a.irrPct ?? 0) >= 0" [class.negative]="(a.irrPct ?? 0) < 0">{{ pctVal(a.irrPct) }}</td>
                  </tr>
                }
              </tbody>
            </table>
          }
        </section>
      }
    </main>
  `,
  styles: `
    :host { display: block; padding: 1rem 1.5rem 3rem; }
    h1 { font-size: 1.3rem; margin: 0 0 0.3rem; }
    .note { font-size: 0.85rem; margin: 0 0 1rem; max-width: 52rem; }
    .table-card {
      background: var(--surface); border-radius: 12px; padding: 1rem 1.25rem 1.25rem;
      box-shadow: 0 2px 12px rgb(0 0 0 / 0.06); margin-bottom: 1.25rem;
    }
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
    .controls { display: flex; gap: 0.6rem; align-items: end; flex-wrap: wrap; margin-bottom: 0.9rem; }
    .controls label { display: flex; flex-direction: column; gap: 0.2rem; font-size: 0.72rem; color: var(--muted); }
    .controls input { padding: 0.35rem 0.5rem; border: 1px solid var(--border); border-radius: 8px; font-size: 0.85rem; background: var(--bg); }
    .chip {
      padding: 0.4rem 0.9rem; border: 1px solid var(--accent); border-radius: 999px;
      background: none; color: var(--accent); font-size: 0.82rem; cursor: pointer;
    }
    .chip:disabled { opacity: 0.5; cursor: default; }
    .err { color: var(--danger); font-size: 0.82rem; }
    .stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 0.75rem; margin-bottom: 1rem; }
    .pstat { display: flex; flex-direction: column; gap: 0.15rem; padding: 0.5rem 0.75rem; border: 1px solid var(--border); border-radius: 10px; }
    .pstat.hl { border-color: rgb(var(--accent-rgb) / 0.4); background: rgb(var(--accent-rgb) / 0.05); }
    .stat-label { font-size: 0.68rem; text-transform: uppercase; color: var(--muted); }
    .stat-value { font-size: 1.05rem; font-weight: 700; font-variant-numeric: tabular-nums; }
    .positive { color: var(--gain); }
    .negative { color: var(--loss); }
    .muted { color: var(--muted); }
    .small-note { font-size: 0.75rem; margin: 0.75rem 0 0; }
    .returns-card h2 { font-size: 1rem; margin: 0.25rem 0 0.6rem; }
    .returns-table { width: 100%; border-collapse: collapse; margin-top: 0.75rem; }
    .returns-table th, .returns-table td { text-align: left; padding: 0.35rem 0.4rem; border-bottom: 1px solid var(--border); font-size: 0.85rem; }
    .returns-table th { color: var(--muted); font-size: 0.68rem; text-transform: uppercase; }
    .returns-table .right { text-align: right; }
    .returns-table .num { font-variant-numeric: tabular-nums; }
    .returns-table tr.sel-row td { background: rgb(var(--accent-rgb) / 0.07); }
    .small-note { font-size: 0.75rem; }
  `,
})
export class GrowthComponent implements OnDestroy {
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly theme = inject(ThemeService);

  /** 'investments' | 'metals' | 'crypto' — inferred from the route URL. */
  readonly asset: 'investments' | 'metals' | 'crypto' = (() => {
    const paths = this.route.snapshot.url.map((s) => s.path);
    if (paths.includes('metals')) return 'metals';
    if (paths.includes('crypto')) return 'crypto';
    return 'investments';
  })();

  pageTitle(): string {
    return this.asset === 'metals' ? 'Metals growth'
      : this.asset === 'crypto' ? 'Crypto growth'
      : 'Growth & contributions';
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

  /** Money-weighted returns for the same range (overall + per-portfolio). */
  readonly mw = signal<MoneyWeightedReport | null>(null);

  readonly from = signal(new Date(Date.now() - 365 * 86_400_000).toISOString().slice(0, 10));
  readonly to = signal(new Date().toISOString().slice(0, 10));
  readonly report = signal<PerformanceDailyReport | null>(null);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  /** null = all portfolios; otherwise the selected accountId. */
  readonly selectedId = signal<number | null>(null);

  /** One chip per account with positions, sorted by value desc (allocation-page pattern). */
  readonly accountOptions = signal<{ id: number; name: string; value: number }[]>([]);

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

  /** Manual date edits clear the highlighted preset chip. */
  onManualDate(): void {
    this.rangeChips()?.clear();
  }

  /** The row the returns tiles show: selected portfolio, or the overall total. */
  selRow(m: MoneyWeightedReport): MoneyWeightedReport['total'] {
    const id = this.selectedId();
    if (id === null) return m.total;
    return m.accounts.find((a) => a.accountId === id) ?? m.total;
  }

  pctVal(v: number | null): string {
    if (v === null || v === undefined) return '—';
    return (v >= 0 ? '+' : '') + v.toFixed(2) + '%';
  }

  private readonly chartCanvas = viewChild<ElementRef<HTMLCanvasElement>>('chartCanvas');
  private chart: Chart | null = null;

  constructor() {
    // Canvas charts bake their colors in at render time — redraw whenever
    // the theme, palette, or gain/loss convention changes.
    effect(() => {
      this.theme.theme();
      this.theme.palette();
      this.theme.colorMode();
      this.renderChart();
    });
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

  hasData(): boolean {
    const r = this.report();
    return !!r && r.points.some((p) => (p.value ?? 0) > 0);
  }

  load(): void {
    const f = this.from();
    const t = this.to();
    if (!f || !t) return;
    this.busy.set(true);
    this.error.set(null);
    if (this.asset !== 'investments') {
      this.api.assetDaily(this.asset, f, t, this.selectedSymbol()).subscribe({
        next: (r) => {
          this.busy.set(false);
          this.report.set(r);
          this.symbolOptions.set(r.symbols ?? []);
          setTimeout(() => this.renderChart());
        },
        error: () => {
          this.busy.set(false);
          this.error.set('Could not load the series — is the backend running?');
        },
      });
      return;
    }
    forkJoin({
      daily: this.api.performanceDaily(f, t, this.selectedId()),
      mw: this.api.moneyWeightedPerformance(f, t),
    }).subscribe({
      next: ({ daily, mw }) => {
        this.busy.set(false);
        this.report.set(daily);
        this.mw.set(mw);
        // Canvas is inserted by CD once report() lands — render after that pass
        setTimeout(() => this.renderChart());
      },
      error: () => {
        this.busy.set(false);
        this.error.set('Could not load the series — is the backend running?');
      },
    });
  }

  private renderChart(): void {
    const canvas = this.chartCanvas()?.nativeElement;
    const r = this.report();
    if (!canvas || !r || !this.hasData()) return;

    const points = r.points;
    const changes = points.map((p) => p.change);
    // Up/down bar colors follow the theme's convention (west/asia) and theme
    const barColors = changes.map((c) =>
      c === null ? 'rgba(148, 163, 184, 0.35)'
        : c >= 0 ? this.rgba(this.theme.gainColor(), 0.55) : this.rgba(this.theme.lossColor(), 0.55));

    const valueLabel = this.asset === 'investments' ? 'Portfolio value'
      : this.asset === 'metals' ? 'Metals value' : 'Crypto value';
    // Mixed line+bar datasets — Chart.js types datasets per chart type, keep loose
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const datasets: any[] = [
      {
        type: 'line',
        label: valueLabel,
        data: points.map((p) => p.value),
        borderColor: this.theme.accentColor(),
        backgroundColor: this.rgba(this.theme.accentColor(), 0.08),
        fill: true,
        pointRadius: 0,
        tension: 0.2,
        borderWidth: 2,
        yAxisID: 'y',
        order: 1,
      },
    ];
    if (this.asset === 'investments') {
      datasets.push({
        type: 'line',
        label: 'Without contributions',
        data: points.map((p) => p.exContributions),
        borderColor: '#a855f7',
        borderDash: [6, 4],
        pointRadius: 0,
        tension: 0.2,
        borderWidth: 2,
        fill: false,
        yAxisID: 'y',
        order: 2,
      });
    }
    datasets.push({
      type: 'bar',
      label: 'Daily change',
      data: changes,
      backgroundColor: barColors,
      borderWidth: 0,
      yAxisID: 'y1',
      order: 3,
      barPercentage: 1.0,
      categoryPercentage: 0.92,
    });
    const data = { labels: points.map((p) => this.fmtDay(p.date)), datasets };

    if (this.chart) {
      this.chart.data = data;
      this.chart.update();
      return;
    }
    this.chart = new Chart(canvas, {
      type: 'bar',
      data,
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { labels: { boxWidth: 14, font: { size: 11 } } },
          tooltip: {
            callbacks: {
              label: (item) => {
                const v = Number(item.parsed.y);
                if (item.dataset.label === 'Daily change') {
                  return v === 0 ? ' Daily change: —'
                    : ` Daily change: ${v >= 0 ? '+' : '−'}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
                }
                return ` ${item.dataset.label}: $${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
              },
            },
          },
        },
        scales: {
          x: { ticks: { autoSkip: true, maxTicksLimit: 14, font: { size: 10 } } },
          y: {
            position: 'left',
            ticks: {
              callback: (value) => '$' + Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
              font: { size: 10 },
            },
          },
          y1: {
            position: 'right',
            grid: { drawOnChartArea: false },
            ticks: {
              callback: (value) => '$' + Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
              font: { size: 10 },
            },
          },
        },
      },
    });
  }

  /** #rrggbb → rgba(...) with alpha. */
  private rgba(hex: string, alpha: number): string {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
  }

  /** "Mon, Dec 15, 2026" — day of week + year for quick scanning. */
  fmtDay(iso: string): string {
    const d = new Date(iso + 'T00:00:00');
    return Number.isNaN(d.getTime()) ? iso
      : d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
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

  ngOnDestroy(): void {
    this.chart?.destroy();
  }
}