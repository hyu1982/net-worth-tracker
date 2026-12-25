import { AfterViewInit, Component, ElementRef, computed, effect, inject, OnDestroy, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  CategoryScale,
  Chart,
  Filler,
  LineController,
  LineElement,
  LinearScale,
  PointElement,
  Tooltip,
} from 'chart.js';
import { ApiService } from '../../core/api.service';
import { AppTopbarComponent } from '../../core/topbar.component';
import { ThemeService } from '../../core/theme.service';
import { PricePoint, TrackingItem } from '../../core/models';

Chart.register(LineController, LineElement, PointElement, LinearScale, CategoryScale, Tooltip, Filler);

/** Preset range windows (user request 2026-12-22 — replaced the old 7/14/30/60-day
 *  set): 1D, 1W, 1M, 3M, 6M, YTD, 1Y, 5Y, All. Anything else goes through the
 *  Custom range. */
const PRESETS = [
  { value: '1D', label: '1D' },
  { value: '1W', label: '1W' },
  { value: '1M', label: '1M' },
  { value: '3M', label: '3M' },
  { value: '6M', label: '6M' },
  { value: 'YTD', label: 'YTD' },
  { value: '1Y', label: '1Y' },
  { value: '5Y', label: '5Y' },
  { value: 'ALL', label: 'All' },
];

/**
 * Symbol price history: stored daily closes for the tracked universe
 * (holdings, flagged tickers, benchmarks), charted over a preset window
 * (1D…All) or a user-chosen custom date range. Read-only view of
 * holding_price_history — never triggers a backfill.
 */
@Component({
  selector: 'app-symbol-history',
  imports: [AppTopbarComponent, FormsModule],
  template: `
    <app-topbar />

    <main>
      <h1>Symbol price history</h1>
      <p class="muted note">
        Stored daily closes for the symbols this app tracks — held positions, tickers
        flagged on Tracking, and benchmark indices. Pick a preset window (1D through
        All) or switch to a custom date range. Prices are read from the stored history
        (provider backfill plus daily refreshes); nothing here triggers a new fetch.
      </p>

      <section class="toolbar">
        <label>Symbol
          <select class="sym-select" [ngModel]="symbolSel()" (ngModelChange)="pickSymbol($event)">
            @for (s of symbols(); track s.id) {
              <option [value]="'' + s.id">
                {{ s.symbol }}{{ s.name ? ' — ' + s.name : '' }}{{ s.index ? ' · index' : '' }}
              </option>
            }
          </select>
        </label>
        <label>Period
          <select class="range-select" [ngModel]="rangeKey()" (ngModelChange)="pickRange($event)">
            @for (p of presets; track p.value) {
              <option [value]="p.value">{{ p.label }}</option>
            }
            <option value="custom">Custom range…</option>
          </select>
        </label>
        @if (rangeKey() === 'custom') {
          <label>From
            <input type="date" [ngModel]="from()" (ngModelChange)="setFrom($event)" />
          </label>
          <label>To
            <input type="date" [ngModel]="to()" (ngModelChange)="setTo($event)" />
          </label>
        }
      </section>

      @if (!symbols().length && !loading()) {
        <p class="muted">
          No tracked symbols yet — add holdings, flag tickers on the Tracking page, or
          import an index file, then come back.
        </p>
      }
      @if (error()) { <p class="error">{{ error() }}</p> }

      <section class="chart-card">
        @if (points().length) {
          <div class="stats">
            <span class="stat">
              <span class="stat-label">Open · {{ label(0) }}</span>
              <span class="stat-value">{{ money(points()[0].price) }}</span>
            </span>
            <span class="stat">
              <span class="stat-label">Close · {{ label(points().length - 1) }}</span>
              <span class="stat-value">{{ money(points()[points().length - 1].price) }}</span>
            </span>
            <span class="stat">
              <span class="stat-label">Change</span>
              <span class="stat-value" [class.positive]="change() >= 0" [class.negative]="change() < 0">
                {{ signedChange() }}
              </span>
            </span>
            <span class="stat">
              <span class="stat-label">High</span>
              <span class="stat-value">{{ money(high()) }}</span>
            </span>
            <span class="stat">
              <span class="stat-label">Low</span>
              <span class="stat-value">{{ money(low()) }}</span>
            </span>
          </div>
          <div class="chart-wrap"><canvas #chartCanvas></canvas></div>
        } @else if (!loading()) {
          <p class="muted">
            No stored daily prices for <strong>{{ symbolLabel() }}</strong> in
            {{ rangeLabel() }}. Try a wider range, or run a price backfill from the
            Tracking page.
          </p>
        } @else {
          <p class="muted">Loading…</p>
        }
      </section>
    </main>
  `,
  styles: `
    :host { display: block; padding: 1rem 1.5rem 3rem; }
    h1 { font-size: 1.3rem; margin: 0 0 0.3rem; }
    .note { font-size: 0.85rem; margin: 0 0 1.25rem; max-width: 52rem; }
    .toolbar {
      display: flex; gap: 1rem; align-items: end; flex-wrap: wrap; margin-bottom: 1.25rem;
    }
    .toolbar label {
      display: flex; flex-direction: column; gap: 0.3rem;
      font-size: 0.72rem; text-transform: uppercase; color: var(--muted);
    }
    .toolbar select, .toolbar input {
      padding: 0.45rem 0.6rem; border: 1px solid var(--border); border-radius: 8px;
      background: var(--surface); color: var(--text); font-size: 0.88rem;
    }
    .toolbar select { min-width: 12rem; }
    .chart-card {
      background: var(--surface); border-radius: 12px; padding: 1.25rem;
      box-shadow: 0 2px 12px rgb(0 0 0 / 0.06); margin-bottom: 1.5rem;
    }
    .stats { display: flex; gap: 2.25rem; flex-wrap: wrap; margin-bottom: 0.9rem; }
    .stat { display: flex; flex-direction: column; gap: 0.15rem; }
    .stat-label { font-size: 0.7rem; text-transform: uppercase; color: var(--muted); }
    .stat-value { font-size: 1.05rem; font-weight: 700; font-variant-numeric: tabular-nums; }
    .stat-value.positive { color: var(--gain); }
    .stat-value.negative { color: var(--loss); }
    /* Compact fixed-height chart — must not scale with page width */
    .chart-wrap { position: relative; height: 280px; }
    .muted { color: var(--muted); }
    .error { color: var(--danger); font-size: 0.9rem; }
  `,
})
export class SymbolHistoryComponent implements AfterViewInit, OnDestroy {
  protected readonly presets = PRESETS;
  private readonly api = inject(ApiService);
  private readonly theme = inject(ThemeService);

  readonly symbols = signal<TrackingItem[]>([]);
  readonly symbolId = signal<number | null>(null);
  readonly rangeKey = signal('1M');
  readonly from = signal('');
  readonly to = signal('');
  readonly points = signal<PricePoint[]>([]);
  readonly error = signal<string | null>(null);
  readonly loading = signal(false);

  private readonly chartCanvas = viewChild<ElementRef<HTMLCanvasElement>>('chartCanvas');
  private chart: Chart | null = null;

  constructor() {
    // Canvas charts bake colors at render time — redraw on theme/palette change.
    effect(() => {
      this.theme.theme();
      this.theme.palette();
      this.renderChart();
    });
  }

  ngAfterViewInit(): void {
    this.api.tracking().subscribe({
      next: (list) => {
        const withSym = list
          .filter((t) => !!t.symbol)
          .sort((a, b) => (a.symbol ?? '').localeCompare(b.symbol ?? ''));
        this.symbols.set(withSym);
        this.symbolId.set(withSym.length ? withSym[0].id : null);
        const r = this.presetRange('1M');
        this.from.set(r.from);
        this.to.set(r.to);
        this.load();
      },
      error: () => this.error.set('Could not load tracked symbols — is the backend running?'),
    });
  }

  ngOnDestroy(): void {
    this.chart?.destroy();
  }

  /** Select shows the id as a string; the event gives it back as one. */
  readonly symbolSel = computed(() => (this.symbolId() === null ? '' : '' + this.symbolId()));

  readonly symbolLabel = computed(() => {
    const it = this.symbols().find((s) => s.id === this.symbolId());
    return it?.symbol ?? '—';
  });

  readonly rangeLabel = computed(() => {
    if (this.rangeKey() === 'custom') return `${this.from()} → ${this.to()}`;
    const p = PRESETS.find((x) => x.value === this.rangeKey());
    return p ? p.label.toLowerCase() : '';
  });

  readonly change = computed(() => {
    const p = this.points();
    return p.length > 1 ? p[p.length - 1].price - p[0].price : 0;
  });

  readonly signedChange = computed(() => {
    const p = this.points();
    if (p.length < 2 || p[0].price === 0) return '—';
    const d = this.change();
    const pct = (d / p[0].price) * 100;
    return `${d >= 0 ? '+' : '−'}${this.money(Math.abs(d))} (${d >= 0 ? '+' : ''}${pct.toFixed(2)}%)`;
  });

  readonly high = computed(() =>
    this.points().length ? Math.max(...this.points().map((p) => p.price)) : null);
  readonly low = computed(() =>
    this.points().length ? Math.min(...this.points().map((p) => p.price)) : null);

  label(i: number): string {
    return this.points()[i]?.date ?? '';
  }

  pickSymbol(value: string): void {
    this.symbolId.set(value ? Number(value) : null);
    this.load();
  }

  pickRange(key: string): void {
    this.rangeKey.set(key);
    if (key === 'custom' && (!this.from() || !this.to())) {
      const r = this.presetRange('1M');
      this.from.set(r.from);
      this.to.set(r.to);
    }
    this.load();
  }

  setFrom(v: string): void {
    this.from.set(v);
    this.load();
  }

  setTo(v: string): void {
    this.to.set(v);
    this.load();
  }

  private currentRange(): { from: string; to: string } {
    if (this.rangeKey() === 'custom') return { from: this.from(), to: this.to() };
    return this.presetRange(this.rangeKey());
  }

  /** From/to for a preset key. Month-based steps clamp to the 1st first so
   *  e.g. Mar 31 − 1M can't overflow into Mar 3. */
  private presetRange(key: string): { from: string; to: string } {
    const to = new Date();
    const from = new Date();
    switch (key) {
      case '1D':
        break; // today only
      case '1W':
        from.setDate(from.getDate() - 6); // 7 days incl. today
        break;
      case '1M':
      case '3M':
      case '6M': {
        const months = key === '1M' ? 1 : key === '3M' ? 3 : 6;
        from.setDate(1);
        from.setMonth(from.getMonth() - months);
        break;
      }
      case 'YTD':
        return { from: `${to.getFullYear()}-01-01`, to: this.iso(to) };
      case '1Y':
      case '5Y': {
        const years = key === '1Y' ? 1 : 5;
        from.setDate(1);
        from.setFullYear(from.getFullYear() - years);
        break;
      }
      case 'ALL':
        return { from: '2000-01-01', to: this.iso(to) };
      default: // unknown key — behave like 1M
        from.setDate(1);
        from.setMonth(from.getMonth() - 1);
    }
    return { from: this.iso(from), to: this.iso(to) };
  }

  private iso(d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  load(): void {
    const item = this.symbols().find((s) => s.id === this.symbolId());
    if (!item?.symbol) {
      this.points.set([]);
      this.renderChart();
      return;
    }
    const { from, to } = this.currentRange();
    if (!from || !to || from > to) {
      this.error.set('The "from" date must not be after the "to" date.');
      return;
    }
    this.error.set(null);
    this.loading.set(true);
    this.api.priceHistory(item.symbol, from, to).subscribe({
      next: (pts) => {
        this.points.set(pts);
        this.loading.set(false);
        this.renderChart();
      },
      error: () => {
        this.points.set([]);
        this.loading.set(false);
        this.error.set('Could not load price history — is the backend running?');
        this.renderChart();
      },
    });
  }

  private renderChart(): void {
    const canvas = this.chartCanvas()?.nativeElement;
    if (!canvas) return;
    const pts = this.points();
    const data = {
      labels: pts.map((p) => p.date),
      datasets: [
        {
          label: this.symbolLabel(),
          data: pts.map((p) => p.price),
          borderColor: this.theme.accentColor(),
          backgroundColor: this.rgba(this.theme.accentColor(), 0.12),
          fill: true,
          tension: 0.2,
          pointRadius: pts.length > 45 ? 0 : 3,
          pointBackgroundColor: this.theme.accentColor(),
        },
      ],
    };
    if (this.chart) {
      this.chart.data = data;
      this.chart.update();
      return;
    }
    this.chart = new Chart(canvas, {
      type: 'line',
      data,
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: { legend: { display: false } },
        scales: {
          y: {
            ticks: {
              callback: (value) =>
                '$' + Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
            },
          },
          x: {
            // Long ranges (1Y/5Y/All) hold 250-6000+ daily points — cap the
            // date labels so they never crowd into each other.
            ticks: { maxTicksLimit: 8, maxRotation: 0, autoSkip: true },
          },
        },
      },
    });
  }

  private rgba(hex: string, alpha: number): string {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
  }

  money(value: number | null | undefined): string {
    if (value === null || value === undefined) return '—';
    return value.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
  }
}