import { Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ApiService } from '../../core/api.service';
import { AppTopbarComponent } from '../../core/topbar.component';
import { AccountView, HoldingView, MarketQuote } from '../../core/models';

/** One position: stored (last close) vs live quote, with the deltas. */
interface LiveRow {
  h: HoldingView;
  quote: MarketQuote | null;
  livePrice: number | null;
  /** qty × stored price — the page's starting point before any refresh. */
  storedValue: number | null;
  /** live value when quoted, else the stored value. */
  value: number | null;
  /** (live − stored) × qty — only when a live quote exists. */
  valueDelta: number | null;
  /** live − stored per share — only when a live quote exists. */
  shareDelta: number | null;
  shareDeltaPct: number | null;
  cash: boolean;
}

/** One account's positions with its live/stored subtotals. */
interface LiveGroup {
  accountId: number;
  accountName: string;
  rows: LiveRow[];
  /** Effective value of the stock positions (cash-equivalents excluded). */
  stockTotal: number;
  cashTotal: number;
  /** Σ valueDelta over the quoted stock positions (0 when none quoted). */
  delta: number;
  quotedCount: number;
  /** Distinct symbols to ask for on a per-account refresh. */
  symbols: string[];
}

/**
 * Live snapshot page — every STOCK position across all portfolios, starting
 * at the last stored closing values. Nothing is fetched automatically: press
 * "Refresh all" or a single account's refresh to pull live prices (Finnhub
 * first, Yahoo fallback), and the page then shows the live-vs-stored delta
 * per position, per account, and in the headline. Crypto-exchange accounts
 * and cash-classified positions are excluded (the Crypto page owns crypto).
 * Display-only: nothing is ever saved.
 */
@Component({
  selector: 'app-live-snapshot',
  imports: [AppTopbarComponent, CommonModule],
  template: `
    <app-topbar />

    <main>
      <div class="head">
        <h1>Live snapshot</h1>
        <button class="ghost" (click)="refreshAll()" [disabled]="busy()">
          {{ busy() ? 'Fetching…' : '⟳ Refresh all' }}
        </button>
      </div>
      <p class="muted note">
        Opens at your <strong>last stored closing values</strong> — nothing is fetched
        automatically. Press <strong>⟳ Refresh all</strong>, or a single account's refresh,
        to pull live prices (Finnhub first, Yahoo fallback); the <strong>Δ</strong> columns
        then compare live vs stored. <strong>Nothing is saved</strong> — stored prices,
        positions and net worth are untouched. Cash positions and crypto are excluded.
      </p>

      @if (loadError()) { <p class="error">{{ loadError() }}</p> }

      <section class="cards">
        <div class="card">
          <span class="label">Previous snapshot</span>
          <span class="value">{{ money(storedTotal()) }}</span>
          <span class="sub">stored · last close — {{ positionCount() }} positions across {{ groups().length }} accounts</span>
        </div>
        <div class="card highlight">
          <span class="label">Live snapshot</span>
          <span class="value">{{ hasLive() ? money(liveTotal()) : '—' }}</span>
          <span class="sub">
            @if (hasLive()) {
              fetched {{ fetchedAt() }} · {{ sourceCounts().f }} via Finnhub · {{ sourceCounts().y }} via Yahoo
            } @else {
              press ⟳ Refresh all — or an account's ⟳ Refresh — to pull live prices
            }
            @if (grandCash() > 0) { · {{ money(grandCash()) }} cash excluded }
          </span>
        </div>
        <div class="card">
          <span class="label">Difference</span>
          @if (hasLive() && quotedCount() > 0) {
            <span class="value" [class.positive]="headlineDelta() >= 0" [class.negative]="headlineDelta() < 0">
              {{ signedMoney(headlineDelta()) }}
            </span>
            <span class="sub">
              {{ headlineDeltaPct() >= 0 ? '+' : '' }}{{ headlineDeltaPct().toFixed(2) }}% vs stored
              · on {{ quotedCount() }} quoted position{{ quotedCount() === 1 ? '' : 's' }}
            </span>
          } @else {
            <span class="value">—</span>
            <span class="sub">refresh to compare live vs stored</span>
          }
        </div>
      </section>

      <p class="estimate-note">
        ⚠️ <strong>Estimates, not statements</strong> — values combine stored closing
        prices with live quotes that can lag or differ from what your institution
        books. Verify important figures against your institution.
      </p>

      @for (g of groups(); track g.accountId) {
        <section class="table-card">
          <div class="group-head">
            <h2>{{ g.accountName }}</h2>
            <div class="group-right">
              @if (g.quotedCount > 0) {
                <span class="group-delta" [class.up]="g.delta >= 0" [class.down]="g.delta < 0">
                  Δ {{ signedMoney(g.delta) }}
                </span>
              }
              <span class="group-total">{{ money(g.stockTotal) }}</span>
              <button class="chip refresh sm"
                      [disabled]="accountBusyIds().has(g.accountId) || !g.symbols.length"
                      (click)="refreshAccount(g)">
                {{ accountBusyIds().has(g.accountId) ? '⟳ …' : '⟳ Refresh' }}
              </button>
            </div>
          </div>
          <table>
            <thead>
              <tr>
                <th>Symbol</th><th>Name</th>
                <th class="right">Qty</th>
                <th class="right">Stored px</th>
                <th class="right">Live px</th>
                <th class="right">Δ/share</th>
                <th class="right">Day</th>
                <th class="right">Value</th>
              </tr>
            </thead>
            <tbody>
              @for (r of g.rows; track r.h.id) {
                <tr>
                  <td class="symbol">
                    {{ r.h.symbol || '—' }}
                    @if (r.cash) { <span class="cash-badge">cash</span> }
                  </td>
                  <td class="muted name-cell">{{ r.h.securityName || r.quote?.name || '—' }}</td>
                  <td class="right num">{{ qty(r.h.quantity) }}</td>
                  <td class="right num muted">{{ money(r.h.price) }}</td>
                  <td class="right num">
                    {{ r.livePrice !== null ? money(r.livePrice) : '—' }}
                    @if (r.quote?.source) {
                      <span class="src-badge" [class.fh]="r.quote!.source === 'finnhub'"
                            [title]="r.quote!.source === 'finnhub' ? 'Live price via Finnhub' : 'Live price via Yahoo Finance (Finnhub fallback)'">
                        {{ r.quote!.source === 'finnhub' ? 'F' : 'Y' }}
                      </span>
                    }
                  </td>
                  <td class="right num"
                      [class.positive]="(r.shareDelta ?? 0) >= 0"
                      [class.negative]="(r.shareDelta ?? 0) < 0">
                    @if (r.shareDelta !== null) {
                      {{ signedMoney(r.shareDelta) }}
                      @if (r.shareDeltaPct !== null) {
                        <span class="muted small-note">({{ r.shareDeltaPct >= 0 ? '+' : '' }}{{ r.shareDeltaPct.toFixed(2) }}%)</span>
                      }
                    } @else { — }
                  </td>
                  <td class="right num"
                      [class.positive]="(r.quote?.changePct ?? 0) >= 0"
                      [class.negative]="(r.quote?.changePct ?? 0) < 0">
                    @if (r.quote?.changePct !== null && r.quote?.changePct !== undefined) {
                      {{ r.quote!.changePct! >= 0 ? '+' : '' }}{{ r.quote!.changePct!.toFixed(2) }}%
                    } @else { — }
                  </td>
                  <td class="right num strong">
                    {{ r.value !== null ? money(r.value) : '—' }}
                    @if (r.valueDelta !== null && r.valueDelta !== 0) {
                      <div class="value-delta" [class.positive]="r.valueDelta >= 0" [class.negative]="r.valueDelta < 0">
                        Δ {{ signedMoney(r.valueDelta) }}
                      </div>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </section>
      }

      @if (!groups().length && !loadError()) {
        <section class="table-card"><p class="muted">No positions yet — link or add an investment account first.</p></section>
      }
    </main>
  `,
  styles: `
    :host { display: block; padding: 1rem 1.5rem 3rem; }
    .head { display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap; }
    h1 { font-size: 1.3rem; margin: 0; }
    .note { font-size: 0.85rem; margin: 0.4rem 0 1.25rem; max-width: 54rem; }
    /* Dashboard-style top panel: previous · live · difference */
    .cards {
      display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: 1rem; margin-bottom: 1.25rem;
    }
    .card {
      background: var(--surface); border-radius: 12px; padding: 1.25rem;
      display: flex; flex-direction: column; gap: 0.4rem;
      box-shadow: 0 2px 12px rgb(0 0 0 / 0.06);
    }
    .card.highlight { background: var(--accent); color: var(--on-accent); }
    .card.highlight .label { color: var(--on-accent); opacity: 0.8; }
    .card.highlight .sub { color: var(--on-accent); opacity: 0.75; }
    .label { font-size: 0.85rem; color: var(--muted); }
    .value { font-size: 1.6rem; font-weight: 700; font-variant-numeric: tabular-nums; }
    /* Estimate disclaimer under the headline cards (2026-12-20), same voice
       as the dashboard's note */
    .estimate-note {
      color: var(--muted); font-size: 0.78rem; line-height: 1.55;
      margin: 0 0 1.25rem; max-width: 68rem;
    }
    .card .sub { font-size: 0.72rem; color: var(--muted); }
    .table-card {
      background: var(--surface); border-radius: 12px; padding: 0.75rem 1.25rem 1rem;
      box-shadow: 0 2px 12px rgb(0 0 0 / 0.06); margin-bottom: 1.25rem;
    }
    .group-head {
      display: flex; justify-content: space-between; align-items: center; gap: 1rem;
      flex-wrap: wrap; margin: 0.3rem 0 0.5rem;
    }
    .group-head h2 { font-size: 0.95rem; margin: 0; }
    .group-right { display: flex; align-items: center; gap: 0.75rem; flex-wrap: wrap; }
    .group-total { font-weight: 800; font-variant-numeric: tabular-nums; }
    .group-delta { font-size: 0.8rem; font-weight: 700; font-variant-numeric: tabular-nums; }
    .group-delta.up { color: var(--gain); }
    .group-delta.down { color: var(--loss); }
    table { width: 100%; border-collapse: collapse; }
    /* Desktop: fixed shared column geometry so every account table lines up
       (auto layout sizes each table from its own content and the numeric
       columns drift); Name column absorbs the slack and the table spans the
       full content width (2026-12-20: pixel cap removed). Mobile keeps auto
       + scroll. */
    @media (min-width: 900px) {
      .table-card > table { table-layout: fixed; }
      .table-card > table th:nth-child(1) { width: 9rem; }    /* Symbol */
      .table-card > table th:nth-child(3) { width: 6.5rem; }  /* Qty */
      .table-card > table th:nth-child(4) { width: 7rem; }    /* Stored px */
      .table-card > table th:nth-child(5) { width: 7rem; }    /* Live px */
      .table-card > table th:nth-child(6) { width: 7rem; }    /* Δ/share */
      .table-card > table th:nth-child(7) { width: 6.5rem; }  /* Day */
      .table-card > table th:nth-child(8) { width: 8.5rem; }  /* Value */
    }
    th, td { text-align: left; padding: 0.45rem 0.4rem; border-bottom: 1px solid var(--border); font-size: 0.88rem; }
    th { color: var(--muted); font-size: 0.7rem; text-transform: uppercase; letter-spacing: 0.03em; }
    .right { text-align: right; }
    .num { font-variant-numeric: tabular-nums; }
    .strong { font-weight: 700; }
    .symbol { font-weight: 700; white-space: nowrap; }
    /* No max-width: the fixed-layout column already bounds the cell on
       desktop, and a rem cap would strand whitespace on wide screens.
       Ellipsis still truncates at the column edge. */
    .name-cell { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .muted { color: var(--muted); }
    .small-note { font-size: 0.72rem; }
    .positive { color: var(--gain); }
    .negative { color: var(--loss); }
    .value-delta { font-size: 0.72rem; font-weight: 700; font-variant-numeric: tabular-nums; }
    .error { color: var(--danger); font-size: 0.85rem; }
    .cash-badge {
      font-size: 0.62rem; border-radius: 999px; padding: 0.05rem 0.4rem; margin-left: 0.3rem;
      background: #e2e8f0; color: #334155; text-transform: uppercase; font-weight: 700; vertical-align: middle;
    }
    .src-badge {
      font-size: 0.58rem; border-radius: 999px; padding: 0.02rem 0.32rem; margin-left: 0.25rem;
      background: #e2e8f0; color: #475569; font-weight: 700; vertical-align: middle;
    }
    .src-badge.fh { background: rgb(var(--accent-rgb) / 0.14); color: var(--accent); }
    button.ghost {
      padding: 0.35rem 0.8rem; border: 1px solid var(--accent); border-radius: 8px;
      background: none; color: var(--accent); cursor: pointer; font-size: 0.85rem;
    }
    button.ghost:disabled { opacity: 0.5; cursor: default; }
    .chip.refresh {
      padding: 0.25rem 0.65rem; border: 1px solid var(--accent); border-radius: 999px;
      background: none; color: var(--accent); cursor: pointer; font-size: 0.75rem; font-weight: 600;
    }
    .chip.refresh:disabled { opacity: 0.5; cursor: default; }
    /* Mobile: keep symbols on one line; the table scrolls inside its card */
    @media (max-width: 899px) {
      td.symbol, th { white-space: nowrap; }
    }
  `,
})
export class LiveSnapshotComponent {
  private readonly api = inject(ApiService);

  readonly holdings = signal<HoldingView[]>([]);
  readonly accounts = signal<AccountView[]>([]);
  /** Live quotes — EMPTY until the user asks for a refresh (no auto-fetch). */
  readonly quotes = signal<MarketQuote[]>([]);
  readonly busy = signal(false);
  readonly accountBusyIds = signal<ReadonlySet<number>>(new Set());
  readonly fetchedAt = signal('');
  readonly loadError = signal<string | null>(null);

  /** Crypto-exchange accounts live on the Crypto page — never here. */
  private readonly cryptoAccountIds = computed(() =>
    new Set(this.accounts()
      .filter((a) => a.subtype === 'crypto exchange' || a.investmentCategory === 'Crypto')
      .map((a) => a.id)));

  constructor() {
    this.load();
  }

  /** Positions + accounts only — quotes are NEVER fetched automatically. */
  load(): void {
    this.loadError.set(null);
    this.api.accountsAll().subscribe({
      next: (list) => this.accounts.set(list),
      error: () => this.accounts.set([]),
    });
    this.api.holdings().subscribe({
      next: (list) => {
        this.holdings.set(list);
        this.loadError.set(null);
      },
      error: () => this.loadError.set('Could not load positions — is the backend running?'),
    });
  }

  /** Pull live quotes for the WHOLE tracked universe. */
  refreshAll(): void {
    this.busy.set(true);
    this.api.quotes().subscribe({
      next: (qs) => {
        this.quotes.set(qs);
        this.fetchedAt.set(new Date().toLocaleTimeString());
        this.busy.set(false);
      },
      error: () => this.busy.set(false),
    });
  }

  /** Pull live quotes for ONE account's symbols and merge them in. */
  refreshAccount(g: LiveGroup): void {
    if (!g.symbols.length || this.accountBusyIds().has(g.accountId)) return;
    this.accountBusyIds.update((s) => new Set(s).add(g.accountId));
    this.api.quotes(g.symbols).subscribe({
      next: (qs) => {
        this.mergeQuotes(qs);
        this.accountBusyIds.update((s) => {
          const next = new Set(s);
          next.delete(g.accountId);
          return next;
        });
      },
      error: () => {
        this.accountBusyIds.update((s) => {
          const next = new Set(s);
          next.delete(g.accountId);
          return next;
        });
      },
    });
  }

  private mergeQuotes(incoming: MarketQuote[]): void {
    const bySymbol = new Map<string, MarketQuote>();
    for (const q of this.quotes()) {
      if (q.symbol) bySymbol.set(q.symbol.toUpperCase(), q);
    }
    for (const q of incoming) {
      if (q.symbol) bySymbol.set(q.symbol.toUpperCase(), q);
    }
    this.quotes.set([...bySymbol.values()]);
    this.fetchedAt.set(new Date().toLocaleTimeString());
  }

  /** Same cash-equivalent rule as the rest of the app. */
  private isCash(h: HoldingView): boolean {
    return !!(h.cash || h.cashAuto || h.securityType === 'cash');
  }

  readonly groups = computed<LiveGroup[]>(() => {
    const quoteBySymbol = new Map<string, MarketQuote>();
    for (const q of this.quotes()) {
      if (q.symbol) quoteBySymbol.set(q.symbol.toUpperCase(), q);
    }
    const byAccount = new Map<number, LiveGroup>();
    const cryptoIds = this.cryptoAccountIds();
    for (const h of this.holdings()) {
      if (cryptoIds.has(h.accountId)) continue; // the Crypto page owns these
      let g = byAccount.get(h.accountId);
      if (!g) {
        g = {
          accountId: h.accountId,
          accountName: h.accountName ?? 'Account #' + h.accountId,
          rows: [], stockTotal: 0, cashTotal: 0, delta: 0, quotedCount: 0, symbols: [],
        };
        byAccount.set(h.accountId, g);
      }
      const sym = h.symbol ? h.symbol.toUpperCase() : null;
      const quote = sym ? quoteBySymbol.get(sym) ?? null : null;
      const livePrice = quote?.price ?? null;
      const cash = this.isCash(h);
      const qty = h.quantity;
      // Stored value: qty × stored price, falling back to the API's total.
      const storedValue = qty !== null && h.price !== null
        ? qty * h.price
        : h.totalValue;
      let value: number | null = null;
      let valueDelta: number | null = null;
      let shareDelta: number | null = null;
      let shareDeltaPct: number | null = null;
      if (livePrice !== null && qty !== null) {
        value = livePrice * qty;
        if (h.price !== null) {
          shareDelta = livePrice - h.price;
          shareDeltaPct = h.price !== 0 ? (shareDelta / h.price) * 100 : null;
          valueDelta = shareDelta * qty;
        }
      } else {
        value = storedValue;
      }
      g.rows.push({ h, quote, livePrice, storedValue, value, valueDelta, shareDelta, shareDeltaPct, cash });
      if (sym && !g.symbols.includes(sym)) g.symbols.push(sym);
      if (value !== null) {
        if (cash) {
          g.cashTotal += value;
        } else {
          g.stockTotal += value;
          if (quote && valueDelta !== null) {
            g.delta += valueDelta;
            g.quotedCount++;
          }
        }
      }
    }
    const out = [...byAccount.values()];
    for (const g of out) {
      g.rows.sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
    }
    return out.sort((a, b) => b.stockTotal - a.stockTotal);
  });

  readonly hasLive = computed(() => this.quotes().length > 0);

  /** Σ stored values (non-cash) — the page's starting point. */
  readonly storedTotal = computed(() =>
    this.groups().reduce((s, g) => s + g.rows
      .filter((r) => !r.cash && r.storedValue !== null)
      .reduce((x, r) => x + (r.storedValue ?? 0), 0), 0));

  /** Σ effective values (live where quoted, stored elsewhere; non-cash). */
  readonly liveTotal = computed(() =>
    this.groups().reduce((s, g) => s + g.stockTotal, 0));

  readonly grandCash = computed(() => this.groups().reduce((s, g) => s + g.cashTotal, 0));
  readonly positionCount = computed(() =>
    this.groups().reduce((s, g) => s + g.rows.filter((r) => !r.cash).length, 0));

  /** Headline Δ = quoted live total − the same positions' stored total. */
  readonly quotedCount = computed(() =>
    this.groups().reduce((s, g) => s + g.quotedCount, 0));

  /** Σ of every quoted position's (live − stored) value delta. */
  readonly headlineDelta = computed(() =>
    this.groups().reduce((s, g) => s + g.delta, 0));

  readonly headlineDeltaPct = computed(() => {
    let quotedStored = 0;
    for (const g of this.groups()) {
      for (const r of g.rows) {
        if (!r.cash && r.quote && r.storedValue !== null) quotedStored += r.storedValue;
      }
    }
    return quotedStored > 0 ? (this.headlineDelta() / quotedStored) * 100 : 0;
  });

  /** How many priced positions came from each feed. */
  readonly sourceCounts = computed(() => {
    let f = 0;
    let y = 0;
    for (const g of this.groups()) {
      for (const r of g.rows) {
        if (r.quote?.source === 'finnhub') f++;
        else if (r.quote?.source === 'yahoo') y++;
      }
    }
    return { f, y };
  });

  money(value: number | null | undefined): string {
    if (value === null || value === undefined) return '—';
    return value.toLocaleString('en-US', {
      style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2,
    });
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