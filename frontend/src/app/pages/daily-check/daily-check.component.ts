import { Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { NotificationService } from '../../core/notification.service';
import { AppTopbarComponent } from '../../core/topbar.component';
import { BenchmarkView, SearchHit } from '../../core/models';

interface BenchMsg {
  text: string;
  error: boolean;
}

/** Master list of indices/symbols refreshed by the nightly 5 PM ET job + live snapshots. */
@Component({
  selector: 'app-daily-check',
  imports: [AppTopbarComponent, CommonModule, FormsModule, RouterLink],
  template: `
    <app-topbar />

    <main>
      <h1>Daily check list</h1>
      <p class="muted note">
        Checked after market close every trading day (5:00 PM ET) — these symbols plus everything you hold
        in any account (Plaid investments are picked up automatically). Manage which symbols participate
        on the <a routerLink="/tracking">Tracking</a> page.
      </p>

      @if (loadError()) { <p class="error">{{ loadError() }}</p> }

      <section class="table-card">
        <div class="bench-add">
          <div class="bench-search">
            <input type="text" [ngModel]="newIndex()" (ngModelChange)="onIndexInput($event)"
                   placeholder="Search by name or symbol — e.g. Vanguard, S&P 500, ^GSPC"
                   (keyup.enter)="addFromSearch()" (blur)="hideResults()" />
            @if (searchState(); as ss) {
              @if (ss.show) {
                <div class="search-results">
                  @if (ss.loading) {
                    <div class="sr-item muted">Searching…</div>
                  } @else if (!ss.hits.length) {
                    <div class="sr-item muted">No matches — press Enter to try the raw symbol anyway</div>
                  } @else {
                    @for (hit of ss.hits; track hit.symbol) {
                      <button type="button" class="sr-item" (mousedown)="pickHit(hit)" [disabled]="benchBusy()">
                        <span class="symbol">{{ hit.symbol }}</span>
                        <span class="sr-name">{{ hit.name }}</span>
                        <span class="muted small-note">{{ hit.type }}{{ hit.exchange ? ' · ' + hit.exchange : '' }}</span>
                      </button>
                    }
                  }
                </div>
              }
            }
          </div>
          <button class="chip refresh" (click)="addFromSearch()" [disabled]="benchBusy()">
            {{ benchBusy() ? 'Adding…' : '+ Add to daily check' }}
          </button>
          @if (benchMsg(); as m) {
            <span class="small-note" [class.error]="m.error" [class.muted]="!m.error">{{ m.text }}</span>
          }
        </div>

        <table>
          <thead>
            <tr>
              <th>Index</th><th>Name</th>
              <th class="right">Last</th><th class="right">As of</th><th class="right">Day</th><th></th>
            </tr>
          </thead>
          <tbody>
            @for (b of benchmarks(); track b.symbol) {
              <tr>
                <td class="symbol">{{ b.symbol }}</td>
                <td>{{ b.name }}</td>
                <td class="right num">{{ money(b.price) }}</td>
                <td class="right muted">{{ b.priceDate || '—' }}</td>
                <td class="right num"
                    [class.positive]="(b.dailyChangePct ?? 0) >= 0"
                    [class.negative]="(b.dailyChangePct ?? 0) < 0">
                  @if (b.dailyChangePct !== null) {
                    {{ b.dailyChangePct >= 0 ? '+' : '' }}{{ b.dailyChangePct.toFixed(2) }}%
                  } @else { — }
                </td>
                <td class="right">
                  <button class="icon-btn danger" title="Stop tracking" (click)="removeBenchmark(b)">✕</button>
                </td>
              </tr>
            }
            @if (!benchmarks().length) {
              <tr><td colspan="6" class="muted">Nothing tracked yet — search above to add your first index.</td></tr>
            }
          </tbody>
        </table>
        <p class="muted small-note">
          Prices refresh daily after market close (5:00 PM ET). Adding an index backfills ~2 years of history immediately.
        </p>
      </section>
    </main>
  `,
  styles: `
    :host { display: block; padding: 1rem 1.5rem 3rem; }
    h1 { font-size: 1.3rem; margin: 0 0 0.3rem; }
    .note { font-size: 0.85rem; margin: 0 0 1.25rem; max-width: 48rem; }
    .note a { color: var(--accent); }
    .table-card {
      background: var(--surface); border-radius: 12px; padding: 0.75rem 1.25rem 1rem;
      box-shadow: 0 2px 12px rgb(0 0 0 / 0.06); margin-bottom: 1.25rem;
    }
    table { width: 100%; border-collapse: collapse; }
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
    .bench-add {
      display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;
      margin: 0.25rem 0 0.75rem;
    }
    .bench-search { position: relative; }
    .bench-add input {
      padding: 0.4rem 0.6rem; border: 1px solid var(--border); border-radius: 8px;
      font-size: 0.88rem; background: var(--surface); width: 20rem;
    }
    .chip {
      padding: 0.35rem 0.8rem; border: 1px solid var(--border); border-radius: 999px;
      background: var(--surface); color: var(--muted); font-size: 0.8rem; cursor: pointer;
    }
    .chip:hover { border-color: var(--accent); color: var(--accent); }
    .chip.refresh { color: var(--accent); border-color: var(--accent); }
    .chip:disabled { opacity: 0.5; cursor: default; }
    .search-results {
      position: absolute; top: calc(100% + 4px); left: 0; z-index: 20;
      min-width: 100%; width: max-content; max-width: 26rem;
      background: var(--surface); border: 1px solid var(--border); border-radius: 10px;
      box-shadow: 0 6px 20px rgb(0 0 0 / 0.12); overflow: hidden;
    }
    .sr-item {
      display: flex; align-items: baseline; gap: 0.6rem; width: 100%;
      padding: 0.45rem 0.7rem; border: none; background: none; cursor: pointer;
      font-size: 0.85rem; text-align: left; color: inherit;
    }
    .sr-item:hover:not(:disabled) { background: rgb(var(--accent-rgb) / 0.08); }
    .sr-item:disabled { cursor: default; }
    .sr-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .icon-btn {
      background: none; border: none; cursor: pointer; color: var(--muted);
      font-size: 0.9rem; padding: 0.1rem 0.35rem;
    }
    .icon-btn:hover { color: var(--accent); }
    .icon-btn.danger:hover { color: var(--danger); }
  `,
})
export class DailyCheckComponent {
  private readonly api = inject(ApiService);
  private readonly notifications = inject(NotificationService);

  readonly benchmarks = signal<BenchmarkView[]>([]);
  readonly loadError = signal<string | null>(null);

  readonly newIndex = signal('');
  readonly benchBusy = signal(false);
  readonly benchMsg = signal<BenchMsg | null>(null);
  readonly searchState = signal<{ query: string; loading: boolean; hits: SearchHit[]; show: boolean } | null>(null);
  private searchTimer: ReturnType<typeof setTimeout> | null = null;

  readonly trackedCount = computed(() => this.benchmarks().length);

  constructor() {
    this.load();
  }

  load(): void {
    this.api.benchmarks().subscribe({
      next: (list) => {
        this.benchmarks.set(list);
        this.loadError.set(null);
      },
      error: () => this.loadError.set('Could not load the daily check list.'),
    });
  }

  /** Typing handler: debounce the symbol search ~300ms after the last keystroke. */
  onIndexInput(value: string): void {
    this.newIndex.set(value);
    if (this.searchTimer) clearTimeout(this.searchTimer);
    const q = value.trim();
    if (!q) {
      this.searchState.set(null);
      return;
    }
    this.searchTimer = setTimeout(() => this.runSearch(q), 300);
  }

  private runSearch(q: string): void {
    this.searchState.set({ query: q, loading: true, hits: [], show: true });
    this.api.searchSymbols(q).subscribe({
      next: (hits) => {
        // Ignore stale responses if the user kept typing
        if (this.newIndex().trim() === q) {
          this.searchState.set({ query: q, loading: false, hits, show: true });
        }
      },
      error: () => this.searchState.set({ query: q, loading: false, hits: [], show: true }),
    });
  }

  hideResults(): void {
    this.searchState.update((s) => (s ? { ...s, show: false } : s));
  }

  pickHit(hit: SearchHit): void {
    this.newIndex.set(hit.symbol);
    this.searchState.set(null);
    this.addBenchmarkToList(hit.symbol);
  }

  /** Enter: add the top search result, or try the raw input as a symbol. */
  addFromSearch(): void {
    const s = this.searchState();
    const top = s && !s.loading && s.hits.length ? s.hits[0] : null;
    const symbol = top ? top.symbol : this.newIndex().trim();
    if (!symbol) return;
    this.searchState.set(null);
    this.addBenchmarkToList(symbol);
  }

  /** Add a symbol to the daily-check watchlist (validated + backfilled server-side). */
  addBenchmarkToList(symbol: string): void {
    if (!symbol || this.benchBusy()) return;
    this.benchBusy.set(true);
    this.benchMsg.set(null);
    this.api.addBenchmark(symbol).subscribe({
      next: () => {
        this.benchBusy.set(false);
        this.newIndex.set('');
        this.load();
      },
      error: (err) => {
        this.benchBusy.set(false);
        this.benchMsg.set({
          text: err?.status === 400
            ? `"${symbol.toUpperCase()}" was not found on Yahoo Finance.`
            : 'Could not add index — is the backend running?',
          error: true,
        });
      },
    });
  }

  async removeBenchmark(b: BenchmarkView): Promise<void> {
    const ok = await this.notifications.confirm(
      `Stop tracking ${b.symbol}? It will drop off the daily refresh (price history is kept).`,
      { confirmLabel: 'Stop tracking', cancelLabel: 'Keep' });
    if (!ok) return;
    this.benchMsg.set(null);
    this.api.removeBenchmark(b.symbol).subscribe({
      next: () => { this.load(); this.notifications.success(`${b.symbol} removed from the daily check list`); },
      error: () => this.notifications.error('Could not remove the index.'),
    });
  }

  money(value: number | null | undefined): string {
    if (value === null || value === undefined) return '—';
    return value.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
  }
}