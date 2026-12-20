import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../../core/api.service';
import { NotificationService } from '../../core/notification.service';
import { AppTopbarComponent } from '../../core/topbar.component';
import { OptionReport, OptionTxn } from '../../core/models';

/**
 * Options ledger: BUY/SELL lines for calls and puts, aggregated into open
 * positions with average-cost P&L. Open contracts are priced from Yahoo's
 * option chains (last trade). Manual entry — Plaid does not sync options here.
 */
@Component({
  selector: 'app-options',
  imports: [AppTopbarComponent, CommonModule, FormsModule],
  template: `
    <app-topbar />

    <main>
      <h1>Options positions</h1>
      <p class="muted note">
        Record each call/put buy or sell (premium is per share; one contract = 100 shares).
        Open positions are priced from Yahoo option chains; P&amp;L uses average cost.
        Manual ledger — options bought inside Plaid-linked accounts are not auto-synced here.
      </p>

      @if (loadError()) { <p class="error">{{ loadError() }}</p> }
      @if (saveError()) { <p class="error">{{ saveError() }}</p> }

      <section class="table-card summary">
        <div class="stats">
          <div class="stat">
            <span class="stat-label">Open market value</span>
            <span class="stat-value big">{{ money(r().totalMarketValue) }}</span>
          </div>
          <div class="stat">
            <span class="stat-label">Unrealized P&amp;L</span>
            <span class="stat-value"
                  [class.positive]="r().totalUnrealized >= 0"
                  [class.negative]="r().totalUnrealized < 0">
              {{ signedMoney(r().totalUnrealized) }}
            </span>
          </div>
          <div class="stat">
            <span class="stat-label">Realized P&amp;L</span>
            <span class="stat-value"
                  [class.positive]="r().realizedPL >= 0"
                  [class.negative]="r().realizedPL < 0">
              {{ signedMoney(r().realizedPL) }}
            </span>
          </div>
        </div>
      </section>

      <section class="table-card">
        <h2>Open positions</h2>
        @if (r().positions.length) {
          <table>
            <thead>
              <tr>
                <th>Contract</th>
                <th class="right">Contracts</th>
                <th class="right">Avg cost/sh</th>
                <th class="right">Last</th>
                <th class="right">Value</th>
                <th class="right">Unrealized</th>
                <th class="right">Realized</th>
              </tr>
            </thead>
            <tbody>
              @for (p of r().positions; track p.underlying + p.optionType + p.strike + p.expiration) {
                <tr [class.closed-row]="p.openContracts === 0">
                  <td>
                    <span class="symbol">{{ p.underlying }}</span>
                    <span class="muted"> · strike {{ p.strike }} {{ p.optionType }}</span>
                    <span class="muted small"> · exp {{ p.expiration }}</span>
                    @if (p.expired) { <span class="expired-badge">expired</span> }
                    @if (p.openContracts === 0) { <span class="expired-badge">closed</span> }
                  </td>
                  <td class="right num">{{ p.openContracts }}</td>
                  <td class="right num">{{ money(p.avgCostPerShare) }}</td>
                  <td class="right num">{{ p.currentPrice !== null ? money(p.currentPrice) : '—' }}</td>
                  <td class="right num">{{ p.marketValue !== null ? money(p.marketValue) : '—' }}</td>
                  <td class="right num"
                      [class.positive]="(p.unrealizedPL ?? 0) >= 0"
                      [class.negative]="(p.unrealizedPL ?? 0) < 0">
                    {{ p.unrealizedPL !== null ? signedMoney(p.unrealizedPL) : '—' }}
                  </td>
                  <td class="right num"
                      [class.positive]="(p.realizedPL ?? 0) >= 0"
                      [class.negative]="(p.realizedPL ?? 0) < 0">
                    {{ p.realizedPL !== null ? signedMoney(p.realizedPL) : '—' }}
                  </td>
                </tr>
              }
            </tbody>
          </table>
        } @else {
          <p class="muted small">No open positions — record a trade below.</p>
        }
      </section>

      <section class="table-card">
        <h2>Trade history</h2>
        @if (r().transactions.length) {
          <table>
            <thead>
              <tr>
                <th>Date</th><th>Action</th><th>Contract</th>
                <th class="right">Contracts</th>
                <th class="right">Premium/sh</th>
                <th class="right">Total</th>
                <th class="right">Realized</th>
                <th>Description</th><th></th>
              </tr>
            </thead>
            <tbody>
              @for (t of r().transactions; track t.id) {
                <tr>
                  <td class="nowrap">{{ t.tradeDate }}</td>
                  <td>
                    <span class="action" [class.buy]="t.action === 'BUY'" [class.sell]="t.action === 'SELL'">
                      {{ t.action }}
                    </span>
                  </td>
                  <td>
                    <span class="symbol">{{ t.underlying }}</span>
                    <span class="muted"> · strike {{ t.strike }} {{ t.optionType }}</span>
                    <span class="muted small"> · exp {{ t.expiration }}</span>
                  </td>
                  <td class="right num">{{ t.contracts }}</td>
                  <td class="right num">{{ money(t.premium) }}</td>
                  <td class="right num">{{ money(t.premium * t.contracts * 100) }}</td>
                  <td class="right num"
                      [class.positive]="(t.realizedPL ?? 0) >= 0"
                      [class.negative]="(t.realizedPL ?? 0) < 0">
                    @if (t.realizedPL !== null && t.realizedPL !== 0) {
                      {{ signedMoney(t.realizedPL) }}
                    } @else { — }
                  </td>
                  <td class="muted">{{ t.description || '—' }}</td>
                  <td class="right">
                    <button class="icon-btn danger" title="Delete trade" (click)="remove(t)">✕</button>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        } @else {
          <p class="muted small">No trades recorded yet.</p>
        }
      </section>

      <section class="table-card">
        <h2>Add trade</h2>
        <div class="add-form">
          <label>Underlying<input type="text" [ngModel]="f().underlying" (ngModelChange)="setF('underlying', $event)" placeholder="AAPL" /></label>
          <label>Type
            <select [ngModel]="f().type" (ngModelChange)="setF('type', $event)">
              <option value="CALL">Call</option>
              <option value="PUT">Put</option>
            </select>
          </label>
          <label>Strike ($)<input type="number" step="0.5" [ngModel]="f().strike" (ngModelChange)="setF('strike', $event)" placeholder="270" /></label>
          <label>Expiration<input type="date" [ngModel]="f().expiration" (ngModelChange)="setF('expiration', $event)" /></label>
          <label>Action
            <select [ngModel]="f().action" (ngModelChange)="setF('action', $event)">
              <option value="BUY">Buy (open/long)</option>
              <option value="SELL">Sell (close/short)</option>
            </select>
          </label>
          <label>Contracts<input type="number" step="1" [ngModel]="f().contracts" (ngModelChange)="setF('contracts', $event)" placeholder="1" /></label>
          <label>Premium/sh ($)<input type="number" step="0.01" [ngModel]="f().premium" (ngModelChange)="setF('premium', $event)" placeholder="12.50" /></label>
          <label>Trade date<input type="date" [ngModel]="f().tradeDate" (ngModelChange)="setF('tradeDate', $event)" /></label>
          <label>Description<input type="text" [ngModel]="f().description" (ngModelChange)="setF('description', $event)" placeholder="optional" /></label>
          <button (click)="add()" [disabled]="busy()">Add</button>
        </div>
      </section>
    </main>
  `,
  styles: `
    :host { display: block; padding: 1rem 1.5rem 3rem; }
    h1 { font-size: 1.3rem; margin: 0 0 0.3rem; }
    h2 { font-size: 0.95rem; margin: 0.5rem 0; }
    .note { font-size: 0.85rem; margin: 0 0 1.25rem; max-width: 50rem; }
    .table-card {
      background: var(--surface); border-radius: 12px; padding: 0.75rem 1.25rem 1rem;
      box-shadow: 0 2px 12px rgb(0 0 0 / 0.06); margin-bottom: 1.25rem;
    }
    .stats { display: flex; gap: 2.5rem; flex-wrap: wrap; padding: 0.5rem 0 0.75rem; }
    .stat { display: flex; flex-direction: column; gap: 0.15rem; }
    .stat-label { font-size: 0.72rem; text-transform: uppercase; color: var(--muted); }
    .stat-value { font-size: 1rem; font-weight: 700; font-variant-numeric: tabular-nums; }
    .stat-value.big { font-size: 1.4rem; }
    table { width: 100%; border-collapse: collapse; }
    th, td { text-align: left; padding: 0.45rem 0.4rem; border-bottom: 1px solid var(--border); font-size: 0.88rem; }
    th { color: var(--muted); font-size: 0.7rem; text-transform: uppercase; }
    .right { text-align: right; }
    .num { font-variant-numeric: tabular-nums; }
    .symbol { font-weight: 700; }
    .muted { color: var(--muted); }
    .small { font-size: 0.78rem; }
    .positive { color: var(--gain); }
    .negative { color: var(--loss); }
    .error { color: var(--danger); }
    .nowrap { white-space: nowrap; }
    .action {
      display: inline-block; padding: 0.05rem 0.5rem; border-radius: 999px;
      font-size: 0.65rem; font-weight: 700; letter-spacing: 0.04em;
    }
    .action.buy { color: #166534; background: #dcfce7; }
    .action.sell { color: #92400e; background: #fef3c7; }
    .expired-badge {
      display: inline-block; margin-left: 0.4rem; padding: 0.05rem 0.45rem;
      font-size: 0.62rem; font-weight: 700; text-transform: uppercase;
      color: var(--muted); border: 1px solid var(--border); border-radius: 999px;
    }
    .closed-row td { opacity: 0.6; }
    .icon-btn {
      background: none; border: none; cursor: pointer; color: var(--muted);
      font-size: 0.9rem; padding: 0.1rem 0.35rem;
    }
    .icon-btn:hover { color: var(--danger); }
    .add-form { display: flex; gap: 0.6rem; flex-wrap: wrap; align-items: end; }
    .add-form label { display: flex; flex-direction: column; gap: 0.25rem; font-size: 0.75rem; color: var(--muted); }
    .add-form input, .add-form select {
      padding: 0.4rem 0.55rem; border: 1px solid var(--border); border-radius: 8px;
      font-size: 0.85rem; background: var(--bg);
    }
    .add-form input[type="number"] { width: 6.5rem; }
    .add-form input[type="text"] { width: 6.5rem; }
    .add-form button {
      padding: 0.45rem 1rem; border: none; border-radius: 8px; background: var(--accent);
      color: var(--on-accent); font-size: 0.88rem; cursor: pointer;
    }
    .add-form button:disabled { opacity: 0.5; cursor: default; }
  `,
})
export class OptionsComponent {
  private readonly api = inject(ApiService);
  private readonly notifications = inject(NotificationService);

  readonly report = signal<OptionReport>({
    positions: [], transactions: [],
    totalMarketValue: 0, totalUnrealized: 0, realizedPL: 0,
  });
  readonly loadError = signal<string | null>(null);
  readonly saveError = signal<string | null>(null);
  readonly busy = signal(false);

  readonly form = signal({
    underlying: '', type: 'CALL', strike: '', expiration: '',
    action: 'BUY', contracts: '', premium: '', tradeDate: '', description: '',
  });

  constructor() {
    this.load();
  }

  r() {
    return this.report();
  }

  f() {
    return this.form();
  }

  setF(field: string, value: string): void {
    this.form.update((cur) => ({ ...cur, [field]: value }));
  }

  load(): void {
    this.api.options().subscribe({
      next: (r) => {
        this.report.set(r);
        this.loadError.set(null);
      },
      error: () => this.loadError.set('Could not load options — is the backend running?'),
    });
  }

  add(): void {
    const f = this.form();
    const underlying = f.underlying.trim().toUpperCase();
    const strike = Number(f.strike);
    const contracts = Number(f.contracts);
    const premium = Number(f.premium);
    if (!underlying || !f.expiration || !f.strike || !f.contracts || !f.premium) {
      this.saveError.set('Fill in underlying, type, strike, expiration, contracts, and premium.');
      return;
    }
    if (Number.isNaN(strike) || strike <= 0 || Number.isNaN(contracts) || contracts <= 0
        || Number.isNaN(premium) || premium <= 0) {
      this.saveError.set('Strike, contracts, and premium must be positive numbers.');
      return;
    }
    this.busy.set(true);
    this.saveError.set(null);
    this.api.addOption({
      underlying,
      optionType: f.type,
      strike,
      expiration: f.expiration,
      action: f.action,
      contracts,
      premium,
      tradeDate: f.tradeDate || null,
      description: f.description.trim() || null,
    }).subscribe({
      next: (r) => {
        this.busy.set(false);
        this.report.set(r);
        this.form.update((cur) => ({ ...cur, strike: '', contracts: '', premium: '', description: '' }));
      },
      error: () => {
        this.busy.set(false);
        this.saveError.set('Could not save the trade.');
      },
    });
  }

  async remove(t: OptionTxn): Promise<void> {
    const ok = await this.notifications.confirm(
      'Delete this trade line? Positions and P&L will be recalculated.',
      { confirmLabel: 'Delete', cancelLabel: 'Keep' });
    if (!ok) return;
    this.api.deleteOption(t.id).subscribe({
      next: () => { this.load(); this.notifications.success('Trade line deleted'); },
      error: () => this.notifications.error('Could not delete the trade.'),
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
}