import { Component, computed, ElementRef, inject, OnDestroy, signal, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ArcElement, Chart, DoughnutController, Tooltip } from 'chart.js';
import { ApiService } from '../../core/api.service';
import { NotificationService } from '../../core/notification.service';
import { AppTopbarComponent } from '../../core/topbar.component';
import { AccountView, CryptoCoin, CryptoHolding, CryptoPrice, HoldingView } from '../../core/models';

Chart.register(DoughnutController, ArcElement, Tooltip);

/** One doughnut slice / table row of the crypto allocation. */
interface CryptoAllocRow {
  key: string;
  label: string;
  name: string;
  value: number;
  /** Total units held for the coin across accounts. */
  qty: number;
  color: string;
}

/**
 * Crypto home: the synced crypto-exchange accounts (their own total, kept
 * out of the investments figures) plus a Yahoo price watchlist fetched on
 * demand (never polled, never persisted). Plaid crypto holdings are valued
 * at live prices here.
 */
@Component({
  selector: 'app-crypto',
  imports: [AppTopbarComponent, CommonModule, FormsModule],
  template: `
    <app-topbar />

    <main>
      <h1>Crypto</h1>
      <p class="muted note">
        Your crypto lives here — its own total, tracked separately from the investments
        figures. Synced exchange-account balances and holdings come from your last Plaid
        sync; watchlist prices come from Yahoo Finance on demand (nothing is polled or
        recorded). Crypto trades 24/7, so quotes are essentially always live.
      </p>

      @if (syncedCryptoTotal() !== null) {
        <section class="table-card totals-card">
          <div class="totals-row-flex">
            <div>
              <div class="stat-label">Crypto total</div>
              <div class="total-value">{{ money(syncedCryptoTotal() ?? 0) }}</div>
            </div>
            <div class="muted small">
              synced balances of your crypto exchange accounts<br />
              (excluded from the investments total on the dashboard)
            </div>
          </div>
        </section>
      }

      @if (allocRows().length) {
        <section class="table-card alloc-card">
          <h2>Crypto allocation
            <span class="muted small" style="font-weight: 400">(one slice per coin — synced positions at last-sync prices)</span>
          </h2>
          <div class="alloc-flex">
            <div class="alloc-chart"><canvas #allocCanvas></canvas></div>
            <table class="alloc-table">
              <thead>
                <tr>
                  <th></th><th>Coin</th>
                  <th class="right">Shares</th>
                  <th class="right">Price</th>
                  <th class="right">Value</th>
                  <th class="right">% of total</th>
                </tr>
              </thead>
              <tbody>
                @for (r of allocRows(); track r.key) {
                  <tr>
                    <td><span class="swatch" [style.background]="r.color"></span></td>
                    <td>
                      <span class="symbol">{{ r.label }}</span>
                      <span class="muted small"> {{ r.name }}</span>
                    </td>
                    <td class="right num">{{ qty(r.qty) }}</td>
                    <td class="right num">{{ price(r) }}</td>
                    <td class="right num">{{ money(r.value) }}</td>
                    <td class="right num strong">{{ pctOfTotal(r.value) }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </section>
      }

      @if (loadError()) { <p class="error">{{ loadError() }}</p> }
      @if (saveError()) { <p class="error">{{ saveError() }}</p> }

      <section class="toolbar">
        <button class="chip refresh" (click)="refresh()" [disabled]="busy()">
          {{ busy() ? 'Fetching…' : '⟳ Refresh prices' }}
        </button>
        @if (fetchedAt(); as st) { <span class="muted small">fetched {{ st }}</span> }
      </section>

      @if (holdings().length) {
        <section class="table-card holdings-card">
          <h2>Your crypto holdings <span class="muted small" style="font-weight: 400">(via Plaid — quantities/cost from your last sync, prices live)</span></h2>
          <table>
            <thead>
              <tr>
                <th>Account</th><th>Coin</th>
                <th class="right">Quantity</th>
                <th class="right">Cost basis</th>
                <th class="right">Live price</th>
                <th class="right">Value</th>
                <th class="right">Unrealized</th>
              </tr>
            </thead>
            <tbody>
              @for (h of holdings(); track h.accountName + h.symbol + $index) {
                <tr>
                  <td class="muted">{{ h.accountName || '—' }}</td>
                  <td>
                    <span class="symbol">{{ h.securityName || h.symbol }}</span>
                    <span class="muted small"> {{ h.symbol }}</span>
                  </td>
                  <td class="right num">{{ qty(h.quantity) }}</td>
                  <td class="right num muted">{{ h.costBasis !== null ? money(h.costBasis) : '—' }}</td>
                  <td class="right num">{{ money(h.livePrice) }}</td>
                  <td class="right num">{{ h.value !== null ? money(h.value) : '—' }}</td>
                  <td class="right num"
                      [class.positive]="(h.unrealizedPL ?? 0) >= 0"
                      [class.negative]="(h.unrealizedPL ?? 0) < 0">
                    {{ h.unrealizedPL !== null ? signedMoney(h.unrealizedPL) : '—' }}
                  </td>
                </tr>
              }
              <tr class="totals-row">
                <td colspan="5" class="right muted">Total</td>
                <td class="right num">{{ money(holdingsTotal()) }}</td>
                <td class="right num"
                    [class.positive]="holdingsUnrealized() >= 0"
                    [class.negative]="holdingsUnrealized() < 0">
                  {{ signedMoney(holdingsUnrealized()) }}
                </td>
              </tr>
            </tbody>
          </table>
        </section>
      }

      <section class="table-card">
        <table>
          <thead>
            <tr>
              <th>Coin</th><th>Symbol</th>
              <th class="right">Price</th>
              <th class="right">Day</th>
              <th class="right">As of (ET)</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            @for (c of coins(); track c.id) {
              <tr>
                <td class="symbol">{{ c.name || c.symbol }}</td>
                <td class="muted">{{ c.symbol }}</td>
                <td class="right num">{{ priceOf(c.symbol) ? money(priceOf(c.symbol)!.price) : '—' }}</td>
                <td class="right num"
                    [class.positive]="(priceOf(c.symbol)?.changePct ?? 0) >= 0"
                    [class.negative]="(priceOf(c.symbol)?.changePct ?? 0) < 0">
                  @if (priceOf(c.symbol)?.changePct !== null && priceOf(c.symbol) !== undefined) {
                    {{ (priceOf(c.symbol)!.changePct ?? 0) >= 0 ? '+' : '' }}{{ priceOf(c.symbol)!.changePct!.toFixed(2) }}%
                  } @else { — }
                </td>
                <td class="right muted small nowrap">
                  @if (priceOf(c.symbol)?.asOf; as a) {
                    {{ a | date: 'h:mm a' }}
                    <span class="fresh-badge" [class.live]="isToday(a)">live</span>
                  } @else { — }
                </td>
                <td class="right">
                  <button class="icon-btn danger" title="Remove from watchlist" (click)="remove(c)">✕</button>
                </td>
              </tr>
            }
            @if (!coins().length) {
              <tr><td colspan="6" class="muted">Watchlist is empty — add a coin below (e.g. BTC-USD, SOL-USD).</td></tr>
            }
          </tbody>
        </table>

        <h3>Add a coin</h3>
        <div class="add-form">
          <label>Yahoo symbol
            <input type="text" [ngModel]="newSymbol()" (ngModelChange)="onSymbolInput($event)"
                   placeholder="bitcoin, BTC-USD, SOL-USD…" (keyup.enter)="add()" />
          </label>
          <button (click)="add()" [disabled]="busy() || !newSymbol().trim()">Add</button>
        </div>
        @if (addStatus(); as st) {
          <p class="small" style="margin: 0.4rem 0 0"
             [class.muted]="st.checking"
             [class.positive]="!st.checking && st.ok"
             [class.negative]="!st.checking && !st.ok">
            {{ st.text }}
          </p>
        }
        <p class="muted small">Type a name or symbol — the box fills with the exact Yahoo symbol. Crypto pairs use the -USD suffix.</p>
      </section>
    </main>
  `,
  styles: `
    :host { display: block; padding: 1rem 1.5rem 3rem; }
    h1 { font-size: 1.3rem; margin: 0 0 0.3rem; }
    h3 { font-size: 0.9rem; margin: 1.25rem 0 0.5rem; }
    .note { font-size: 0.85rem; margin: 0 0 1rem; max-width: 48rem; }
    .toolbar { display: flex; align-items: center; gap: 0.6rem; flex-wrap: wrap; margin-bottom: 1rem; }
    .chip {
      padding: 0.35rem 0.8rem; border: 1px solid var(--border); border-radius: 999px;
      background: var(--surface); color: var(--muted); font-size: 0.8rem; cursor: pointer;
    }
    .chip:hover { border-color: var(--accent); color: var(--accent); }
    .chip.refresh { color: var(--accent); border-color: var(--accent); }
    .chip:disabled { opacity: 0.5; cursor: default; }
    .table-card {
      background: var(--surface); border-radius: 12px; padding: 0.75rem 1.25rem 1rem;
      box-shadow: 0 2px 12px rgb(0 0 0 / 0.06); margin-bottom: 1.25rem;
    }
    .holdings-card { border: 1px solid rgb(var(--accent-rgb) / 0.35); }
    .holdings-card h2 { font-size: 0.95rem; margin: 0.5rem 0; }
    .totals-card { border-left: 4px solid #f7931a; }
    .alloc-card h2 { font-size: 0.95rem; margin: 0.25rem 0 0.75rem; }
    .alloc-flex { display: flex; gap: 1.75rem; align-items: flex-start; flex-wrap: wrap; }
    .alloc-chart { width: 240px; max-width: 100%; flex-shrink: 0; }
    .alloc-table { flex: 1; min-width: 300px; }
    .swatch { display: inline-block; width: 0.7rem; height: 0.7rem; border-radius: 3px; }
    .strong { font-weight: 700; }
    .totals-row-flex { display: flex; align-items: center; gap: 1.25rem; flex-wrap: wrap; }
    .stat-label {
      font-size: 0.72rem; text-transform: uppercase; color: var(--muted);
      letter-spacing: 0.04em;
    }
    .total-value {
      font-size: 1.6rem; font-weight: 800; font-variant-numeric: tabular-nums;
    }
    .totals-row td { font-weight: 700; border-top: 2px solid var(--border); }
    table { width: 100%; border-collapse: collapse; }
    th, td { text-align: left; padding: 0.5rem 0.4rem; border-bottom: 1px solid var(--border); font-size: 0.9rem; }
    th { color: var(--muted); font-size: 0.72rem; text-transform: uppercase; }
    .right { text-align: right; }
    .num { font-variant-numeric: tabular-nums; }
    .symbol { font-weight: 700; }
    .muted { color: var(--muted); }
    .small { font-size: 0.78rem; }
    .positive { color: var(--gain); }
    .negative { color: var(--loss); }
    .error { color: var(--danger); }
    .nowrap { white-space: nowrap; }
    .fresh-badge {
      display: inline-block; margin-left: 0.35rem; padding: 0.02rem 0.4rem;
      font-size: 0.6rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em;
      color: var(--muted); border: 1px solid var(--border); border-radius: 999px;
    }
    .fresh-badge.live { color: #166534; background: #dcfce7; border-color: #dcfce7; }
    .icon-btn {
      background: none; border: none; cursor: pointer; color: var(--muted);
      font-size: 0.9rem; padding: 0.1rem 0.35rem;
    }
    .icon-btn:hover { color: var(--danger); }
    .add-form { display: flex; gap: 0.75rem; flex-wrap: wrap; align-items: end; }
    .add-form label { display: flex; flex-direction: column; gap: 0.3rem; font-size: 0.82rem; color: var(--muted); }
    .add-form input {
      width: 16rem; padding: 0.45rem 0.6rem; border: 1px solid var(--border); border-radius: 8px;
      font-size: 0.9rem; background: var(--bg);
    }
    .add-form button {
      padding: 0.5rem 1rem; border: none; border-radius: 8px; background: var(--accent);
      color: var(--on-accent); font-size: 0.9rem; cursor: pointer;
    }
    .add-form button:disabled { opacity: 0.5; cursor: default; }
  `,
})
export class CryptoComponent implements OnDestroy {
  private readonly api = inject(ApiService);
  private readonly notifications = inject(NotificationService);

  readonly coins = signal<CryptoCoin[]>([]);
  readonly prices = signal<CryptoPrice[]>([]);
  readonly holdings = signal<CryptoHolding[]>([]);
  readonly fetchedAt = signal('');
  readonly loadError = signal<string | null>(null);
  readonly saveError = signal<string | null>(null);
  readonly busy = signal(false);

  readonly newSymbol = signal('');
  readonly addStatus = signal<{ checking: boolean; ok: boolean; text: string } | null>(null);
  /** Sum of synced balances across crypto-exchange accounts (null = not loaded). */
  readonly syncedCryptoTotal = signal<number | null>(null);
  private resolveTimer: ReturnType<typeof setTimeout> | null = null;

  // --- allocation (doughnut + per-coin table) ---
  private readonly accountList = signal<AccountView[]>([]);
  private readonly rawHoldings = signal<HoldingView[]>([]);
  @ViewChild('allocCanvas') allocCanvas?: ElementRef<HTMLCanvasElement>;
  private allocChart: Chart | null = null;

  /** Synced positions of the crypto-exchange accounts. */
  private readonly cryptoHoldings = computed(() => {
    const ids = new Set(this.accountList()
      .filter((a) => a.subtype === 'crypto exchange' || a.investmentCategory === 'Crypto')
      .map((a) => a.id));
    return this.rawHoldings().filter((h) => ids.has(h.accountId));
  });

  /** One row per coin: value + unit count, sorted by value, golden-angle hues. */
  readonly allocRows = computed<CryptoAllocRow[]>(() => {
    const bySymbol = new Map<string, CryptoAllocRow>();
    for (const h of this.cryptoHoldings()) {
      const value = h.totalValue ?? 0;
      if (value <= 0) continue;
      const sym = (h.symbol && h.symbol.trim()) ? h.symbol : (h.securityName || '?');
      const existing = bySymbol.get(sym);
      if (existing) {
        existing.value += value;
        if (h.quantity != null) existing.qty += h.quantity;
      } else {
        bySymbol.set(sym, {
          key: sym, label: sym, name: h.securityName ?? '', value,
          qty: h.quantity ?? 0, color: '',
        });
      }
    }
    const list = [...bySymbol.values()].sort((a, b) => b.value - a.value);
    let hue = 0;
    for (const row of list) {
      row.color = `hsl(${Math.round((hue * 137.508) % 360)}, 62%, 52%)`;
      hue++;
    }
    return list;
  });

  private readonly allocTotal = computed(() => this.allocRows().reduce((s, r) => s + r.value, 0));

  /** Effective per-unit price (value / units); dash when no share count. */
  price(row: CryptoAllocRow): string {
    if (!row.qty || row.qty <= 0) return '—';
    return this.money(row.value / row.qty);
  }

  pctOfTotal(value: number): string {
    const total = this.allocTotal();
    if (!total) return '—';
    return ((value / total) * 100).toFixed(2) + '%';
  }

  private renderAllocChart(): void {
    const canvas = this.allocCanvas?.nativeElement;
    if (!canvas) return;
    const rows = this.allocRows();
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
                const total = this.allocTotal();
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

  ngOnDestroy(): void {
    this.allocChart?.destroy();
  }

  /** Typing handler: resolve to the exact Yahoo symbol ~300ms after the last keystroke. */
  onSymbolInput(value: string): void {
    this.newSymbol.set(value);
    if (this.resolveTimer) clearTimeout(this.resolveTimer);
    const q = value.trim();
    if (!q) {
      this.addStatus.set(null);
      return;
    }
    this.resolveTimer = setTimeout(() => this.resolveAddSymbol(q), 300);
  }

  private resolveAddSymbol(q: string): void {
    this.addStatus.set({ checking: true, ok: true, text: `Resolving "${q}" on Yahoo Finance…` });
    const queried = q.toUpperCase();
    this.api.resolveSymbol(q).subscribe({
      next: (r) => {
        const current = this.newSymbol().trim().toUpperCase();
        if (current !== queried && current !== r.symbol.toUpperCase()) return;
        if (r.valid) {
          this.newSymbol.set(r.symbol);
          this.addStatus.set({
            checking: false, ok: true,
            text: `✓ ${r.symbol}${r.name ? ' · ' + r.name : ''}${r.exchange ? ' · ' + r.exchange : ''}`,
          });
        } else {
          this.addStatus.set({ checking: false, ok: false, text: `✗ "${q}" not found on Yahoo Finance` });
        }
      },
      error: () => this.addStatus.set({ checking: false, ok: false, text: 'Resolve failed — is the backend running?' }),
    });
  }

  constructor() {
    this.api.cryptoCoins().subscribe({
      next: (list) => {
        this.coins.set(list);
        this.loadError.set(null);
      },
      error: () => this.loadError.set('Could not load the crypto watchlist — is the backend running?'),
    });
    // Crypto total = synced balances of the standalone crypto-exchange accounts
    // (Plaid subtype or the user's Crypto category) — the same accounts the
    // dashboard keeps out of its Investments bucket.
    this.api.accountsAll().subscribe({
      next: (list) => {
        this.accountList.set(list);
        const crypto = list.filter(
          (a) => a.subtype === 'crypto exchange' || a.investmentCategory === 'Crypto',
        );
        this.syncedCryptoTotal.set(
          crypto.reduce((s, a) => s + (a.balance ?? 0) + (a.cashBalance ?? 0), 0),
        );
      },
      error: () => this.syncedCryptoTotal.set(null),
    });
    // Synced positions feed the allocation doughnut (last-sync prices — the
    // live-priced table above stays on its own on-demand refresh).
    this.api.holdings().subscribe({
      next: (list) => {
        this.rawHoldings.set(list);
        // Canvas is inserted by CD after the @if flips — render one macrotask later
        setTimeout(() => this.renderAllocChart());
      },
      error: () => this.rawHoldings.set([]),
    });
  }

  priceOf(symbol: string): CryptoPrice | undefined {
    return this.prices().find((p) => p.symbol === symbol);
  }

  /** On-demand fetch — the only time Yahoo is contacted (prices + holdings valuation). */
  refresh(): void {
    this.busy.set(true);
    this.saveError.set(null);
    const note = this.notifications.loading('Fetching live crypto prices…');
    this.api.cryptoPrices().subscribe({
      next: (report) => {
        this.prices.set(report.prices);
        this.holdings.set(report.holdings);
        this.fetchedAt.set(new Date().toLocaleTimeString());
        this.busy.set(false);
        this.notifications.update(note, 'success',
          `Crypto prices ready — ${report.prices.length} coin${report.prices.length === 1 ? '' : 's'}`);
        setTimeout(() => this.notifications.dismiss(note), 4000);
      },
      error: () => {
        this.busy.set(false);
        this.saveError.set('Price fetch failed — is the backend running?');
        this.notifications.update(note, 'error', 'Price fetch failed — is the backend running?');
      },
    });
  }

  holdingsTotal(): number {
    return this.holdings().reduce((s, h) => s + (h.value ?? 0), 0);
  }

  holdingsUnrealized(): number {
    return this.holdings().reduce((s, h) => s + (h.unrealizedPL ?? 0), 0);
  }

  add(): void {
    const symbol = this.newSymbol().trim();
    if (!symbol) return;
    this.busy.set(true);
    this.saveError.set(null);
    this.api.addCrypto(symbol).subscribe({
      next: () => {
        this.busy.set(false);
        this.newSymbol.set('');
        this.addStatus.set(null);
        this.reloadCoins();
      },
      error: (err) => {
        this.busy.set(false);
        this.saveError.set(
          err?.status === 400
            ? `"${symbol.toUpperCase()}" was not found on Yahoo Finance (or is already on the list).`
            : 'Could not add the coin.',
        );
      },
    });
  }

  async remove(c: CryptoCoin): Promise<void> {
    const ok = await this.notifications.confirm(`Remove ${c.name || c.symbol} from the watchlist?`,
      { confirmLabel: 'Remove', cancelLabel: 'Keep' });
    if (!ok) return;
    this.api.deleteCrypto(c.id).subscribe({
      next: () => { this.reloadCoins(); this.notifications.success(`${c.name || c.symbol} removed from watchlist`); },
      error: () => this.notifications.error('Could not remove the coin.'),
    });
  }

  private reloadCoins(): void {
    this.api.cryptoCoins().subscribe({
      next: (list) => this.coins.set(list),
      error: () => this.loadError.set('Could not load the crypto watchlist.'),
    });
  }

  isToday(asOf: string): boolean {
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    return asOf.startsWith(today);
  }

  money(value: number | null | undefined): string {
    if (value === null || value === undefined) return '—';
    return value.toLocaleString('en-US', {
      style: 'currency', currency: 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: value < 1 ? 6 : 2,
    });
  }

  signedMoney(value: number | null | undefined): string {
    if (value === null || value === undefined) return '—';
    return (value >= 0 ? '+' : '−') + this.money(Math.abs(value));
  }

  qty(value: number | null | undefined): string {
    if (value === null || value === undefined) return '—';
    return value.toLocaleString('en-US', { maximumFractionDigits: 8 });
  }
}