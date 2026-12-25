import { Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../../core/api.service';
import { NotificationService } from '../../core/notification.service';
import { AppTopbarComponent } from '../../core/topbar.component';
import { MetalLiveQuote, MetalView } from '../../core/models';

/**
 * Precious-metals ledger: line-item purchases/sales in troy oz or grams,
 * average-cost basis, realized + unrealized P&L. Priced daily in the nightly
 * after-close refresh like trading days. Current value counts toward net worth; metals are
 * excluded from the dashboard's "investment net worth" figure.
 */
@Component({
  selector: 'app-metals',
  imports: [AppTopbarComponent, CommonModule, FormsModule],
  template: `
    <app-topbar />

    <main>
      <h1>Precious metals</h1>
      <p class="muted note">
        Line-item ledger — record each purchase and sale in troy oz or grams.
        Cost basis uses average cost; P&amp;L updates with the nightly after-close price refresh.
        The current value of your holdings <strong>counts toward net worth</strong> (but is excluded
        from the dashboard's “investment net worth” figure).
        There is no file import for metals: track a metal first, then log each buy/sell on its card.
      </p>

      @if (loadError()) { <p class="error">{{ loadError() }}</p> }
      @if (saveError()) { <p class="error">{{ saveError() }}</p> }

      @if (!metals().length) {
        <section class="table-card add-first">
          <h3>+ Add your first metal</h3>
          <p class="muted small" style="margin: 0 0 0.5rem">
            Type a symbol (<strong>GC=F</strong> gold, <strong>SI=F</strong> silver, <strong>PL=F</strong> platinum,
            <strong>HG=F</strong> copper) or a name — the box fills with the exact Yahoo symbol and a year of
            price history backfills automatically. Purchase/sale entry forms appear on the metal's card below.
          </p>
          <div class="add-form">
            <label>Symbol<input type="text" [ngModel]="addSymbol()" (ngModelChange)="onAddSymbolInput($event)"
                                placeholder="GC=F, SI=F, PL=F — or a name" (keyup.enter)="add()" />
            </label>
            <button (click)="add()" [disabled]="busy() || !addSymbol().trim()">Add</button>
          </div>
          @if (addStatus(); as st) {
            <p class="small" style="margin: 0.4rem 0 0"
               [class.muted]="st.checking"
               [class.positive]="!st.checking && st.ok"
               [class.negative]="!st.checking && !st.ok">
              {{ st.text }}
            </p>
          }
        </section>
      }

      <section class="toolbar">
        <button class="chip refresh" (click)="takeSnapshot()" [disabled]="snapBusy()"
                title="Fetch a one-time live price snapshot (nothing is stored)">
          {{ snapBusy() ? 'Snapshot…' : '⟳ Live price snapshot' }}
        </button>
        @if (snapshotTime(); as st) { <span class="muted small">fetched {{ st }}</span> }
      </section>

      @if (liveQuotes(); as lq) {
        <section class="table-card snapshot">
          <h2>Live snapshot
            <span class="muted small" style="font-weight: 400">· one-time fetch — stored daily prices are untouched</span>
          </h2>
          <table>
            <thead>
              <tr>
                <th>Metal</th>
                <th class="right">Live price</th>
                <th class="right">Day</th>
                <th class="right">As of (ET)</th>
                <th class="right">Holding</th>
                <th class="right">Value at live</th>
                <th class="right">vs avg cost</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              @for (q of lq; track q.metalId) {
                <tr>
                  <td>
                    <span class="symbol">{{ q.name || q.symbol }}</span>
                    <span class="muted small"> {{ q.symbol }}</span>
                  </td>
                  <td class="right num">{{ money(q.livePrice) }}</td>
                  <td class="right num"
                      [class.positive]="(q.changePct ?? 0) >= 0"
                      [class.negative]="(q.changePct ?? 0) < 0">
                    @if (q.changePct !== null) {
                      {{ q.changePct >= 0 ? '+' : '' }}{{ q.changePct.toFixed(2) }}%
                    } @else { — }
                  </td>
                  <td class="right muted small nowrap">
                    {{ q.asOf ? (q.asOf | date: 'h:mm a') : '—' }}
                    @if (asOfBadge(q)) {
                      <span class="fresh-badge" [class.live]="asOfBadge(q) === 'live'">{{ asOfBadge(q) }}</span>
                    }
                  </td>
                  <td class="right num">{{ q.holdingOz !== null ? qty(q.holdingOz) + ' oz' : '—' }}</td>
                  <td class="right num">{{ q.valueAtLive !== null ? money(q.valueAtLive) : '—' }}</td>
                  <td class="right num"
                      [class.positive]="(q.unrealizedVsAvgCost ?? 0) >= 0"
                      [class.negative]="(q.unrealizedVsAvgCost ?? 0) < 0">
                    {{ q.unrealizedVsAvgCost !== null ? signedMoney(q.unrealizedVsAvgCost) : '—' }}
                  </td>
                  <td></td>
                </tr>
              }
            </tbody>
          </table>
          <p class="muted small">
            Press the button again for fresher numbers.
            <button class="chip clear" style="margin-left: 0.5rem" (click)="liveQuotes.set(null)">✕ Dismiss</button>
          </p>
        </section>
      }

      <section class="table-card summary">
        <div class="stats">
          <div class="stat">
            <span class="stat-label">Current value</span>
            <span class="stat-value big">{{ money(totalValue()) }}</span>
          </div>
          <div class="stat">
            <span class="stat-label">Total cost</span>
            <span class="stat-value">{{ money(totalCost()) }}</span>
          </div>
          <div class="stat">
            <span class="stat-label">Unrealized P&amp;L</span>
            <span class="stat-value"
                  [class.positive]="totalUnrealized() >= 0"
                  [class.negative]="totalUnrealized() < 0">
              {{ signedMoney(totalUnrealized()) }}
            </span>
          </div>
          <div class="stat">
            <span class="stat-label">Realized P&amp;L</span>
            <span class="stat-value"
                  [class.positive]="totalRealized() >= 0"
                  [class.negative]="totalRealized() < 0">
              {{ signedMoney(totalRealized()) }}
            </span>
          </div>
        </div>
        @if (metals().length) {
          <table class="breakdown">
            <thead>
              <tr>
                <th>Metal</th>
                <th class="right">Holding</th>
                <th class="right">Avg cost/oz</th>
                <th class="right">Value</th>
                <th class="right">Unrealized</th>
                <th class="right">Realized</th>
              </tr>
            </thead>
            <tbody>
              @for (m of metals(); track m.id) {
                <tr>
                  <td>
                    <span class="symbol">{{ m.name || m.symbol }}</span>
                    <span class="muted small"> {{ m.symbol }}</span>
                  </td>
                  <td class="right num">{{ fmtOzG(m.currentOz) }}</td>
                  <td class="right num muted">{{ moneyPerOzG(m.avgCostPerOz) }}</td>
                  <td class="right num">{{ money(m.currentValue) }}</td>
                  <td class="right num"
                      [class.positive]="(m.unrealizedPL ?? 0) >= 0"
                      [class.negative]="(m.unrealizedPL ?? 0) < 0">
                    {{ m.unrealizedPL !== null ? signedMoney(m.unrealizedPL) : '—' }}
                  </td>
                  <td class="right num"
                      [class.positive]="(m.realizedPL ?? 0) >= 0"
                      [class.negative]="(m.realizedPL ?? 0) < 0">
                    {{ m.realizedPL !== null ? signedMoney(m.realizedPL) : '—' }}
                  </td>
                </tr>
              }
            </tbody>
          </table>
        }
      </section>

      @for (m of metals(); track m.id) {
        <section class="table-card metal-card">
          <div class="metal-head">
            <div>
              <h2>{{ m.name || m.symbol }}
                <span class="muted small">{{ m.symbol }} ·
                  <span [class.positive]="(m.dailyChangePct ?? 0) >= 0"
                        [class.negative]="(m.dailyChangePct ?? 0) < 0">
                    {{ m.dailyChangePct !== null ? (m.dailyChangePct >= 0 ? '+' : '') + m.dailyChangePct.toFixed(2) + '%' : '—' }}
                  </span>
                </span>
              </h2>
              <div class="metal-stats">
                <span class="muted small">holding <strong>{{ fmtOzG(m.currentOz) }}</strong></span>
                <span class="muted small">avg cost <strong>{{ moneyPerOzG(m.avgCostPerOz) }}</strong></span>
                <span class="muted small">price <strong>{{ moneyPerOzG(m.price) }}</strong> <span class="faint">({{ m.priceDate || '—' }})</span></span>
                <span class="muted small">value <strong>{{ money(m.currentValue) }}</strong></span>
                <span class="small" [class.positive]="(m.unrealizedPL ?? 0) >= 0" [class.negative]="(m.unrealizedPL ?? 0) < 0">
                  unrealized {{ m.unrealizedPL !== null ? signedMoney(m.unrealizedPL)
                    + (m.unrealizedPLPct !== null ? ' (' + (m.unrealizedPLPct >= 0 ? '+' : '') + m.unrealizedPLPct.toFixed(2) + '%)' : '') : '—' }}
                </span>
                <span class="small" [class.positive]="(m.realizedPL ?? 0) >= 0" [class.negative]="(m.realizedPL ?? 0) < 0">
                  realized {{ m.realizedPL !== null ? signedMoney(m.realizedPL) : '—' }}
                </span>
              </div>
            </div>
            <button class="icon-btn danger" title="Remove metal (and its ledger)" (click)="removeMetal(m)">✕</button>
          </div>

          @if (m.transactions && m.transactions.length) {
            <table class="ledger">
              <thead>
                <tr>
                  <th>Date</th><th>Type</th><th>Description</th>
                  <th class="right">Quantity</th>
                  <th class="right">{{ 'Amount' }}</th>
                  <th class="right">Cost /oz·g</th>
                  <th class="right">Realized</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                @for (t of m.transactions ?? []; track t.kind + t.id) {
                  <tr>
                    <td class="nowrap">{{ t.date }}</td>
                    <td>
                      <span class="kind" [class.buy]="t.kind === 'purchase'" [class.sell]="t.kind === 'sale'">
                        {{ t.kind === 'purchase' ? 'BUY' : 'SELL' }}
                      </span>
                    </td>
                    <td>{{ t.description || '—' }}</td>
                    <td class="right num">
                      @if (txnQtyLines(t.quantity, t.unit); as q) {
                        <span class="stack-line">{{ q.oz }}</span>
                        <span class="stack-line sub">{{ q.g }}</span>
                      } @else {
                        —
                      }
                    </td>
                    <td class="right num">{{ t.amount !== null ? money(t.amount) : '—' }}</td>
                    <td class="right muted num">
                      @if (costLines(t.costPerOz); as c) {
                        <span class="stack-line">{{ c.oz }}</span>
                        <span class="stack-line sub">{{ c.g }}</span>
                      } @else {
                        —
                      }
                    </td>
                    <td class="right num"
                        [class.positive]="(t.realizedPL ?? 0) >= 0"
                        [class.negative]="(t.realizedPL ?? 0) < 0">
                      {{ t.realizedPL !== null ? signedMoney(t.realizedPL) : '—' }}
                    </td>
                    <td class="right">
                      <button class="icon-btn danger"
                              [title]="t.kind === 'purchase' ? 'Delete purchase' : 'Delete sale'"
                              (click)="removeTxn(m, t)">✕</button>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          } @else {
            <p class="muted small">No purchases or sales recorded yet.</p>
          }

          <div class="entry-forms">
            <div class="entry-form">
              <h4>+ Purchase</h4>
              <label>Qty <input type="number" step="0.0001" [ngModel]="buyQty(m.id).qty" (ngModelChange)="setBuy(m.id, 'qty', $event)" placeholder="1" /></label>
              <label>Unit
                <select [ngModel]="buyQty(m.id).unit" (ngModelChange)="setBuy(m.id, 'unit', $event)">
                  <option value="oz">troy oz</option>
                  <option value="g">grams</option>
                </select>
              </label>
              <label>Date <input type="date" [ngModel]="buyQty(m.id).date" (ngModelChange)="setBuy(m.id, 'date', $event)" /></label>
              <label>Description <input type="text" [ngModel]="buyQty(m.id).desc" (ngModelChange)="setBuy(m.id, 'desc', $event)" placeholder="1 oz bar, Scottsdale…" /></label>
              <label>Paid ($) <input type="number" step="0.01" [ngModel]="buyQty(m.id).total" (ngModelChange)="setBuy(m.id, 'total', $event)" placeholder="optional" /></label>
              <button (click)="addPurchase(m)" [disabled]="busy()">Add</button>
            </div>
            <div class="entry-form">
              <h4>+ Sale</h4>
              <label>Qty <input type="number" step="0.0001" [ngModel]="sellQty(m.id).qty" (ngModelChange)="setSell(m.id, 'qty', $event)" placeholder="1" /></label>
              <label>Unit
                <select [ngModel]="sellQty(m.id).unit" (ngModelChange)="setSell(m.id, 'unit', $event)">
                  <option value="oz">troy oz</option>
                  <option value="g">grams</option>
                </select>
              </label>
              <label>Date <input type="date" [ngModel]="sellQty(m.id).date" (ngModelChange)="setSell(m.id, 'date', $event)" /></label>
              <label>Description <input type="text" [ngModel]="sellQty(m.id).desc" (ngModelChange)="setSell(m.id, 'desc', $event)" placeholder="sold to dealer…" /></label>
              <label>Proceeds ($) <input type="number" step="0.01" [ngModel]="sellQty(m.id).total" (ngModelChange)="setSell(m.id, 'total', $event)" placeholder="optional" /></label>
              <button (click)="addSale(m)" [disabled]="busy()">Add</button>
            </div>
          </div>
        </section>
      }

      <section class="table-card">
        <h3>Track another metal</h3>
        <p class="muted small" style="margin: 0 0 0.5rem">
          New metal? Its purchase/sale forms appear on the card below once added.
        </p>
        <div class="add-form">
          <label>Symbol<input type="text" [ngModel]="addSymbol()" (ngModelChange)="onAddSymbolInput($event)"
                              placeholder="GC=F, SI=F, PL=F — or a name" (keyup.enter)="add()" />
          </label>
          <button (click)="add()" [disabled]="busy() || !addSymbol().trim()">Add</button>
        </div>
        @if (addStatus(); as st) {
          <p class="small" style="margin: 0.4rem 0 0"
             [class.muted]="st.checking"
             [class.positive]="!st.checking && st.ok"
             [class.negative]="!st.checking && !st.ok">
            {{ st.text }}
          </p>
        }
        <p class="muted small">Type a name or symbol — the box fills with the exact Yahoo symbol. History backfills automatically.</p>
      </section>
    </main>
  `,
  styles: `
    :host { display: block; padding: 1rem 1.5rem 3rem; }
    h1 { font-size: 1.3rem; margin: 0 0 0.3rem; }
    h3 { font-size: 0.9rem; margin: 0 0 0.5rem; }
    h4 { font-size: 0.8rem; margin: 0 0 0.4rem; color: var(--muted); text-transform: uppercase; letter-spacing: 0.03em; }
    .note { font-size: 0.85rem; margin: 0 0 1rem; max-width: 48rem; }
    .toolbar { display: flex; align-items: center; gap: 0.6rem; flex-wrap: wrap; margin-bottom: 1rem; }
    .chip {
      padding: 0.35rem 0.8rem; border: 1px solid var(--border); border-radius: 999px;
      background: var(--surface); color: var(--muted); font-size: 0.8rem; cursor: pointer;
    }
    .chip:hover { border-color: var(--accent); color: var(--accent); }
    .chip.refresh { color: var(--accent); border-color: var(--accent); }
    .chip.clear { color: var(--danger); border-color: var(--danger); }
    .chip:disabled { opacity: 0.5; cursor: default; }
    .fresh-badge {
      display: inline-block; margin-left: 0.35rem; padding: 0.02rem 0.4rem;
      font-size: 0.6rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em;
      color: var(--muted); border: 1px solid var(--border); border-radius: 999px;
    }
    .fresh-badge.live { color: #166534; background: #dcfce7; border-color: #dcfce7; }
    .snapshot { border: 1px solid rgb(var(--accent-rgb) / 0.35); margin-bottom: 1.25rem; }
    .snapshot h2 { font-size: 0.95rem; margin: 0.5rem 0; }
    .table-card {
      background: var(--surface); border-radius: 12px; padding: 0.75rem 1.25rem 1rem;
      box-shadow: 0 2px 12px rgb(0 0 0 / 0.06); margin-bottom: 1.25rem;
    }
    .stats { display: flex; gap: 2.5rem; flex-wrap: wrap; padding: 0.5rem 0 0.75rem; }
    .breakdown { margin-top: 0.25rem; }
    .breakdown th, .breakdown td { padding: 0.4rem 0.4rem; font-size: 0.85rem; }
    .stat { display: flex; flex-direction: column; gap: 0.15rem; }
    .stat-label { font-size: 0.72rem; text-transform: uppercase; color: var(--muted); }
    .stat-value { font-size: 1rem; font-weight: 700; font-variant-numeric: tabular-nums; }
    .stat-value.big { font-size: 1.4rem; }
    .metal-head {
      display: flex; justify-content: space-between; align-items: start; gap: 1rem;
      padding: 0.35rem 0 0.5rem;
    }
    .metal-head h2 { font-size: 1rem; margin: 0 0 0.3rem; }
    .metal-stats { display: flex; gap: 1.1rem; flex-wrap: wrap; align-items: baseline; }
    .faint { opacity: 0.7; }
    table { width: 100%; border-collapse: collapse; }
    /* Desktop: fixed shared column geometry across the gold/silver ledger
       tables so columns line up; Description absorbs slack; tables span the
       full content width (2026-12-20: pixel cap removed). */
    @media (min-width: 900px) {
      table.ledger { table-layout: fixed; }
      table.ledger td:nth-child(3) {
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      }
      table.ledger th:nth-child(1) { width: 7rem; }    /* Date */
      table.ledger th:nth-child(2) { width: 6.5rem; }  /* Type */
      table.ledger th:nth-child(4) { width: 7rem; }    /* Quantity */
      table.ledger th:nth-child(5) { width: 7.5rem; }  /* Amount */
      table.ledger th:nth-child(6) { width: 7.5rem; }  /* Cost /oz·g */
      table.ledger th:nth-child(7) { width: 8rem; }    /* Realized */
      table.ledger th:nth-child(8) { width: 3rem; }    /* actions */
    }
    th, td { text-align: left; padding: 0.45rem 0.4rem; border-bottom: 1px solid var(--border); font-size: 0.88rem; }
    th { color: var(--muted); font-size: 0.7rem; text-transform: uppercase; }
    .right { text-align: right; }
    .num { font-variant-numeric: tabular-nums; }
    /* Two-line ledger cells (quantity, cost/oz·g): primary value on top,
       converted value below as a muted sub-line */
    .stack-line { display: block; }
    .stack-line.sub { font-size: 0.75rem; color: var(--muted); }
    .muted { color: var(--muted); }
    .small { font-size: 0.78rem; }
    .positive { color: var(--gain); }
    .negative { color: var(--loss); }
    .error { color: var(--danger); }
    .nowrap { white-space: nowrap; }
    .kind {
      display: inline-block; padding: 0.05rem 0.5rem; border-radius: 999px;
      font-size: 0.65rem; font-weight: 700; letter-spacing: 0.04em;
    }
    .kind.buy { color: #166534; background: #dcfce7; }
    .kind.sell { color: #92400e; background: #fef3c7; }
    .entry-forms { display: flex; gap: 1.5rem; flex-wrap: wrap; margin-top: 0.75rem; }
    .entry-form {
      display: flex; gap: 0.5rem; flex-wrap: wrap; align-items: end;
      padding: 0.6rem 0.75rem 0.75rem; border: 1px solid var(--border); border-radius: 10px;
    }
    .entry-form label { display: flex; flex-direction: column; gap: 0.2rem; font-size: 0.72rem; color: var(--muted); }
    .entry-form input, .entry-form select {
      padding: 0.35rem 0.5rem; border: 1px solid var(--border); border-radius: 8px;
      font-size: 0.85rem; background: var(--bg);
    }
    .entry-form input[type="number"] { width: 6rem; }
    .entry-form input[type="text"] { width: 11rem; }
    .entry-form button {
      padding: 0.4rem 0.9rem; border: none; border-radius: 8px; background: var(--accent);
      color: var(--on-accent); font-size: 0.85rem; cursor: pointer;
    }
    .entry-form button:disabled { opacity: 0.5; cursor: default; }
    .icon-btn {
      background: none; border: none; cursor: pointer; color: var(--muted);
      font-size: 0.9rem; padding: 0.1rem 0.35rem;
    }
    .icon-btn:hover { color: var(--accent); }
    .icon-btn.danger:hover { color: var(--danger); }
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
export class MetalsComponent {
  private readonly api = inject(ApiService);
  private readonly notifications = inject(NotificationService);

  readonly metals = signal<MetalView[]>([]);
  readonly loadError = signal<string | null>(null);
  readonly saveError = signal<string | null>(null);
  readonly busy = signal(false);

  readonly addSymbol = signal('');
  readonly addStatus = signal<{ checking: boolean; ok: boolean; text: string } | null>(null);
  private addResolveTimer: ReturnType<typeof setTimeout> | null = null;

  /** Typing handler: resolve to the exact Yahoo symbol ~300ms after the last keystroke. */
  onAddSymbolInput(value: string): void {
    this.addSymbol.set(value);
    if (this.addResolveTimer) clearTimeout(this.addResolveTimer);
    const q = value.trim();
    if (!q) {
      this.addStatus.set(null);
      return;
    }
    this.addResolveTimer = setTimeout(() => this.resolveAddSymbol(q), 300);
  }

  private resolveAddSymbol(q: string): void {
    this.addStatus.set({ checking: true, ok: true, text: `Resolving "${q}" on Yahoo Finance…` });
    const queried = q.toUpperCase();
    this.api.resolveSymbol(q).subscribe({
      next: (r) => {
        const current = this.addSymbol().trim().toUpperCase();
        if (current !== queried && current !== r.symbol.toUpperCase()) return;
        if (r.valid) {
          this.addSymbol.set(r.symbol);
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

  // --- on-demand live snapshot (manual only, never polled/persisted) ---
  readonly liveQuotes = signal<MetalLiveQuote[] | null>(null);
  readonly snapBusy = signal(false);
  readonly snapshotTime = signal('');

  /** Per-metal entry-form state: metalId -> field bag. */
  readonly buys = signal<Record<number, BuyForm>>({});
  readonly sells = signal<Record<number, SellForm>>({});

  readonly totalValue = computed(() =>
    this.metals().reduce((s, m) => s + (m.currentValue ?? 0), 0));
  readonly totalCost = computed(() =>
    this.metals().reduce((s, m) => s + (m.totalCost ?? 0), 0));
  readonly totalUnrealized = computed(() =>
    this.metals().reduce((s, m) => s + (m.unrealizedPL ?? 0), 0));
  readonly totalRealized = computed(() =>
    this.metals().reduce((s, m) => s + (m.realizedPL ?? 0), 0));

  constructor() {
    this.load();
  }

  /** 'live' if the quote is from today, 'prev close' otherwise. */
  asOfBadge(q: MetalLiveQuote): string {
    if (!q.asOf) return '';
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    return q.asOf.startsWith(today) ? 'live' : 'prev close';
  }

  /** Fetch a one-time live price snapshot for all tracked metals. */
  takeSnapshot(): void {
    this.snapBusy.set(true);
    const note = this.notifications.loading('Fetching live metals prices…');
    this.api.metalLiveQuotes().subscribe({
      next: (quotes) => {
        this.liveQuotes.set(quotes);
        this.snapshotTime.set(new Date().toLocaleTimeString());
        this.snapBusy.set(false);
        this.notifications.update(note, 'success', `Metals snapshot ready — ${quotes.length} priced`);
        setTimeout(() => this.notifications.dismiss(note), 4000);
      },
      error: () => {
        this.snapBusy.set(false);
        this.saveError.set('Snapshot failed — is the backend running?');
        this.notifications.update(note, 'error', 'Snapshot failed — is the backend running?');
      },
    });
  }

  load(): void {
    this.api.metals().subscribe({
      next: (list) => {
        this.metals.set(list);
        this.loadError.set(null);
      },
      error: () => this.loadError.set('Could not load metals — is the backend running?'),
    });
  }

  // --- per-metal purchase/sale forms ---

  /** Stable empty-form constants — never allocate fresh objects in the template path. */
  private static readonly EMPTY_BUY: BuyForm = { qty: '', unit: 'oz', date: '', desc: '', total: '' };
  private static readonly EMPTY_SELL: SellForm = { qty: '', unit: 'oz', date: '', desc: '', total: '' };

  buyQty(id: number): BuyForm {
    return this.buys()[id] ?? MetalsComponent.EMPTY_BUY;
  }

  setBuy(id: number, field: keyof BuyForm, value: string): void {
    this.buys.update((all) => ({ ...all, [id]: { ...this.buyQty(id), [field]: value } }));
  }

  sellQty(id: number): SellForm {
    return this.sells()[id] ?? MetalsComponent.EMPTY_SELL;
  }

  setSell(id: number, field: keyof SellForm, value: string): void {
    this.sells.update((all) => ({ ...all, [id]: { ...this.sellQty(id), [field]: value } }));
  }

  addPurchase(m: MetalView): void {
    const f = this.buyQty(m.id);
    const quantity = Number(f.qty);
    if (!f.qty || Number.isNaN(quantity) || quantity <= 0) {
      this.saveError.set(`Enter a quantity for ${m.name || m.symbol}.`);
      return;
    }
    this.submit(() => this.api.addMetalPurchase(m.id, {
      quantity,
      unit: f.unit,
      purchaseDate: f.date || null,
      description: f.desc.trim() || null,
      purchaseTotal: f.total === '' ? null : Number(f.total),
    }), m.id);
  }

  addSale(m: MetalView): void {
    const f = this.sellQty(m.id);
    const quantity = Number(f.qty);
    if (!f.qty || Number.isNaN(quantity) || quantity <= 0) {
      this.saveError.set(`Enter a quantity for ${m.name || m.symbol}.`);
      return;
    }
    this.submit(() => this.api.addMetalSale(m.id, {
      quantity,
      unit: f.unit,
      saleDate: f.date || null,
      description: f.desc.trim() || null,
      proceeds: f.total === '' ? null : Number(f.total),
    }), m.id);
  }

  async removeTxn(m: MetalView, t: { id: number; kind: string }): Promise<void> {
    const what = t.kind === 'purchase' ? 'purchase' : 'sale';
    const ok = await this.notifications.confirm(`Delete this ${what} line?`,
      { confirmLabel: 'Delete', cancelLabel: 'Keep' });
    if (!ok) return;
    const call = t.kind === 'purchase'
      ? this.api.deleteMetalPurchase(t.id)
      : this.api.deleteMetalSale(t.id);
    call.subscribe({
      next: () => { this.load(); this.notifications.success(`${what.charAt(0).toUpperCase() + what.slice(1)} line deleted`); },
      error: () => this.notifications.error(`Could not delete the ${what}.`),
    });
  }

  private submit(call: () => import('rxjs').Observable<MetalView>, metalId: number): void {
    this.busy.set(true);
    this.saveError.set(null);
    call().subscribe({
      next: () => {
        this.busy.set(false);
        // Clear just this metal's form
        this.buys.update((all) => ({ ...all, [metalId]: MetalsComponent.EMPTY_BUY }));
        this.sells.update((all) => ({ ...all, [metalId]: MetalsComponent.EMPTY_SELL }));
        this.load();
      },
      error: () => {
        this.busy.set(false);
        this.saveError.set('Could not save — is the backend running?');
      },
    });
  }

  // --- metal registry ---

  add(): void {
    const symbol = this.addSymbol().trim();
    if (!symbol) return;
    this.busy.set(true);
    this.saveError.set(null);
    this.api.addMetal({ symbol }).subscribe({
      next: () => {
        this.busy.set(false);
        this.addSymbol.set('');
        this.addStatus.set(null);
        this.load();
      },
      error: (err) => {
        this.busy.set(false);
        this.saveError.set(
          err?.status === 400
            ? `"${symbol.toUpperCase()}" was not found on Yahoo Finance (or is already tracked).`
            : 'Could not add the metal.',
        );
      },
    });
  }

  async removeMetal(m: MetalView): Promise<void> {
    const ok = await this.notifications.confirm(
      `Remove ${m.name || m.symbol} and its entire purchase/sale ledger? This cannot be undone.`,
      { confirmLabel: 'Remove', cancelLabel: 'Keep' });
    if (!ok) return;
    this.api.deleteMetal(m.id).subscribe({
      next: () => { this.load(); this.notifications.success(`${m.name || m.symbol} removed`); },
      error: () => this.notifications.error('Could not remove the metal.'),
    });
  }

  // --- formatting ---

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

  oz(value: number | null | undefined): string {
    if (value === null || value === undefined) return '—';
    return value.toLocaleString('en-US', { maximumFractionDigits: 4 }) + ' oz';
  }

  /** Troy ounces <-> grams (1 troy oz = 31.1034768 g). */
  private static readonly G_PER_OZ = 31.1034768;

  /** "4.2151 oz · 131.11 g" */
  fmtOzG(ozValue: number | null | undefined): string {
    if (ozValue === null || ozValue === undefined) return '—';
    return `${this.qty(ozValue)} oz · ${this.qty(ozValue * MetalsComponent.G_PER_OZ)} g`;
  }

  /**
   * Transaction quantity as two stacked lines — troy oz first, grams below
   * (2026-12-20: was one inline "4.2151 oz · 131.11 g" line). Quantities
   * entered in grams are normalized so the oz line is always the primary.
   */
  txnQtyLines(quantity: number | null | undefined, unit: string | null | undefined): { oz: string; g: string } | null {
    if (quantity === null || quantity === undefined) return null;
    const ozValue = unit === 'g' ? quantity / MetalsComponent.G_PER_OZ : quantity;
    return {
      oz: `${this.qty(ozValue)} oz`,
      g: `${this.qty(ozValue * MetalsComponent.G_PER_OZ)} g`,
    };
  }

  /**
   * Cost per ounce/gram as two stacked lines — /oz on top, /g below
   * (2026-12-20: ledger cell; moneyPerOzG stays for the snapshot table
   * and header stats, which keep the inline format).
   */
  costLines(perOz: number | null | undefined): { oz: string; g: string } | null {
    if (perOz === null || perOz === undefined) return null;
    return {
      oz: `${this.money(perOz)}/oz`,
      g: `${this.money(perOz / MetalsComponent.G_PER_OZ)}/g`,
    };
  }

  /** "$3,743.70/oz · $120.35/g" */
  moneyPerOzG(perOz: number | null | undefined): string {
    if (perOz === null || perOz === undefined) return '—';
    return `${this.money(perOz)}/oz · ${this.money(perOz / MetalsComponent.G_PER_OZ)}/g`;
  }
}

interface BuyForm {
  qty: string;
  unit: string;
  date: string;
  desc: string;
  total: string;
}

interface SellForm {
  qty: string;
  unit: string;
  date: string;
  desc: string;
  total: string;
}