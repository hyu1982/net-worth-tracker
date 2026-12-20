import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../../core/api.service';
import { AppTopbarComponent } from '../../core/topbar.component';
import { NotificationService } from '../../core/notification.service';
import { StockLedgerView } from '../../core/models';

/**
 * Manual stock purchase ledger — the equities twin of the precious-metals
 * ledger. Purely hand-entered reference data (purchases/sales with dates and
 * prices); Plaid syncs never touch it. Prices come from the same daily Yahoo
 * refresh as everything else.
 */
@Component({
  selector: 'app-stock-ledger',
  imports: [AppTopbarComponent, CommonModule, FormsModule],
  template: `
    <app-topbar />

    <main>
      <h1>Stock ledger</h1>
      <p class="muted note">
        A manual purchase-history journal for stocks, just like the metals ledger —
        record each buy and sell with its date, quantity, and price. Average cost,
        holdings, and realized/unrealized P&amp;L are derived from your entries;
        current prices come from the daily market refresh. <strong>Reference only —
        nothing here is linked to your Plaid accounts or overwritten by syncs.</strong>
      </p>

      @if (loadError()) { <p class="error">{{ loadError() }}</p> }
      @if (saveError()) { <p class="error">{{ saveError() }}</p> }

      @if (!stocks().length) {
        <section class="table-card add-first">
          <h3>+ Track your first stock</h3>
          <p class="muted small" style="margin: 0 0 0.5rem">
            Type a ticker (AAPL, VTI, BRK-B…) or a company name — the box validates it
            on Yahoo Finance and a year of price history backfills automatically.
            Purchase/sale entry forms appear on the stock's card below.
          </p>
          <div class="add-form">
            <label>Symbol<input type="text" [ngModel]="addSymbol()" (ngModelChange)="onAddSymbolInput($event)"
                                placeholder="AAPL, VTI, BRK-B — or a name" (keyup.enter)="add()" />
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

      @for (s of stocks(); track s.securityId) {
        <section class="table-card stock-card">
          <div class="stock-head">
            <div>
              <h2>{{ s.name || s.symbol }}
                <span class="muted small">{{ s.symbol }} ·
                  <span [class.positive]="(s.dayPct ?? 0) >= 0"
                        [class.negative]="(s.dayPct ?? 0) < 0">
                    {{ s.dayPct !== null ? (s.dayPct >= 0 ? '+' : '') + s.dayPct.toFixed(2) + '%' : '—' }}
                  </span>
                </span>
              </h2>
              <div class="stock-stats">
                <span class="muted small">holding <strong>{{ qty(s.currentQty) }}</strong></span>
                <span class="muted small">avg cost <strong>{{ money(s.avgCost) }}</strong></span>
                <span class="muted small">total cost <strong>{{ money(s.totalCost) }}</strong></span>
                <span class="muted small">price <strong>{{ money(s.price) }}</strong> <span class="faint">({{ s.priceDate || '—' }})</span></span>
                <span class="muted small">value <strong>{{ money(s.currentValue) }}</strong></span>
                <span class="small" [class.positive]="(s.unrealizedPL ?? 0) >= 0"
                      [class.negative]="(s.unrealizedPL ?? 0) < 0">
                  unrealized {{ s.unrealizedPL !== null ? signedMoney(s.unrealizedPL)
                    + (s.unrealizedPLPct !== null ? ' (' + (s.unrealizedPLPct >= 0 ? '+' : '') + s.unrealizedPLPct.toFixed(2) + '%)' : '') : '—' }}
                </span>
                <span class="small" [class.positive]="(s.realizedPL ?? 0) >= 0"
                      [class.negative]="(s.realizedPL ?? 0) < 0">
                  realized {{ signedMoney(s.realizedPL) }}
                </span>
              </div>
            </div>
            <button class="icon-btn danger" title="Remove stock from ledger (and its entries)"
                    (click)="removeStock(s)">✕</button>
          </div>

          @if (s.entries.length) {
            <table class="entries">
              <thead>
                <tr>
                  <th>Date</th><th>Type</th><th class="right">Qty</th>
                  <th class="right">Price</th><th class="right">Total</th>
                  <th>Description</th><th></th>
                </tr>
              </thead>
              <tbody>
                @for (e of s.entries; track e.id) {
                  <tr>
                    <td class="nowrap">{{ e.entryDate }}</td>
                    <td>
                      <span class="kind" [class.buy]="e.side === 'PURCHASE'" [class.sell]="e.side === 'SALE'">
                        {{ e.side === 'PURCHASE' ? 'BUY' : 'SELL' }}
                      </span>
                    </td>
                    <td class="right num">{{ qty(e.quantity) }}</td>
                    <td class="right num">{{ money(e.pricePerShare) }}</td>
                    <td class="right num">{{ money(e.total) }}</td>
                    <td class="muted desc">{{ e.description || '—' }}</td>
                    <td class="right">
                      <button class="icon-btn danger" title="Delete entry" (click)="removeEntry(e)">✕</button>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          } @else {
            <p class="muted small">No purchases or sales recorded yet.</p>
          }

          <div class="entry-form">
            <label>Side
              <select [ngModel]="entrySide()" (ngModelChange)="entrySide.set($event)">
                <option value="PURCHASE">Buy</option>
                <option value="SALE">Sell</option>
              </select>
            </label>
            <label>Date <input type="date" [ngModel]="entryDate()" (ngModelChange)="entryDate.set($event)" /></label>
            <label>Qty <input type="number" step="0.0001" [ngModel]="entryQty()" (ngModelChange)="entryQty.set($event)" placeholder="10" /></label>
            <label>Price/share ($) <input type="number" step="0.01" [ngModel]="entryPrice()" (ngModelChange)="entryPrice.set($event)" placeholder="optional" /></label>
            <label class="grow">Description <input type="text" [ngModel]="entryDesc()" (ngModelChange)="entryDesc.set($event)" placeholder="broker, order note…" /></label>
            <button (click)="addEntry(s)" [disabled]="busy()">+ Add</button>
          </div>
        </section>
      }

      @if (stocks().length) {
        <section class="table-card">
          <h3>Track another stock</h3>
          <div class="add-form">
            <label>Symbol<input type="text" [ngModel]="addSymbol()" (ngModelChange)="onAddSymbolInput($event)"
                                placeholder="AAPL, VTI, BRK-B — or a name" (keyup.enter)="add()" />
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
    </main>
  `,
  styles: `
    :host { display: block; padding: 1rem 1.5rem 3rem; }
    h1 { font-size: 1.3rem; margin: 0 0 0.3rem; }
    h2 { font-size: 1rem; margin: 0; }
    h3 { font-size: 0.9rem; margin: 0 0 0.5rem; }
    .note { font-size: 0.85rem; margin: 0 0 1rem; max-width: 48rem; }
    .table-card {
      background: var(--surface); border-radius: 12px; padding: 1rem 1.25rem 1.25rem;
      box-shadow: 0 2px 12px rgb(0 0 0 / 0.06); margin-bottom: 1.25rem;
    }
    .stock-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 1rem; }
    .stock-stats { display: flex; gap: 0.9rem; flex-wrap: wrap; margin-top: 0.35rem; }
    .faint { opacity: 0.65; }
    table.entries { width: 100%; border-collapse: collapse; margin-top: 0.6rem; }
    .entries th, .entries td { text-align: left; padding: 0.4rem 0.4rem; border-bottom: 1px solid var(--border); font-size: 0.85rem; }
    .entries th { color: var(--muted); font-size: 0.7rem; text-transform: uppercase; }
    .desc { max-width: 260px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .kind {
      font-size: 0.68rem; border-radius: 999px; padding: 0.1rem 0.5rem; font-weight: 700;
    }
    .kind.buy { background: #dcfce7; color: #166534; }
    .kind.sell { background: #fef3c7; color: #92400e; }
    .entry-form {
      display: flex; align-items: end; gap: 0.6rem; flex-wrap: wrap;
      margin-top: 0.75rem; font-size: 0.8rem; color: var(--muted);
      border-top: 1px dashed var(--border); padding-top: 0.75rem;
    }
    .entry-form label { display: flex; flex-direction: column; gap: 0.25rem; }
    .entry-form label.grow { flex: 1; min-width: 10rem; }
    .entry-form input, .entry-form select {
      padding: 0.35rem 0.5rem; border: 1px solid var(--border); border-radius: 8px;
      font-size: 0.85rem; background: var(--surface); width: 8.5rem;
    }
    .entry-form label.grow input { width: 100%; }
    .entry-form button, .add-form button {
      padding: 0.4rem 0.9rem; border: none; border-radius: 8px; background: var(--accent);
      color: var(--on-accent); font-size: 0.85rem; cursor: pointer;
    }
    .entry-form button:disabled, .add-form button:disabled { opacity: 0.5; cursor: default; }
    .add-form { display: flex; align-items: end; gap: 0.6rem; flex-wrap: wrap; }
    .add-form label { display: flex; flex-direction: column; gap: 0.25rem; font-size: 0.8rem; color: var(--muted); }
    .add-form input {
      padding: 0.4rem 0.6rem; border: 1px solid var(--border); border-radius: 8px;
      font-size: 0.9rem; background: var(--surface); width: 16rem;
    }
    .icon-btn { background: none; border: none; cursor: pointer; color: var(--muted); font-size: 0.9rem; padding: 0.1rem 0.35rem; }
    .icon-btn.danger:hover { color: var(--danger); }
    /* .entries .right — a bare .right loses to ".entries th/td" specificity */
    .entries .right { text-align: right; }
    .num { font-variant-numeric: tabular-nums; }
    .nowrap { white-space: nowrap; }
    .muted { color: var(--muted); }
    .small { font-size: 0.78rem; }
    .error { color: var(--danger); }
    .positive { color: var(--gain); }
    .negative { color: var(--loss); }
  `,
})
export class StockLedgerComponent {
  private readonly api = inject(ApiService);
  private readonly notifications = inject(NotificationService);

  readonly stocks = signal<StockLedgerView[]>([]);
  readonly busy = signal(false);
  readonly loadError = signal<string | null>(null);
  readonly saveError = signal<string | null>(null);

  readonly addSymbol = signal('');
  readonly addStatus = signal<{ checking: boolean; ok: boolean; text: string } | null>(null);

  readonly entrySide = signal<'PURCHASE' | 'SALE'>('PURCHASE');
  readonly entryDate = signal('');
  readonly entryQty = signal<number | ''>('');
  readonly entryPrice = signal<number | ''>('');
  readonly entryDesc = signal('');

  constructor() {
    this.load();
  }

  load(): void {
    this.api.stockLedger().subscribe({
      next: (list) => {
        this.stocks.set(list);
        this.loadError.set(null);
      },
      error: () => this.loadError.set('Could not load the stock ledger — is the backend running?'),
    });
  }

  onAddSymbolInput(v: string): void {
    this.addSymbol.set(v);
    this.addStatus.set(null);
  }

  add(): void {
    const symbol = this.addSymbol().trim();
    if (!symbol) return;
    this.busy.set(true);
    this.saveError.set(null);
    this.api.addStockLedgerStock(symbol).subscribe({
      next: () => {
        this.busy.set(false);
        this.addSymbol.set('');
        this.addStatus.set(null);
        this.notifications.success(`Tracking ${symbol} in your stock ledger`);
        this.load();
      },
      error: (err) => {
        this.busy.set(false);
        const msg = err?.error?.message;
        const text = msg ? String(msg) : 'Could not add that symbol.';
        this.addStatus.set({ checking: false, ok: false, text });
      },
    });
  }

  async removeStock(s: StockLedgerView): Promise<void> {
    const name = s.symbol || s.name || 'this stock';
    const ok = await this.notifications.confirm(
      `Remove ${name} from your stock ledger? Its ${s.entries.length} ledger entr${s.entries.length === 1 ? 'y' : 'ies'} are deleted too. ` +
      `Your actual accounts and Plaid data are untouched.`,
      { confirmLabel: 'Remove', cancelLabel: 'Keep' });
    if (!ok) return;
    this.api.deleteStockLedgerStock(s.securityId).subscribe({
      next: () => { this.notifications.success(`Removed ${name}`); this.load(); },
      error: () => this.saveError.set(`Could not remove ${name}.`),
    });
  }

  addEntry(s: StockLedgerView): void {
    const quantity = Number(this.entryQty());
    if (!this.entryQty() && this.entryQty() !== 0) {
      this.saveError.set('Enter a quantity.');
      return;
    }
    if (Number.isNaN(quantity) || quantity <= 0) {
      this.saveError.set('Enter a positive quantity.');
      return;
    }
    const price = this.entryPrice() === '' || this.entryPrice() == null ? null : Number(this.entryPrice());
    this.busy.set(true);
    this.saveError.set(null);
    this.api.addStockLedgerEntry(s.securityId, {
      side: this.entrySide(),
      entryDate: this.entryDate() || null,
      quantity,
      pricePerShare: price !== null && !Number.isNaN(price) ? price : null,
      description: this.entryDesc().trim() || null,
    }).subscribe({
      next: () => {
        this.busy.set(false);
        this.entryQty.set('');
        this.entryPrice.set('');
        this.entryDesc.set('');
        this.load();
      },
      error: (err) => {
        this.busy.set(false);
        const msg = err?.error?.message;
        this.saveError.set(msg ? String(msg) : 'Could not add the entry.');
      },
    });
  }

  async removeEntry(e: { id: number; side: string; quantity: number; entryDate: string }): Promise<void> {
    const ok = await this.notifications.confirm(
      `Delete the ${this.qty(e.quantity)} share ${e.side.toLowerCase()} from ${e.entryDate}?`,
      { confirmLabel: 'Delete', cancelLabel: 'Keep' });
    if (!ok) return;
    this.api.deleteStockLedgerEntry(e.id).subscribe({
      next: () => { this.load(); },
      error: () => this.saveError.set('Could not delete the entry.'),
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
    return (v > 0 ? '+' : '') + this.money(v);
  }
}