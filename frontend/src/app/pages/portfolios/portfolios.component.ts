import { Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { ApiService } from '../../core/api.service';
import { NotificationService } from '../../core/notification.service';
import { AppTopbarComponent } from '../../core/topbar.component';
import { AuthService } from '../../core/auth.service';
import { HoldingLot, HoldingView, PortfolioView } from '../../core/models';

@Component({
  selector: 'app-portfolios',
  imports: [AppTopbarComponent, CommonModule, FormsModule, RouterLink],
  template: `
    <app-topbar />

    <main>
      <h1>Manual Portfolios</h1>
      <p class="muted note">
        Track brokerages that can't connect via Plaid. Prices update via the
        <a routerLink="/import">Import</a> page (or an upcoming market-data integration);
        day and range performance appear on the Holdings page once price history exists.
      </p>

      @if (loadError()) { <p class="error">{{ loadError() }}</p> }

      <div class="layout">
        <section class="side">
          <div class="card">
            <h2>New portfolio</h2>
            <label>Name
              <input type="text" [ngModel]="newName()" (ngModelChange)="newName.set($event)" placeholder="e.g. Fidelity 401k" />
            </label>
            <label>Category
              <select [ngModel]="newCategory()" (ngModelChange)="newCategory.set($event)">
                @for (c of categories; track c) { <option [value]="c">{{ c }}</option> }
              </select>
            </label>
            <button (click)="create()" [disabled]="busy() || !newName().trim()">Add portfolio</button>
          </div>

          <div class="card">
            <h2>Your portfolios</h2>
            @if (!portfolios().length) {
              <p class="muted small">None yet — create one above.</p>
            }
            @for (p of portfolios(); track p.id) {
              <div class="portfolio-row" [class.active]="p.id === selectedId()" (click)="select(p.id)">
                <div class="pr-main">
                  <span class="pr-name">{{ p.name }}
                    @if (!p.visible) { <span class="hidden-badge" title="Hidden from dashboard, holdings & totals (Tracking page)">hidden</span> }
                  </span>
                  <span class="muted small">{{ p.investmentCategory }} · {{ p.positions }} position{{ p.positions === 1 ? '' : 's' }}</span>
                </div>
                <span class="pr-value">{{ money(p.value) }}</span>
                <button class="icon danger" title="Delete portfolio" (click)="removePortfolio(p, $event)">🗑</button>
              </div>
            }
          </div>
        </section>

        <section class="main">
          @if (selected()) {
            <div class="card">
              <div class="detail-head">
                <h2>{{ selected()!.name }} <span class="muted small" [title]="'Includes ' + money(cashOf(selected()!)) + ' cash'">— {{ money(selected()!.value) }}</span></h2>
              </div>

              <table>
                <thead>
                  <tr>
                    <th>Symbol</th><th>Name</th>
                    <th class="right">Qty</th><th class="right">Price</th>
                    <th class="right">Cost</th>
                    <th class="right">Value</th><th class="right">Day</th><th class="right">P&L</th><th></th>
                  </tr>
                </thead>
                <tbody>
                  @for (h of holdings(); track h.id) {
                    <tr>
                      <td class="symbol">
                        <button class="chevron" title="Purchase history"
                                (click)="toggleExpand(h.id)">{{ expandedId() === h.id ? '▾' : '▸' }}</button>
                        {{ h.symbol || '—' }}
                      </td>
                      <td>{{ h.securityName || '—' }}</td>
                      <td class="right num">{{ qty(h.quantity) }}</td>
                      <td class="right num">{{ money(h.price) }}</td>
                      <td class="right num">{{ money(h.costBasis) }}</td>
                      <td class="right num">{{ money(h.totalValue) }}</td>
                      <td class="right num"
                          [class.positive]="(h.dailyChangePct ?? 0) >= 0"
                          [class.negative]="(h.dailyChangePct ?? 0) < 0">
                        @if (h.dailyChangePct !== null) {
                          {{ signedMoney((h.dailyChange ?? 0) * (h.quantity ?? 0)) }}
                          <span class="muted small-note">({{ h.dailyChangePct >= 0 ? '+' : '' }}{{ h.dailyChangePct.toFixed(2) }}%)</span>
                        } @else { — }
                      </td>
                      <td class="right num"
                          [class.positive]="(h.totalPL ?? 0) >= 0"
                          [class.negative]="(h.totalPL ?? 0) < 0">
                        {{ h.totalPL !== null ? signedMoney(h.totalPL) : '—' }}
                        @if (h.totalPLPct !== null) {
                          <span class="muted small-note">({{ h.totalPLPct >= 0 ? '+' : '' }}{{ h.totalPLPct.toFixed(2) }}%)</span>
                        }
                      </td>
                      <td class="nowrap">
                        <button class="icon danger" title="Remove" (click)="removeHolding(h)">✕</button>
                      </td>
                    </tr>
                    @if (expandedId() === h.id) {
                      <tr>
                        <td colspan="8">
                          <div class="lot-panel">
                            <h4>
                              @if (symbolEditing() === h.id) {
                                <input class="sym-input" type="text" [ngModel]="symDraft()"
                                       (ngModelChange)="symDraft.set($event)" (keyup.enter)="saveSymbolEdit(h)" />
                                <button (click)="saveSymbolEdit(h)">Save</button>
                                <button class="ghost" (click)="symbolEditing.set(null)">Cancel</button>
                              } @else {
                                Purchase history — {{ h.symbol || h.securityName }}
                                <button class="icon" title="Edit symbol" (click)="startSymbolEdit(h)">✎</button>
                              }
                            </h4>
                            @if (!h.lots.length) {
                              <p class="muted small">No purchases recorded yet.</p>
                            } @else {
                              <table class="lots">
                                <thead>
                                  <tr>
                                    <th>Purchased</th><th class="right">Qty</th>
                                    <th class="right">Price/share</th><th class="right">Cost basis</th><th></th>
                                  </tr>
                                </thead>
                                <tbody>
                                  @for (lot of h.lots; track lot.id) {
                                    <tr>
                                      <td class="nowrap">{{ lot.purchaseDate || '—' }}</td>
                                      <td class="right num">{{ qty(lot.quantity) }}</td>
                                      <td class="right num">{{ money(lot.pricePerShare) }}</td>
                                      <td class="right num">{{ money(lot.costBasis) }}</td>
                                      <td class="right nowrap">
                                        <button class="icon" title="Edit this purchase"
                                                (click)="toggleLotEdit(lot)">✎</button>
                                        <button class="icon danger" title="Delete this purchase"
                                                (click)="removeLot(lot)">✕</button>
                                      </td>
                                    </tr>
                                    @if (lotEditId() === lot.id) {
                                      <tr>
                                        <td colspan="5">
                                          <div class="lot-form">
                                            <label class="inline">Purchased
                                              <input type="date" [ngModel]="leDate()" (ngModelChange)="leDate.set($event)" />
                                            </label>
                                            <label class="inline">Qty
                                              <input type="number" [ngModel]="leQty()" (ngModelChange)="leQty.set($event)" />
                                            </label>
                                            <label class="inline">Price/share ($)
                                              <input type="number" step="0.01" [ngModel]="lePrice()" (ngModelChange)="lePrice.set($event)" />
                                            </label>
                                            <label class="inline">Total cost ($)
                                              <input type="number" step="0.01" [ngModel]="leCost()" (ngModelChange)="leCost.set($event)" placeholder="wins over qty × price" />
                                            </label>
                                            <button (click)="saveLotEdit(lot)" [disabled]="lotBusy()">Save</button>
                                            <button class="ghost" (click)="lotEditId.set(null)">Cancel</button>
                                            @if (lotEditMsg()) { <span class="error small">{{ lotEditMsg() }}</span> }
                                          </div>
                                        </td>
                                      </tr>
                                    }
                                  }
                                </tbody>
                              </table>
                            }
                            <div class="lot-form">
                              <label class="inline">Purchased
                                <input type="date" [ngModel]="lotDate()" (ngModelChange)="lotDate.set($event)" />
                              </label>
                              <label class="inline">Qty
                                <input type="number" [ngModel]="lotQty()" (ngModelChange)="lotQty.set($event)" placeholder="10" />
                              </label>
                              <label class="inline">Price/share ($)
                                <input type="number" step="0.01" [ngModel]="lotPrice()" (ngModelChange)="lotPrice.set($event)" placeholder="optional" />
                              </label>
                              <button (click)="addLotPurchase(h)" [disabled]="lotBusy()">+ Add purchase</button>
                              @if (lotMsg()) { <span class="error small">{{ lotMsg() }}</span> }
                            </div>
                            <p class="muted small">Position qty and cost basis are aggregated from these purchases.</p>
                          </div>
                        </td>
                      </tr>
                    }
                  }
                  @if (!holdings().length) {
                    <tr><td colspan="8" class="muted">No positions yet — add one below.</td></tr>
                  }
                </tbody>
              </table>

              <div class="cash-row">
                <span class="cash-label">Cash balance</span>
                @if (cashEditing()) {
                  <input class="cash-input" type="number" step="0.01" placeholder="0.00"
                         [ngModel]="cashDraft()" (ngModelChange)="cashDraft.set($event)"
                         (keyup.enter)="saveCash()" />
                  <button (click)="saveCash()" [disabled]="cashBusy()">Save</button>
                  <button class="ghost" (click)="cashEditing.set(false)">Cancel</button>
                } @else {
                  <span class="cash-value">{{ money(cashOf(selected()!)) }}</span>
                  <button class="ghost" (click)="startCashEdit()">✎ Edit</button>
                }
                @if (cashMsg()) { <span class="error small">{{ cashMsg() }}</span> }
              </div>

              <h3>Add position</h3>
              <p class="muted small" style="margin: 0 0 0.5rem">
                Each add records a purchase (lot) — adding the same symbol again adds to the position.
              </p>
              <div class="add-form">
                <label>Symbol
                  <input type="text" [ngModel]="sym()" (ngModelChange)="onSymInput($event)" placeholder="VOO"
                         (blur)="checkSymbol()" (keyup.enter)="checkSymbol()" />
                </label>
                <label>Qty<input type="number" [ngModel]="hQty()" (ngModelChange)="hQty.set($event)" placeholder="10" /></label>
                <label>Cost basis ($)<input type="number" [ngModel]="hCost()" (ngModelChange)="hCost.set($event)" placeholder="optional" /></label>
                <label>Current price ($)<input type="number" [ngModel]="hPrice()" (ngModelChange)="hPrice.set($event)" placeholder="optional" /></label>
                <label>Purchased<input type="date" [ngModel]="hPurchased()" (ngModelChange)="hPurchased.set($event)" /></label>
                <button (click)="addHolding()" [disabled]="busy() || !sym().trim() || !hQty()">Add</button>
              </div>
              @if (symStatus(); as st) {
                <p class="small" style="margin: 0.5rem 0 0"
                   [class.muted]="st.checking"
                   [class.positive]="!st.checking && st.valid"
                   [class.negative]="!st.checking && !st.valid">
                  {{ st.text }}
                </p>
              }
              @if (addError()) { <p class="error small">{{ addError() }}</p> }
            </div>
          } @else {
            <div class="card empty">
              <p class="muted">Select a portfolio on the left, or create a new one.</p>
            </div>
          }
        </section>
      </div>
    </main>
  `,
  styles: `
    :host { display: block; padding: 1rem 1.5rem 3rem; }
    .topbar { display: flex; justify-content: space-between; align-items: center; padding: 0.75rem 0; border-bottom: 1px solid var(--border); margin-bottom: 1.5rem; }
    nav { display: flex; gap: 1.25rem; }
    nav a { color: var(--muted); text-decoration: none; font-weight: 600; }
    nav a.active, nav a:hover { color: var(--accent); }
    .user { display: flex; align-items: center; gap: 0.75rem; color: var(--muted); font-size: 0.9rem; }
    h1 { font-size: 1.3rem; margin: 0 0 0.3rem; }
    h2 { font-size: 1rem; margin: 0 0 0.75rem; }
    h3 { font-size: 0.9rem; margin: 1.25rem 0 0.5rem; }
    .note { font-size: 0.85rem; margin: 0 0 1.25rem; }
    .note a { color: var(--accent); }
    .layout { display: grid; grid-template-columns: 320px 1fr; gap: 1.25rem; align-items: start; }
    @media (max-width: 860px) { .layout { grid-template-columns: 1fr; } }
    .card { background: var(--surface); border-radius: 12px; padding: 1.25rem; box-shadow: 0 2px 12px rgb(0 0 0 / 0.06); margin-bottom: 1.25rem; }
    .card.empty { text-align: center; padding: 3rem 1rem; }
    label { display: flex; flex-direction: column; gap: 0.3rem; font-size: 0.82rem; color: var(--muted); margin-bottom: 0.7rem; }
    input, select { padding: 0.45rem 0.6rem; border: 1px solid var(--border); border-radius: 8px; font-size: 0.9rem; background: var(--bg); }
    button { padding: 0.5rem 1rem; border: none; border-radius: 8px; background: var(--accent); color: var(--on-accent); font-size: 0.9rem; cursor: pointer; }
    button:disabled { opacity: 0.5; cursor: default; }
    button.ghost { background: none; color: var(--accent); border: 1px solid var(--accent); padding: 0.35rem 0.8rem; }
    button.icon { background: none; border: none; padding: 0.1rem 0.3rem; font-size: 0.85rem; opacity: 0.55; color: var(--muted); }
    button.icon:hover { opacity: 1; color: var(--accent); }
    button.icon.danger { color: var(--danger); }
    button.icon.danger:hover { opacity: 1; color: var(--danger); }
    .portfolio-row { display: flex; align-items: center; gap: 0.6rem; padding: 0.6rem 0.5rem; border-radius: 8px; cursor: pointer; }
    .portfolio-row:hover { background: rgb(var(--accent-rgb) / 0.06); }
    .portfolio-row.active { background: rgb(var(--accent-rgb) / 0.12); }
    .pr-main { display: flex; flex-direction: column; flex: 1; min-width: 0; }
    .pr-name { font-weight: 600; }
    .hidden-badge {
      display: inline-block; margin-left: 0.4rem; padding: 0.05rem 0.45rem;
      font-size: 0.65rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em;
      color: var(--muted); border: 1px solid var(--border); border-radius: 999px;
      vertical-align: middle;
    }
    .pr-value { font-variant-numeric: tabular-nums; font-weight: 600; }
    table { width: 100%; border-collapse: collapse; }
    th, td { text-align: left; padding: 0.5rem 0.4rem; border-bottom: 1px solid var(--border); font-size: 0.88rem; }
    th { color: var(--muted); font-size: 0.72rem; text-transform: uppercase; }
    .right { text-align: right; }
    .num { font-variant-numeric: tabular-nums; }
    .symbol { font-weight: 700; }
    .muted { color: var(--muted); }
    .small { font-size: 0.78rem; }
    .positive { color: var(--gain); }
    .negative { color: var(--loss); }
    .small-note { font-size: 0.72rem; }
    .error { color: var(--danger); }
    .detail-head { display: flex; justify-content: space-between; align-items: baseline; }
    .add-form { display: flex; gap: 0.75rem; flex-wrap: wrap; align-items: end; }
    .add-form label { margin-bottom: 0; }
    .add-form input { width: 110px; }
    .nowrap { white-space: nowrap; }
    .date-editor {
      display: flex; align-items: center; gap: 0.6rem; flex-wrap: wrap;
      padding: 0.4rem 0.2rem; font-size: 0.82rem; color: var(--muted);
    }
    .date-editor label.inline { flex-direction: row; align-items: center; gap: 0.4rem; margin-bottom: 0; }
    .date-editor input { padding: 0.35rem 0.5rem; font-size: 0.85rem; }
    .date-editor button { padding: 0.35rem 0.8rem; font-size: 0.82rem; }
    .cash-row {
      display: flex; align-items: center; gap: 0.6rem; flex-wrap: wrap;
      padding: 0.75rem 0.2rem 0.1rem; font-size: 0.88rem;
    }
    .cash-label { color: var(--muted); font-weight: 600; }
    .cash-value { font-variant-numeric: tabular-nums; font-weight: 700; }
    .cash-input { width: 9rem; }
    .cash-row button { padding: 0.35rem 0.8rem; font-size: 0.82rem; }
    .chevron {
      background: none; border: none; cursor: pointer; color: var(--muted);
      font-size: 0.75rem; padding: 0 0.25rem;
    }
    .chevron:hover { color: var(--accent); }
    .lot-panel {
      padding: 0.6rem 0.25rem 0.75rem 1.4rem; font-size: 0.85rem;
      border-left: 3px solid var(--accent);
    }
    .lot-panel h4 { margin: 0 0 0.5rem; font-size: 0.85rem; display: flex; align-items: center; gap: 0.4rem; flex-wrap: wrap; }
    .sym-input {
      padding: 0.25rem 0.5rem; border: 1px solid var(--border); border-radius: 8px;
      font-size: 0.85rem; background: var(--bg); width: 6rem; text-transform: uppercase;
    }
    table.lots { max-width: 480px; }
    table.lots th, table.lots td { padding: 0.3rem 0.4rem; font-size: 0.82rem; }
    .lot-form {
      display: flex; align-items: end; gap: 0.6rem; flex-wrap: wrap;
      margin-top: 0.6rem; font-size: 0.8rem; color: var(--muted);
    }
    .lot-form label.inline { margin-bottom: 0; }
    .lot-form input { width: 8.5rem; padding: 0.35rem 0.5rem; font-size: 0.85rem; }
    .lot-form button { padding: 0.4rem 0.8rem; font-size: 0.82rem; }
  `,
})
export class PortfoliosComponent {
  protected readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  private readonly notifications = inject(NotificationService);

  readonly categories = [
    'Brokerage (Taxable)',
    'Traditional 401K',
    'Roth 401K',
    'Traditional IRA',
    'Roth IRA',
    'Education 529',
    'HSA',
    'Other',
  ];

  readonly portfolios = signal<PortfolioView[]>([]);
  readonly allHoldings = signal<HoldingView[]>([]);
  readonly selectedId = signal<number | null>(null);
  readonly busy = signal(false);
  readonly loadError = signal<string | null>(null);
  readonly addError = signal<string | null>(null);

  readonly newName = signal('');
  readonly newCategory = signal('Brokerage (Taxable)');

  readonly sym = signal('');
  readonly symStatus = signal<{ checking: boolean; valid: boolean; text: string } | null>(null);
  readonly hQty = signal<number | ''>('');
  readonly hCost = signal<number | ''>('');
  readonly hPrice = signal<number | ''>('');
  readonly hPurchased = signal('');

  // --- purchase-lot (per-symbol detail) state ---
  readonly expandedId = signal<number | null>(null);
  readonly lotDate = signal('');
  readonly lotQty = signal<number | ''>('');
  readonly lotPrice = signal<number | ''>('');
  readonly lotBusy = signal(false);
  readonly lotMsg = signal<string | null>(null);

  // --- lot + symbol editing ---
  readonly lotEditId = signal<number | null>(null);
  readonly leDate = signal('');
  readonly leQty = signal<number | ''>('');
  readonly lePrice = signal<number | ''>('');
  readonly leCost = signal<number | ''>('');
  readonly lotEditMsg = signal<string | null>(null);
  readonly symbolEditing = signal<number | null>(null);
  readonly symDraft = signal('');

  // --- cash balance editing ---
  readonly cashEditing = signal(false);
  // number inputs emit numbers via NumberValueAccessor — accept both
  readonly cashDraft = signal<string | number>('');
  readonly cashBusy = signal(false);
  readonly cashMsg = signal<string | null>(null);

  readonly selected = computed(() => this.portfolios().find((p) => p.id === this.selectedId()) ?? null);
  readonly holdings = computed(() =>
    this.allHoldings().filter((h) => h.accountId === this.selectedId()),
  );

  constructor() {
    this.load();
  }

  load(): void {
    forkJoin({
      portfolios: this.api.portfolios(),
      // includeHidden: this is the management page — show positions of
      // portfolios hidden from the dashboard/holdings too
      holdings: this.api.holdings(true),
    }).subscribe({
      next: ({ portfolios, holdings }) => {
        this.portfolios.set(portfolios);
        this.allHoldings.set(holdings);
        this.loadError.set(null);
        if (this.selectedId() !== null && !portfolios.some((p) => p.id === this.selectedId())) {
          this.selectedId.set(null);
        }
      },
      error: () => this.loadError.set('Could not load portfolios.'),
    });
  }

  select(id: number): void {
    this.selectedId.set(id);
    this.addError.set(null);
    this.cashEditing.set(false);
    this.cashMsg.set(null);
  }

  create(): void {
    const name = this.newName().trim();
    if (!name) return;
    this.busy.set(true);
    this.api.createPortfolio(name, this.newCategory()).subscribe({
      next: (p) => {
        this.newName.set('');
        this.load();
        this.select(p.id);
        this.busy.set(false);
      },
      error: () => this.busy.set(false),
    });
  }

  async removePortfolio(p: PortfolioView, event: Event): Promise<void> {
    event.stopPropagation();
    const ok = await this.notifications.confirm(
      `Delete "${p.name}" and all its positions? This cannot be undone.`,
      { confirmLabel: 'Delete', cancelLabel: 'Keep' });
    if (!ok) return;
    this.api.deletePortfolio(p.id).subscribe({
      next: () => { this.load(); this.notifications.success(`Portfolio "${p.name}" deleted`); },
      error: () => this.notifications.error('Could not delete the portfolio.'),
    });
  }

  private symCheckTimer: ReturnType<typeof setTimeout> | null = null;

  /** Typing handler: debounce the Yahoo lookup ~300ms after the last keystroke. */
  onSymInput(value: string): void {
    this.sym.set(value);
    if (this.symCheckTimer) clearTimeout(this.symCheckTimer);
    if (!value.trim()) {
      this.symStatus.set(null);
      return;
    }
    this.symCheckTimer = setTimeout(() => this.checkSymbol(), 300);
  }

  /** Validate the entered ticker against Yahoo Finance (non-blocking). */
  checkSymbol(): void {
    if (this.symCheckTimer) {
      clearTimeout(this.symCheckTimer);
      this.symCheckTimer = null;
    }
    const s = this.sym().trim();
    if (!s) {
      this.symStatus.set(null);
      return;
    }
    this.symStatus.set({ checking: true, valid: true, text: `Resolving "${s}" on Yahoo Finance…` });
    const queried = s.toUpperCase();
    this.api.resolveSymbol(s).subscribe({
      next: (r) => {
        // Ignore stale responses: only apply while the box still holds what we asked about
        const current = this.sym().trim().toUpperCase();
        if (current !== queried && current !== r.symbol.toUpperCase()) return;
        // Valid: populate the field with the exact Yahoo symbol (e.g. 'bitcoin' -> 'BTC-USD')
        if (r.valid) this.sym.set(r.symbol);
        this.symStatus.set(
          r.valid
            ? {
                checking: false,
                valid: true,
                text: `✓ ${r.name || r.symbol}`
                  + (r.exchange ? ' · ' + r.exchange : '')
                  + (r.lastPrice !== null ? ' · last $' + r.lastPrice.toFixed(2) : ''),
              }
            : {
                checking: false,
                valid: false,
                text: `✗ "${r.symbol}" not found on Yahoo Finance — you can still add it, but double-check the symbol.`,
              },
        );
      },
      error: () =>
        this.symStatus.set({ checking: false, valid: false, text: 'Symbol check failed — is the backend running?' }),
    });
  }

  addHolding(): void {
    const id = this.selectedId();
    const symbol = this.sym().trim();
    const quantity = Number(this.hQty());
    if (id === null || !symbol || !quantity || quantity <= 0) return;
    const purchased = this.hPurchased() || null;
    this.busy.set(true);
    this.addError.set(null);
    this.api
      .addHolding(id, {
        symbol,
        quantity,
        costBasis: this.hCost() === '' ? null : Number(this.hCost()),
        price: this.hPrice() === '' ? null : Number(this.hPrice()),
        purchaseDate: purchased,
      })
      .subscribe({
        next: () => {
          this.sym.set('');
          this.symStatus.set(null);
          this.hQty.set('');
          this.hCost.set('');
          this.hPrice.set('');
          this.hPurchased.set('');
          this.load();
          this.busy.set(false);
        },
        error: (err) => {
          this.addError.set(err?.error?.message || 'Could not add position.');
          this.busy.set(false);
        },
      });
  }

  toggleExpand(id: number): void {
    this.expandedId.set(this.expandedId() === id ? null : id);
    this.lotMsg.set(null);
    this.lotDate.set('');
    this.lotQty.set('');
    this.lotPrice.set('');
    this.lotEditId.set(null);
    this.lotEditMsg.set(null);
    this.symbolEditing.set(null);
  }

  toggleLotEdit(lot: HoldingLot): void {
    if (this.lotEditId() === lot.id) {
      this.lotEditId.set(null);
      return;
    }
    this.lotEditId.set(lot.id);
    this.leDate.set(lot.purchaseDate ?? '');
    this.leQty.set(lot.quantity ?? '');
    this.lePrice.set(lot.pricePerShare ?? '');
    this.leCost.set(lot.totalCost ?? '');
    this.lotEditMsg.set(null);
  }

  saveLotEdit(lot: HoldingLot): void {
    const quantity = Number(this.leQty());
    if (!quantity || quantity <= 0) {
      this.lotEditMsg.set('Enter a quantity.');
      return;
    }
    this.lotBusy.set(true);
    this.lotEditMsg.set(null);
    this.api.updateLot(lot.id, {
      purchaseDate: this.leDate() || null,
      quantity,
      pricePerShare: this.lePrice() === '' ? null : Number(this.lePrice()),
      totalCost: this.leCost() === '' || this.leCost() == null ? null : Number(this.leCost()),
    }).subscribe({
      next: () => {
        this.lotBusy.set(false);
        this.lotEditId.set(null);
        this.load();
      },
      error: () => {
        this.lotBusy.set(false);
        this.lotEditMsg.set('Could not save purchase.');
      },
    });
  }

  startSymbolEdit(h: HoldingView): void {
    this.symbolEditing.set(h.id);
    this.symDraft.set(h.symbol ?? '');
    this.addError.set(null);
  }

  saveSymbolEdit(h: HoldingView): void {
    const symbol = this.symDraft().trim();
    if (!symbol) return;
    this.api.updateHolding(h.id, { symbol }).subscribe({
      next: () => {
        this.symbolEditing.set(null);
        this.load();
      },
      error: (err) => {
        this.addError.set(
          err?.status === 400
            ? 'Could not change symbol — a position with that symbol may already exist.'
            : 'Could not change symbol.',
        );
      },
    });
  }

  addLotPurchase(h: HoldingView): void {
    const quantity = Number(this.lotQty());
    if (!quantity || quantity <= 0) {
      this.lotMsg.set('Enter a quantity.');
      return;
    }
    this.lotBusy.set(true);
    this.lotMsg.set(null);
    this.api.addLot(h.id, {
      purchaseDate: this.lotDate() || null,
      quantity,
      pricePerShare: this.lotPrice() === '' ? null : Number(this.lotPrice()),
    }).subscribe({
      next: () => {
        this.lotBusy.set(false);
        this.lotQty.set('');
        this.lotPrice.set('');
        this.load();
      },
      error: () => {
        this.lotBusy.set(false);
        this.lotMsg.set('Could not add purchase.');
      },
    });
  }

  async removeLot(lot: HoldingLot): Promise<void> {
    const ok = await this.notifications.confirm(
      `Delete the ${this.qty(lot.quantity)} share purchase from ${lot.purchaseDate || 'unknown date'}?`,
      { confirmLabel: 'Delete', cancelLabel: 'Keep' });
    if (!ok) return;
    this.api.deleteLot(lot.id).subscribe({
      next: () => { this.load(); this.notifications.success('Purchase deleted'); },
      error: () => this.notifications.error('Could not delete the purchase.'),
    });
  }

  cashOf(p: PortfolioView | null): number {
    return p?.cashBalance ?? 0;
  }

  startCashEdit(): void {
    this.cashEditing.set(true);
    this.cashDraft.set(String(this.cashOf(this.selected())));
    this.cashMsg.set(null);
  }

  saveCash(): void {
    const id = this.selectedId();
    if (id === null) return;
    const draft = this.cashDraft();
    const raw = draft === null || draft === undefined ? '' : String(draft).trim();
    const value = raw === '' ? 0 : Number(raw);
    if (Number.isNaN(value)) {
      this.cashMsg.set('Enter a valid amount.');
      return;
    }
    this.cashBusy.set(true);
    this.cashMsg.set(null);
    this.api.updateCashBalance(id, value).subscribe({
      next: () => {
        this.cashBusy.set(false);
        this.cashEditing.set(false);
        this.load();
      },
      error: () => {
        this.cashBusy.set(false);
        this.cashMsg.set('Could not save cash balance.');
      },
    });
  }

  async removeHolding(h: HoldingView): Promise<void> {
    const ok = await this.notifications.confirm(
      `Remove ${h.symbol || 'this position'}?`, { confirmLabel: 'Remove', cancelLabel: 'Keep' });
    if (!ok) return;
    this.api.deleteHolding(h.id).subscribe({
      next: () => { this.load(); this.notifications.success(`${h.symbol || 'Position'} removed`); },
      error: () => this.notifications.error('Could not remove the position.'),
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