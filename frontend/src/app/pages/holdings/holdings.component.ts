import { Component, computed, ElementRef, effect, inject, OnDestroy, signal, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { ArcElement, Chart, DoughnutController, Tooltip } from 'chart.js';
import { forkJoin } from 'rxjs';
import { ApiService } from '../../core/api.service';
import { NotificationService } from '../../core/notification.service';
import { AppTopbarComponent } from '../../core/topbar.component';
import { RangeChipsComponent } from '../../core/range-chips.component';
import { AuthService } from '../../core/auth.service';
import {
  AccountView,
  HoldingLot,
  HoldingView,
  PerformanceView,
  TransactionView,
} from '../../core/models';

Chart.register(DoughnutController, ArcElement, Tooltip);

interface AllocSlice {
  label: string;
  name: string;
  value: number;
  /** Total shares held across all accounts (0 for cash/aggregate wedges). */
  qty: number;
  color: string;
}

interface PortfolioTotals {
  value: number;
  dayPl: number;
  dayPct: number;
  totalPl: number;
  totalPlPct: number;
  costBasis: number;
}

interface Portfolio {
  accountId: number;
  accountName: string;
  source: string | null;
  cash: number;
  holdings: HoldingView[];
  totals: PortfolioTotals;
  /** Plaid daily account balance (null for manual/unknown). */
  accountBalance: number | null;
  /** Plaid "available" — the institution's cash position when reported. */
  availableBalance: number | null;
  /** True when Plaid reports available < balance: available IS the cash. */
  usesAvailableCash: boolean;
  /** Positions vs invested value (balance - available): matched | stale | gap | n/a. */
  matchState: 'matched' | 'gap' | 'stale' | null;
  /** invested value - recorded stock positions (>0 = missing positions). */
  gapAmount: number;
  /** When matchState === 'stale': today's positions minus their value at the
   *  prior close — the one-day price move that explains the balance gap. */
  staleAmount: number;
  /** Cash figure to display: Plaid available, else inferred balance - positions. */
  estimatedCash: number | null;
  /** Stock positions only — cash-equivalent holdings (MMF, sweeps) excluded. */
  stocks: number;
  /** The cash portion: the institution's reported balance figure, or the
   *  manual account's editable cash. Null when neither applies. */
  displayCash: number | null;
  /** Total value = cash + stock positions. */
  displayValue: number;
  /** Plaid account that returned no positions — shown so it can be filled in. */
  empty: boolean;
}

interface RangePortfolioTotals {
  startValue: number;
  endValue: number;
  change: number;
  changePct: number;
}

interface RangePortfolio {
  accountId: number;
  accountName: string;
  rows: PerformanceView[];
  totals: RangePortfolioTotals;
}

@Component({
  selector: 'app-holdings',
  imports: [AppTopbarComponent, CommonModule, FormsModule, RangeChipsComponent],
  template: `
    <app-topbar />

    <main>
      @if (loadError()) {
        <p class="error">{{ loadError() }}</p>
      }

      @if (cashAutoHoldings().length && !reviewDismissed()) {
        <section class="table-card review-banner">
          <strong>{{ cashAutoHoldings().length }}</strong>
          position{{ cashAutoHoldings().length === 1 ? '' : 's' }} look{{ cashAutoHoldings().length === 1 ? 's' : '' }}
          like cash (name-based detection). They're counted as cash until you say otherwise.
          <button class="chip refresh" (click)="openReview()">Review</button>
          <button class="chip" (click)="reviewDismissed.set(true)">Dismiss</button>
        </section>
      }

      @if (reviewOpen()) {
        <div class="review-overlay" (click)="closeReview()">
          <div class="review-dialog" (click)="$event.stopPropagation()">
            <h3>Review cash positions</h3>
            <p class="muted small">
              Checked positions count as <strong>cash</strong> (out of symbol allocation).
              Unchecked are marked as investments — the banner won't ask again either way.
            </p>
            @for (h of cashAutoHoldings(); track h.id) {
              <label class="review-row">
                <input type="checkbox"
                       [checked]="reviewChecks()[h.id] !== false"
                       (change)="setReviewCheck(h.id, $any($event.target).checked)" />
                <span class="rr-name">{{ h.securityName || h.symbol }}</span>
                <span class="muted small rr-acct">{{ h.accountName }}</span>
                <span class="num rr-val">{{ money(h.totalValue) }}</span>
              </label>
            }
            <div class="review-actions">
              <button (click)="applyReview()" [disabled]="reviewBusy()">
                {{ reviewBusy() ? 'Applying…' : 'Apply' }}
              </button>
              <button class="chip" (click)="closeReview()">Cancel</button>
            </div>
          </div>
        </div>
      }

      <section class="toolbar">
        <div class="range-inputs">
          @if (!singleDay()) {
            <label>From <input type="date" [ngModel]="from()" (ngModelChange)="from.set($event)" (change)="applyRange()" /></label>
            <label>To <input type="date" [ngModel]="to()" (ngModelChange)="to.set($event)" (change)="applyRange()" /></label>
          } @else {
            <label>Day <input type="date" [ngModel]="from()" (ngModelChange)="pickSingleDay($event)" /></label>
          }
        </div>
        <div class="presets">
          @if (rangeError()) {
            <span class="range-error">{{ rangeError() }}</span>
          }
          <app-range-chips #rangeChips (range)="onRangeChips($event)" />
          <button class="chip" [class.active]="singleDay()" (click)="toggleSingleDay()" title="One date vs the previous trading day — portfolio performance only">
            📅 Single day
          </button>
          @if (rangeActive() && !singleDay()) {
            <button class="chip clear" (click)="clearRange()">✕ Clear range</button>
          }
          <button class="chip refresh" (click)="updatePrices()" [disabled]="priceBusy()">
            {{ priceBusy() ? 'Updating…' : '↻ Update prices' }}
          </button>
        </div>
      </section>
      @if (priceMsg()) {
        <p class="price-msg">{{ priceMsg() }}</p>
      }

      @if (pendingTrades().length) {
        <section class="table-card pending-card">
          <h2>Pending trades
            <span class="muted small-note" style="font-weight: 400">· settling from recent activity — disappears as they clear</span>
          </h2>
          <table>
            <tbody>
              @for (t of pendingTrades(); track t.id) {
                <tr>
                  <td class="nowrap muted">{{ t.date }}</td>
                  <td>
                    <span class="trade-name">{{ t.merchantName || t.name }}</span>
                    <span class="pending-badge">pending</span>
                    @if (t.category) { <span class="muted small-note">{{ t.category }}</span> }
                  </td>
                  <td class="muted">{{ t.accountName }}</td>
                  <td class="right num"
                      [class.negative]="t.amount > 0"
                      [class.positive]="t.amount <= 0">
                    {{ t.amount > 0 ? '−' : '+' }}{{ money(Math.abs(t.amount)) }}
                  </td>
                </tr>
              }
            </tbody>
          </table>
          <p class="muted small-note">
            Source: Plaid transactions feed. Trades update positions after the next holdings sync + price refresh.
          </p>
        </section>
      }

      @if (!holdings().length && !loadError()) {
        <section class="table-card">
          <p class="muted">
            No holdings yet. Link an investment account, import HSBC files, or sync.
          </p>
        </section>
      }

      @if (rangeActive() || singleDayView()) {
        <!-- ================= RANGE MODE ================= -->
        <section class="cards">
          <div class="card highlight">
            <span class="label">Value at {{ singleDay() ? from() : to() }}</span>
            <span class="value">{{ money(rangeTotals().endValue) }}</span>
            <span class="sub">{{ rangeRows().length }} positions · {{ singleDay() ? 'vs previous trading day ' + (prevDay() || '—') : 'from ' + (rangeRows()[0]?.startDate || from()) }}</span>
          </div>
          <div class="card">
            <span class="label">{{ singleDay() ? 'Day P&amp;L' : 'Range P&amp;L' }}</span>
            <span class="value" [class.positive]="rangeTotals().change >= 0" [class.negative]="rangeTotals().change < 0">
              {{ signedMoney(rangeTotals().change) }}
            </span>
            <span class="sub" [class.positive]="rangeTotals().changePct >= 0" [class.negative]="rangeTotals().changePct < 0">
              {{ rangeTotals().changePct >= 0 ? '+' : '' }}{{ rangeTotals().changePct.toFixed(2) }}%
            </span>
          </div>
          <div class="card">
            <span class="label">Value at {{ rangeRows()[0]?.startDate || from() }}</span>
            <span class="value">{{ money(rangeTotals().startValue) }}</span>
            @if (singleDay()) { <span class="sub">previous trading day</span> }
          </div>
        </section>

        @for (p of rangePortfolios(); track p.accountId) {
          <section class="portfolio">
            <div class="portfolio-head">
              <h2>{{ p.accountName }}</h2>
              <div class="portfolio-stats">
                <span class="stat">
                  <span class="stat-label">{{ singleDay() ? 'Day P&amp;L' : 'Range P&amp;L' }}</span>
                  <span class="stat-value" [class.positive]="p.totals.change >= 0" [class.negative]="p.totals.change < 0">
                    {{ signedMoney(p.totals.change) }}
                    ({{ p.totals.changePct >= 0 ? '+' : '' }}{{ p.totals.changePct.toFixed(2) }}%)
                  </span>
                </span>
                <span class="stat">
                  <span class="stat-label">Value</span>
                  <span class="stat-value">{{ money(p.totals.startValue) }} → {{ money(p.totals.endValue) }}</span>
                </span>
              </div>
            </div>

            <div class="table-card">
              <table>
                <thead>
                  <tr>
                    <th>Symbol</th>
                    <th>Name</th>
                    <th class="right">Qty</th>
                    <th class="right">Start px</th>
                    <th class="right">End px</th>
                    <th class="right">Change</th>
                    <th class="right">Position P&amp;L</th>
                    <th class="right">Value at end</th>
                  </tr>
                </thead>
                <tbody>
                  @for (r of p.rows; track r.holdingId) {
                    <tr>
                      <td class="symbol">{{ r.symbol || '—' }}</td>
                      <td>{{ r.securityName || '—' }}</td>
                      <td class="right num">{{ qty(r.quantity) }}</td>
                      <td class="right num">{{ money(r.startPrice) }}</td>
                      <td class="right num">{{ money(r.endPrice) }}</td>
                      <td class="right num"
                          [class.positive]="(r.changePct ?? 0) >= 0"
                          [class.negative]="(r.changePct ?? 0) < 0">
                        @if (r.changePct !== null) {
                          {{ r.changePct >= 0 ? '+' : '' }}{{ r.changePct.toFixed(2) }}%
                        } @else { no data }
                      </td>
                      <td class="right num"
                          [class.positive]="(r.positionChange ?? 0) >= 0"
                          [class.negative]="(r.positionChange ?? 0) < 0">
                        @if (r.positionChange !== null) {
                          {{ signedMoney(r.positionChange) }}
                        } @else { — }
                      </td>
                      <td class="right num">{{ money(r.valueAtEnd) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </section>
        }
      } @else {
        <!-- ================= CURRENT MODE ================= -->
        <section class="cards">
          <div class="card highlight">
            <span class="label">Total value — all portfolios</span>
            <span class="value">{{ money(totals().value + totalCash()) }}</span>
            <span class="sub">{{ holdings().length }} positions across {{ portfolios().length }}
              {{ portfolios().length === 1 ? 'portfolio' : 'portfolios' }}
              @if (totalCash() !== 0) { · incl. {{ money(totalCash()) }} cash }</span>
          </div>
          <div class="card">
            <span class="label">Total cost</span>
            <span class="value">{{ money(totals().costBasis) }}</span>
            <span class="sub">cost basis of open positions</span>
          </div>
          <div class="card">
            <span class="label">Day P&amp;L</span>
            <span class="value" [class.positive]="totals().dayPl >= 0" [class.negative]="totals().dayPl < 0">
              {{ signedMoney(totals().dayPl) }}
            </span>
            <span class="sub" [class.positive]="totals().dayPct >= 0" [class.negative]="totals().dayPct < 0">
              {{ totals().dayPct >= 0 ? '+' : '' }}{{ totals().dayPct.toFixed(2) }}%
            </span>
          </div>
          <div class="card">
            <span class="label">Total gain / loss</span>
            <span class="value" [class.positive]="totals().totalPl >= 0" [class.negative]="totals().totalPl < 0">
              {{ signedMoney(totals().totalPl) }}
            </span>
            <span class="sub" [class.positive]="totals().totalPlPct >= 0" [class.negative]="totals().totalPlPct < 0">
              {{ totals().totalPlPct >= 0 ? '+' : '' }}{{ totals().totalPlPct.toFixed(2) }}%
            </span>
          </div>
        </section>

        @if (symbolAllocation().length) {
          <section class="table-card alloc-card">
            <h2>Allocation by symbol
              <span class="muted small-note" style="font-weight: 400">· position values across all portfolios</span>
            </h2>
            <div class="alloc">
              <div class="alloc-chart"><canvas #allocCanvas></canvas></div>
              <ul class="alloc-legend">
                @for (s of symbolAllocation(); track s.label) {
                  <li>
                    <span class="swatch" [style.background]="s.color"></span>
                    <span class="alloc-sym">{{ s.label }}</span>
                    <span class="muted small-note alloc-name">{{ s.name }}</span>
                    @if (s.qty > 0) {
                      <span class="muted small-note alloc-qty">{{ qty(s.qty) }} sh</span>
                    }
                    <span class="alloc-value">{{ money(s.value) }}</span>
                    <span class="muted small-note">{{ pctOf(s) }}</span>
                  </li>
                }
              </ul>
            </div>
          </section>
        }

        @for (p of portfolios(); track p.accountId) {
          <section class="portfolio" id="acct-{{ p.accountId }}">
            <div class="portfolio-head">
              <div class="portfolio-title">
                <h2>{{ p.accountName }}</h2>
                @if (p.source !== 'MANUAL') {
                  <button class="chip mini" [class.gap-hint]="p.matchState === 'gap' && p.gapAmount > 0"
                          title="Manually add a position (for accounts Plaid returns nothing for)"
                          (click)="togglePositionForm(p.accountId)">+ Add position</button>
                }
              </div>
              <div class="portfolio-stats">
                <span class="stat" title="Cash + stock positions">
                  <span class="stat-label">Value</span>
                  <span class="stat-value">{{ money(p.displayValue) }}</span>
                </span>
                <span class="stat" title="Stock positions — excludes cash-equivalent holdings (money market, sweeps)">
                  <span class="stat-label">Stocks</span>
                  <span class="stat-value">{{ money(p.stocks) }}</span>
                </span>
                @if (p.displayCash !== null) {
                  <span class="stat" [title]="p.usesAvailableCash
                    ? 'Plaid available balance — the institution reports this as the cash position'
                    : p.source === 'MANUAL'
                      ? 'Editable cash balance for this manual account'
                      : 'Inferred: Plaid daily balance minus position values — cash & settlements'">
                    <span class="stat-label">{{ p.usesAvailableCash || p.source === 'MANUAL' ? 'Cash' : 'Cash &amp; other' }}</span>
                    <span class="stat-value">{{ money(p.displayCash) }}</span>
                  </span>
                }
                <span class="stat" title="Cost basis of this account's open positions">
                  <span class="stat-label">Cost</span>
                  <span class="stat-value">{{ money(p.totals.costBasis) }}</span>
                </span>
                @if (!p.empty) {
                <span class="stat">
                  <span class="stat-label">Day P&amp;L</span>
                  <span class="stat-value" [class.positive]="p.totals.dayPl >= 0" [class.negative]="p.totals.dayPl < 0">
                    {{ signedMoney(p.totals.dayPl) }}
                    ({{ p.totals.dayPct >= 0 ? '+' : '' }}{{ p.totals.dayPct.toFixed(2) }}%)
                  </span>
                </span>
                <span class="stat">
                  <span class="stat-label">Total P&amp;L</span>
                  <span class="stat-value" [class.positive]="p.totals.totalPl >= 0" [class.negative]="p.totals.totalPl < 0">
                    {{ signedMoney(p.totals.totalPl) }}
                    ({{ p.totals.totalPlPct >= 0 ? '+' : '' }}{{ p.totals.totalPlPct.toFixed(2) }}%)
                  </span>
                </span>
                }
              </div>
            </div>

            @if (p.matchState === 'matched' && !p.empty) {
              <p class="match-note ok">✓ Recorded positions match the invested value the institution reports
                — {{ money(p.accountBalance) }} total − {{ money(p.availableBalance) }} cash</p>
            }
            @if (p.matchState === 'stale') {
              <p class="match-note ok">✓ Recorded positions match — the institution's balance is
                still valued at the previous trading day's close. {{ money(p.staleAmount) }} of the
                difference is one day of price movement, not missing positions —
                it resolves on the next balance refresh.</p>
            }
            @if (p.matchState === 'gap' && p.gapAmount > 0) {
              <p class="match-note warn">⚠ {{ money(p.gapAmount) }} of the invested value
                ({{ money(p.accountBalance) }} total − {{ money(p.availableBalance) }} cash) has no recorded position —
                likely a recent purchase. Use “+ Add position” to enter it manually.</p>
            }
            @if (p.matchState === 'gap' && p.gapAmount <= 0) {
              <p class="match-note warn">⚠ Recorded positions exceed the invested value the institution reports
                by {{ money(-p.gapAmount) }} — prices may have moved, or a position was sold. Check the purchase history.</p>
            }

            <div class="table-card">
              @if (posFormFor() === p.accountId) {
                <div class="lot-form">
                  <label>Symbol
                    <input type="text" [ngModel]="posSymbol()" (ngModelChange)="posSymbol.set($event)"
                           placeholder="AAPL" style="width: 7rem; text-transform: uppercase" />
                  </label>
                  <label>Qty
                    <input type="number" step="0.0001" [ngModel]="posQty()" (ngModelChange)="posQty.set($event)" placeholder="10" />
                  </label>
                  <label>Price/share ($)
                    <input type="number" step="0.01" [ngModel]="posPrice()" (ngModelChange)="posPrice.set($event)" placeholder="optional" />
                  </label>
                  <label>Purchased
                    <input type="date" [ngModel]="posDate()" (ngModelChange)="posDate.set($event)" />
                  </label>
                  <button class="chip refresh" (click)="submitPosition(p)" [disabled]="posBusy()">Add position</button>
                  <button class="chip" (click)="posFormFor.set(null)">Cancel</button>
                  @if (posMsg()) {
                    <span class="small-note" [class.error]="!posMsgOk()" [class.positive]="posMsgOk()">{{ posMsg() }}</span>
                  }
                </div>
              }
              @if (p.empty) {
                <p class="muted small-note" style="margin: 0.2rem 0 0.6rem">
                  Plaid returns no positions for this account — add them manually above, or bulk-import
                  Fidelity tax lots on the Import page, to get a semi-accurate picture.
                </p>
              } @else {
              <table class="positions">
                <thead>
                  <tr>
                    <th class="sortable" title="Sort" (click)="togglePosSort(p.accountId, 'symbol')">Symbol{{ sortArrow(p.accountId, 'symbol') }}</th>
                    <th class="sortable" title="Sort" (click)="togglePosSort(p.accountId, 'name')">Name{{ sortArrow(p.accountId, 'name') }}</th>
                    <th class="right sortable" title="Date the price was stamped (Plaid sync / latest history point) — can lag the market close by a session" (click)="togglePosSort(p.accountId, 'asof')">Price date{{ sortArrow(p.accountId, 'asof') }}</th>
                    <th class="right sortable" title="Sort" (click)="togglePosSort(p.accountId, 'qty')">Qty{{ sortArrow(p.accountId, 'qty') }}</th>
                    <th class="right sortable" title="Sort" (click)="togglePosSort(p.accountId, 'price')">Price{{ sortArrow(p.accountId, 'price') }}</th>
                    <th class="right sortable" title="Sort" (click)="togglePosSort(p.accountId, 'value')">Value{{ sortArrow(p.accountId, 'value') }}</th>
                    <th class="right sortable" title="Sort" (click)="togglePosSort(p.accountId, 'weight')">Weight{{ sortArrow(p.accountId, 'weight') }}</th>
                    <th class="right sortable" title="Daily price change per share" (click)="togglePosSort(p.accountId, 'dayPx')">Day{{ sortArrow(p.accountId, 'dayPx') }}</th>
                    <th class="right sortable" title="Sort — position dollars: per-share change × shares" (click)="togglePosSort(p.accountId, 'day')">Day P&amp;L{{ sortArrow(p.accountId, 'day') }}</th>
                    <th class="right sortable" title="Sort — day change percent" (click)="togglePosSort(p.accountId, 'dayPct')">Day %{{ sortArrow(p.accountId, 'dayPct') }}</th>
                    <th class="right sortable" title="Sort" (click)="togglePosSort(p.accountId, 'pl')">Total P&amp;L{{ sortArrow(p.accountId, 'pl') }}</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  @for (h of sortedHoldings(p); track h.id) {
                    <tr>
                      <td class="symbol">
                        <button class="chevron" title="Purchase & sale history"
                                (click)="toggleExpand(h.id)">{{ expandedId() === h.id ? '▾' : '▸' }}</button>
                        {{ h.symbol || '—' }}
                        @if (h.cash) { <span class="cash-badge">cash</span> }
                        @if ((h.soldQuantity ?? 0) > 0.0001) {
                          <span class="sold-badge" title="{{ qty(h.soldQuantity) }} share(s) sold — see Realized gain / loss">{{ qty(h.soldQuantity) }} sold</span>
                        }
                        @if (!h.symbol && !h.cash) {
                          <button class="chip mini" title="Assign a Yahoo symbol (mutual funds arrive without tickers)"
                                  (click)="startSymbolSetup(h)">+ symbol</button>
                        }
                      </td>
                      <td>{{ h.securityName || '—' }}</td>
                      <td class="right num">
                        @if (h.priceAsOf) {
                          <span class="asof">{{ asOfLabel(h.priceAsOf) }}</span>
                        } @else { — }
                      </td>
                      <td class="right num">
                        {{ qty(h.quantity) }}
                        @if ((h.soldQuantity ?? 0) > 0.0001) {
                          <span class="muted small-note">({{ qty((h.quantity ?? 0) - (h.soldQuantity ?? 0)) }} left)</span>
                        }
                      </td>
                      <td class="right num">
                        {{ money(h.price) }}
                        @if (isStalePrice(h)) {
                          <span class="stale-badge" [title]="'Price as of ' + h.priceAsOf + ' — not refreshed since (no symbol assigned?)'">est.</span>
                        }
                      </td>
                      <td class="right num">{{ money(h.totalValue) }}</td>
                      <td class="right num muted">{{ weight(h, p) }}</td>
                      <td class="right num"
                          [class.positive]="(h.dailyChange ?? 0) >= 0"
                          [class.negative]="(h.dailyChange ?? 0) < 0">
                        {{ signedMoney(h.dailyChange) }}
                      </td>
                      <td class="right num"
                          [class.positive]="(dayPL(h) ?? 0) >= 0"
                          [class.negative]="(dayPL(h) ?? 0) < 0">
                        {{ dayPL(h) !== null ? signedMoney(dayPL(h)!) : '—' }}
                      </td>
                      <td class="right num"
                          [class.positive]="(h.dailyChangePct ?? 0) >= 0"
                          [class.negative]="(h.dailyChangePct ?? 0) < 0">
                        @if (h.dailyChangePct !== null) {
                          {{ (h.dailyChangePct >= 0 ? '+' : '') + h.dailyChangePct.toFixed(2) + '%' }}
                        } @else { — }
                      </td>
                      <td class="right num"
                          [class.positive]="(h.totalPL ?? 0) >= 0"
                          [class.negative]="(h.totalPL ?? 0) < 0">
                        @if (h.totalPL !== null) {
                          {{ signedMoney(h.totalPL) }}
                        } @else { — }
                      </td>
                      <td class="right">
                        @if (h.accountSource === 'MANUAL') {
                          <button class="icon-btn danger" title="Delete position"
                                  (click)="removeHolding(h)">✕</button>
                        }
                      </td>
                    </tr>
                    @if (expandedId() === h.id) {
                      <tr>
                        <td colspan="11">
                          <div class="lot-panel">
                            <h4>
                              @if (symbolEditing() === h.id) {
                                <input class="sym-input" type="text" [ngModel]="symDraft()"
                                       (ngModelChange)="onSymInput($event)" (keyup.enter)="saveSymbolEdit(h)"
                                       [placeholder]="h.accountSource === 'MANUAL' ? 'Symbol' : 'Ticker or fund name — Yahoo-validated'" />
                                <button class="chip refresh" (click)="saveSymbolEdit(h)">Save</button>
                                <button class="chip" (click)="symbolEditing.set(null)">Cancel</button>
                                @if (h.accountSource !== 'MANUAL') {
                                  <span class="muted small-note">validated on Yahoo · history backfills · Plaid syncs won’t overwrite</span>
                                }
                                @if (symStatus(); as st) {
                                  <span class="small-note sym-status" [class.positive]="st.valid && !st.checking"
                                        [class.negative]="!st.valid && !st.checking" [class.muted]="st.checking">{{ st.text }}</span>
                                }
                              } @else {
                                <span class="lot-title">Purchase history&nbsp;—&nbsp;{{ h.symbol || h.securityName }}</span>
                                <button class="icon-btn" title="Edit symbol" (click)="startSymbolEdit(h)">✎</button>
                                <button class="chip mini" [class.on]="h.cash"
                                        [title]="h.cash ? 'Unmark as cash' : 'Mark as cash — counts toward cash, out of symbol allocation'"
                                        (click)="toggleCash(h)">{{ h.cash ? 'Unmark cash' : 'Mark as cash' }}</button>
                                @if (h.lots.length) {
                                  <button class="chip mini" title="Re-derive this position's quantity & cost basis from its purchase lots"
                                          (click)="syncFromLotsAction(h)">⟳ Sync from lots</button>
                                }
                              }
                            </h4>
                            @if (!h.lots.length) {
                              <p class="muted small-note">
                                @if (h.accountSource === 'MANUAL') {
                                  No purchases recorded yet.
                                } @else {
                                  No purchase dates yet — this institution doesn't return lot
                                  history through Plaid. Add purchases from your cost-basis
                                  export (e.g. Schwab/Fidelity gain &amp; loss reports) below.
                                }
                              </p>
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
                                      <td class="nowrap">
                                        {{ lot.purchaseDate || '—' }}
                                        @if ((lot.soldQuantity ?? 0) > 0.0001) {
                                          <span class="sold-badge">{{ qty(lot.soldQuantity) }} sold</span>
                                        }
                                      </td>
                                      <td class="right num">
                                        {{ qty(lot.quantity) }}
                                        @if ((lot.soldQuantity ?? 0) > 0.0001 && (lot.quantity ?? 0) - (lot.soldQuantity ?? 0) > 0.0001) {
                                          <span class="muted small-note">({{ qty((lot.quantity ?? 0) - (lot.soldQuantity ?? 0)) }} left)</span>
                                        }
                                      </td>
                                      <td class="right num">{{ money(lot.pricePerShare) }}</td>
                                      <td class="right num" [title]="lot.totalCost != null ? 'User-entered total cost — takes precedence over qty × price' : 'Quantity × price/share'">{{ money(lot.costBasis) }}</td>
                                      <td class="right nowrap">
                                        <button class="icon-btn" title="Sell shares from this purchase (partial allowed)"
                                                (click)="toggleLotSale(lot, h)">$</button>
                                        <button class="icon-btn" title="Edit this purchase"
                                                (click)="toggleLotEdit(lot)">✎</button>
                                        <button class="icon-btn danger" title="Delete this purchase"
                                                (click)="removeLot(lot)">✕</button>
                                      </td>
                                    </tr>
                                    @if (lotEditId() === lot.id) {
                                      <tr>
                                        <td colspan="5">
                                          <div class="lot-form">
                                            <label>Purchased
                                              <input type="date" [ngModel]="leDate()" (ngModelChange)="leDate.set($event)" />
                                            </label>
                                            <label>Qty
                                              <input type="number" [ngModel]="leQty()" (ngModelChange)="leQty.set($event)" />
                                            </label>
                                            <label>Price/share ($)
                                              <input type="number" step="0.01" [ngModel]="lePrice()" (ngModelChange)="lePrice.set($event)" />
                                            </label>
                                            <label>Total cost ($)
                                              <input type="number" step="0.01" [ngModel]="leCost()" (ngModelChange)="leCost.set($event)" placeholder="optional — wins over qty × price" />
                                            </label>
                                            <button class="chip refresh" (click)="saveLotEdit(lot)" [disabled]="lotBusy()">Save</button>
                                            <button class="chip" (click)="lotEditId.set(null)">Cancel</button>
                                            @if (lotEditMsg()) { <span class="error small-note">{{ lotEditMsg() }}</span> }
                                          </div>
                                        </td>
                                      </tr>
                                    }
                                    @if (lotSaleId() === lot.id) {
                                      <tr>
                                        <td colspan="5">
                                          <div class="lot-form">
                                            <span class="muted small-note" style="align-self: center">
                                              Sell from {{ lot.purchaseDate || 'this purchase' }} —
                                              {{ qty(lotRemaining(lot)) }} of {{ qty(lot.quantity) }} shares still held
                                            </span>
                                            <label>Shares
                                              <input type="number" step="0.0001" [ngModel]="lsQty()" (ngModelChange)="lsQty.set($event)" />
                                            </label>
                                            <label>Sale price/share ($)
                                              <input type="number" step="0.01" [ngModel]="lsPrice()" (ngModelChange)="lsPrice.set($event)" placeholder="optional" />
                                            </label>
                                            <label>Proceeds ($)
                                              <input type="number" step="0.01" [ngModel]="lsProceeds()" (ngModelChange)="lsProceeds.set($event)" placeholder="optional — wins over qty × price" />
                                            </label>
                                            <label>Sold on
                                              <input type="date" [ngModel]="lsDate()" (ngModelChange)="lsDate.set($event)" />
                                            </label>
                                            <button class="chip refresh" (click)="confirmLotSale(lot, h)" [disabled]="lsBusy()">Confirm sale</button>
                                            <button class="chip" (click)="lotSaleId.set(null)">Cancel</button>
                                            @if (lsMsg()) {
                                              <span class="small-note" [class.error]="!lsMsgOk()" [class.positive]="lsMsgOk()">{{ lsMsg() }}</span>
                                            }
                                          </div>
                                        </td>
                                      </tr>
                                    }
                                  }
                                </tbody>
                              </table>
                            }
                            @if (lotCoverage(h); as cov) {
                              @if (cov.residualQty > 0.0001) {
                                <p class="muted small-note">
                                  ≈ {{ qty(cov.residualQty) }} share{{ cov.residualQty === 1 ? '' : 's' }}
                                  @if (cov.residualAvg !== null) { · ~{{ money(cov.residualAvg) }}/share }
                                  @if (cov.residualCost > 0) { · ~{{ money(cov.residualCost) }} basis }
                                  — date unknown, inferred from the institution total minus recorded lots
                                </p>
                              } @else if (h.lots.length) {
                                <p class="small-note covered-note">✓ Recorded lots cover the full position</p>
                              }
                            }
                            <div class="lot-form">
                                <label>Purchased
                                  <input type="date" [ngModel]="lotDate()" (ngModelChange)="lotDate.set($event)" />
                                </label>
                                <label>Qty
                                  <input type="number" [ngModel]="lotQty()" (ngModelChange)="lotQty.set($event)" placeholder="10" />
                                </label>
                                <label>Price/share ($)
                                  <input type="number" step="0.01" [ngModel]="lotPrice()" (ngModelChange)="lotPrice.set($event)" placeholder="optional" />
                                </label>
                                <label>Total cost ($)
                                  <input type="number" step="0.01" [ngModel]="lotCost()" (ngModelChange)="lotCost.set($event)" placeholder="optional — wins over qty × price" />
                                </label>
                                <button class="chip refresh" (click)="addLotPurchase(h)" [disabled]="lotBusy()">
                                  + Add purchase
                                </button>
                                @if (lotMsg()) { <span class="error small-note">{{ lotMsg() }}</span> }
                              </div>
                              <p class="muted small-note">
                                @if (h.accountSource === 'MANUAL') {
                                  Position qty and cost basis are aggregated from these purchases.
                                } @else {
                                  Plaid's quantity &amp; cost basis stay authoritative — these lots
                                  add the purchase DATES on top.
                                }
                              </p>
                              <div class="lot-form sale-form">
                                <label>Sold on
                                  <input type="date" [ngModel]="saleDate()" (ngModelChange)="saleDate.set($event)" />
                                </label>
                                <label>Qty
                                  <input type="number" [ngModel]="saleQty()" (ngModelChange)="saleQty.set($event)" placeholder="10" />
                                </label>
                                <label>Sale price/share ($)
                                  <input type="number" step="0.01" [ngModel]="salePrice()" (ngModelChange)="salePrice.set($event)" placeholder="optional" />
                                </label>
                                <label>Proceeds ($)
                                  <input type="number" step="0.01" [ngModel]="saleProceeds()" (ngModelChange)="saleProceeds.set($event)" placeholder="optional — wins over qty × price" />
                                </label>
                                <label>Method
                                  <select [ngModel]="saleMethod()" (ngModelChange)="saleMethod.set($event)">
                                    <option value="FIFO">FIFO — oldest first</option>
                                    <option value="LIFO">LIFO — newest first</option>
                                  </select>
                                </label>
                                <button class="chip refresh" (click)="recordSaleForm(h)" [disabled]="saleBusy()">
                                  {{ saleBusy() ? 'Recording…' : '+ Record sale' }}
                                </button>
                                @if (saleMsg()) {
                                  <span class="small-note" [class.error]="!saleMsgOk()" [class.positive]="saleMsgOk()">{{ saleMsg() }}</span>
                                }
                              </div>
                              <p class="muted small-note">
                                Shares are matched against your purchase lots {{ saleMethod() === 'LIFO' ? 'newest-first (LIFO)' : 'oldest-first (FIFO)' }} —
                                purchase history stays intact; consumed shares show on each lot, and the sale posts to Realized gain / loss.
                              </p>
                          </div>
                        </td>
                      </tr>
                    }
                  }
                </tbody>
              </table>
              }
              @if (p.source === 'MANUAL') {
                <div class="cash-row">
                  <span class="cash-label">Cash balance</span>
                  @if (cashEditId() === p.accountId) {
                    <input class="cash-input" type="number" step="0.01" placeholder="0.00"
                           [ngModel]="cashDraft()" (ngModelChange)="cashDraft.set($event)"
                           (keyup.enter)="saveCash(p)" />
                    <button class="chip refresh" (click)="saveCash(p)" [disabled]="cashBusy()">Save</button>
                    <button class="chip" (click)="cashEditId.set(null)">Cancel</button>
                  } @else {
                    <span class="cash-value">{{ money(p.cash) }}</span>
                    <button class="chip" (click)="startCashEdit(p)">✎ Edit</button>
                  }
                  @if (cashMsg()) {
                    <span class="error small-note">{{ cashMsg() }}</span>
                  }
                </div>
              }
            </div>
          </section>
        }

        @if (holdings().length) {
          <p class="muted note">
            Prices as of {{ latestPriceDate() || '—' }} · updated daily after market close (5:00 PM ET)
            @if (actionError()) { <span class="error"> · {{ actionError() }}</span> }
          </p>
        }
      }
    </main>
  `,
  styles: `
    :host { display: block; padding: 1rem 1.5rem 3rem; }
    .topbar {
      display: flex; justify-content: space-between; align-items: center;
      padding: 0.75rem 0; border-bottom: 1px solid var(--border); margin-bottom: 1.5rem;
    }
    nav { display: flex; gap: 1.25rem; }
    nav a { color: var(--muted); text-decoration: none; font-weight: 600; }
    nav a.active, nav a:hover { color: var(--accent); }
    .user { display: flex; align-items: center; gap: 0.75rem; color: var(--muted); font-size: 0.9rem; }
    .toolbar {
      display: flex; justify-content: space-between; align-items: center;
      flex-wrap: wrap; gap: 0.75rem; margin-bottom: 1.25rem;
    }
    .range-inputs { display: flex; gap: 0.75rem; }
    .range-inputs label { display: flex; align-items: center; gap: 0.4rem; font-size: 0.85rem; color: var(--muted); }
    .range-inputs input {
      padding: 0.4rem 0.6rem; border: 1px solid var(--border); border-radius: 8px;
      font-size: 0.9rem; background: var(--surface);
    }
    .presets { display: flex; gap: 0.4rem; }
    .chip {
      padding: 0.35rem 0.8rem; border: 1px solid var(--border); border-radius: 999px;
      background: var(--surface); color: var(--muted); font-size: 0.8rem; cursor: pointer;
    }
    .chip:hover { border-color: var(--accent); color: var(--accent); }
    .chip.active { border-color: var(--accent); color: var(--accent); background: rgb(var(--accent-rgb) / 0.10); font-weight: 600; }
    .chip.clear { color: var(--danger); border-color: var(--danger); }
    .chip.refresh { color: var(--accent); border-color: var(--accent); }
    .price-msg { font-size: 0.82rem; color: var(--muted); margin: -0.5rem 0 1rem; }
    .pending-card { margin-bottom: 1.25rem; border: 1px solid rgb(var(--accent-rgb) / 0.35); }
    .pending-card h2 { font-size: 0.95rem; margin: 0.5rem 0; }
    .trade-name { font-weight: 700; }
    .pending-badge {
      display: inline-block; margin-left: 0.5rem; padding: 0.05rem 0.5rem;
      font-size: 0.65rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em;
      color: #92400e; background: #fef3c7; border-radius: 999px; vertical-align: middle;
    }
    .range-error { color: var(--danger); font-size: 0.82rem; margin-right: 0.5rem; }
    .anchor-section { scroll-margin-top: 1rem; }
    .ugl-stats { display: flex; gap: 2.5rem; flex-wrap: wrap; padding: 0.25rem 0 0.5rem; }
    .bench-add {
      display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;
      margin: 0.5rem 0 0.75rem;
    }
    .bench-search { position: relative; }
    .bench-add input {
      padding: 0.4rem 0.6rem; border: 1px solid var(--border); border-radius: 8px;
      font-size: 0.88rem; background: var(--surface); width: 20rem;
    }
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
    .small-note { font-size: 0.78rem; margin: 0.6rem 0 0; }
    .nowrap { white-space: nowrap; }
    .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 1rem; margin-bottom: 1.5rem; }
    .card {
      background: var(--surface); border-radius: 12px; padding: 1.25rem;
      display: flex; flex-direction: column; gap: 0.3rem;
      box-shadow: 0 2px 12px rgb(0 0 0 / 0.06);
    }
    .card.highlight { background: var(--accent); color: var(--on-accent); }
    .card.highlight .label, .card.highlight .sub { color: var(--on-accent); opacity: 0.85; }
    .label { font-size: 0.85rem; color: var(--muted); }
    .value { font-size: 1.5rem; font-weight: 700; }
    .sub { font-size: 0.85rem; }
    /* scroll-margin keeps the section clear of the viewport edge (and of
       the fixed burger row on mobile) when a dashboard deep link lands here */
    .portfolio { margin-bottom: 2rem; scroll-margin-top: 1rem; }
    @media (max-width: 899px) { .portfolio { scroll-margin-top: 4rem; } }
    .portfolio-head {
      display: flex; justify-content: space-between; align-items: baseline;
      flex-wrap: wrap; gap: 0.75rem; margin-bottom: 0.6rem;
    }
    .portfolio-head h2 { margin: 0; font-size: 1.05rem; }
    .portfolio-title { display: flex; align-items: center; gap: 0.6rem; flex-wrap: wrap; }
    .match-note { font-size: 0.78rem; margin: 0.3rem 0 0.55rem; }
    .match-note.ok { color: var(--gain); }
    .match-note.warn { color: #b45309; }
    .chip.mini.gap-hint { border-color: var(--danger); color: var(--danger); font-weight: 700; }
    .portfolio-stats { display: flex; gap: 1.5rem; flex-wrap: wrap; }
    .stat { display: flex; flex-direction: column; }
    .stat-label { font-size: 0.72rem; text-transform: uppercase; color: var(--muted); }
    .stat-value { font-size: 0.95rem; font-weight: 700; font-variant-numeric: tabular-nums; }
    .positive { color: var(--gain); }
    .negative { color: var(--loss); }
    .card.highlight .positive { color: var(--on-accent); }
    .card.highlight .negative { color: var(--on-accent-negative); }
    .table-card {
      background: var(--surface); border-radius: 12px; padding: 0.75rem 1.25rem 1rem;
      box-shadow: 0 2px 12px rgb(0 0 0 / 0.06); margin-bottom: 1.25rem;
    }
    table { width: 100%; border-collapse: collapse; }
    /* Desktop: FIXED column geometry so every account table's columns line
       up vertically. Auto layout sizes each table independently from its own
       content (long security names stretched NAME, shifting every numeric
       column) — unnoticeable at 1280px, glaring on ultrawide. The Name
       column (2nd) absorbs the remainder and the table spans the full
       content width (2026-12-20: pixel max-width cap removed — user wants
       tables to use the whole screen; long names still ellipsize at the
       column edge). Mobile (≤899px) keeps auto layout + the global
       horizontal-scroll behavior untouched. */
    @media (min-width: 900px) {
      .portfolio .table-card > table { table-layout: fixed; }
      /* The fixed columns sum to ~1248px + NAME, so below a ~1900px viewport
         the slack-absorbing NAME column would collapse to ZERO and the table
         would overflow its card. Floor: NAME gets ≥14rem and the card scrolls
         horizontally until the viewport is wide enough for the table to fill
         the screen (then NAME absorbs all remaining slack — the intended
         full-width look). Every column of BOTH tables has an explicit width:
         with table-layout:fixed, unnamed columns share the slack equally, and
         one unnamed column left the whole leftover width stranded on a single
         cell instead of letting NAME absorb it (the “table not full screen”
         look). 2026-12-23: Sync date column added to the positions table —
         widths re-numbered and scoped per table so range mode keeps its old
         geometry. 2026-12-24: column renamed Sync date → Price date — it
         shows the date the displayed PRICE belongs to (Plaid's as-of date),
         not the date a sync ran. */
      .portfolio .table-card { overflow-x: auto; }
      .portfolio .table-card > table td:nth-child(2) {
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      }
      /* Main positions table (12 columns: Symbol, Name, Price date, Qty, Price,
         Value, Weight, Day, Day P&L, Day %, Total P&L, actions). */
      .portfolio .table-card > table.positions { min-width: 92rem; } /* 78rem fixed + 14rem NAME floor */
      .portfolio .table-card > table.positions th:nth-child(1)  { width: 11.5rem; } /* Symbol — wide enough for ticker + sold/cash badge on ONE line */
      .portfolio .table-card > table.positions th:nth-child(3)  { width: 6.5rem; }  /* Price date (MM/dd/yyyy) */
      .portfolio .table-card > table.positions th:nth-child(4)  { width: 6.5rem; }  /* Qty */
      .portfolio .table-card > table.positions th:nth-child(5)  { width: 7rem; }    /* Price */
      .portfolio .table-card > table.positions th:nth-child(6)  { width: 7.5rem; }  /* Value */
      .portfolio .table-card > table.positions th:nth-child(7)  { width: 6rem; }    /* Weight */
      .portfolio .table-card > table.positions th:nth-child(8)  { width: 7rem; }    /* Day */
      .portfolio .table-card > table.positions th:nth-child(9)  { width: 8.5rem; }  /* Day P&L */
      .portfolio .table-card > table.positions th:nth-child(10) { width: 6rem; }    /* Day % */
      .portfolio .table-card > table.positions th:nth-child(11) { width: 8.5rem; }  /* Total P&L */
      .portfolio .table-card > table.positions th:nth-child(12) { width: 3rem; }    /* actions */
      /* Range-mode table (8 columns: Symbol, Name, Qty, Start px, End px,
         Change, Position P&L, Value at end) — unchanged geometry. */
      .portfolio .table-card > table:not(.positions) { min-width: 85.5rem; } /* 71.5rem fixed + 14rem NAME floor */
      .portfolio .table-card > table:not(.positions) th:nth-child(1) { width: 11.5rem; } /* Symbol */
      .portfolio .table-card > table:not(.positions) th:nth-child(3) { width: 6.5rem; }  /* Qty */
      .portfolio .table-card > table:not(.positions) th:nth-child(4) { width: 7rem; }    /* Start px */
      .portfolio .table-card > table:not(.positions) th:nth-child(5) { width: 7.5rem; }  /* End px */
      .portfolio .table-card > table:not(.positions) th:nth-child(6) { width: 6rem; }    /* Change */
      .portfolio .table-card > table:not(.positions) th:nth-child(7) { width: 7rem; }    /* Position P&L */
      .portfolio .table-card > table:not(.positions) th:nth-child(8) { width: 8.5rem; }  /* Value at end */
    }
    th, td { text-align: left; padding: 0.5rem 0.4rem; border-bottom: 1px solid var(--border); font-size: 0.9rem; }
    th { color: var(--muted); font-size: 0.72rem; text-transform: uppercase; }
    th.sortable { cursor: pointer; user-select: none; white-space: nowrap; }
    th.sortable:hover { color: var(--accent); }
    th.sortable .arrow { font-size: 0.6rem; margin-left: 0.15rem; }
    .right { text-align: right; }
    .num { font-variant-numeric: tabular-nums; }
    .symbol { font-weight: 700; }
    /* Keep the chevron + ticker + sold/cash badge on one line at every width
       (the ≤899px block below already does this for mobile; desktop's fixed
       column width is sized to match, so nowrap never overflows). */
    .portfolio .table-card > table td.symbol { white-space: nowrap; }
    /* Mobile: keep symbols and column headers on ONE line — the global rule
       makes tables horizontal-scroll containers, but cells were wrapping
       instead, squeezing the symbol column until tickers broke onto a second
       row. nowrap forces the table wider so it scrolls instead. */
    @media (max-width: 899px) {
      td.symbol, th { white-space: nowrap; }
    }
    .muted { color: var(--muted); }
    .note { font-size: 0.78rem; }
    .error { color: var(--danger); }
    button.ghost {
      padding: 0.35rem 0.8rem; border: 1px solid var(--accent); border-radius: 8px;
      background: none; color: var(--accent); cursor: pointer; font-size: 0.85rem;
    }
    .icon-btn {
      background: none; border: none; cursor: pointer; color: var(--muted);
      font-size: 0.9rem; padding: 0.1rem 0.35rem;
    }
    .icon-btn:hover { color: var(--accent); }
    .icon-btn.danger:hover { color: var(--danger); }
    .nowrap { white-space: nowrap; }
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
    /* Keep "Purchase history — SYM" from breaking between the dash and the
       ticker on narrow screens; long security names may still wrap. */
    .lot-title { min-width: 0; }
    .sym-input {
      padding: 0.25rem 0.5rem; border: 1px solid var(--border); border-radius: 8px;
      font-size: 0.85rem; background: var(--surface); width: 6rem; text-transform: uppercase;
    }
    table.lots { max-width: 480px; }
    table.lots th, table.lots td { padding: 0.3rem 0.4rem; font-size: 0.82rem; }
    .covered-note { color: var(--gain); margin: 0.35rem 0 0; }
    .sold-badge {
      font-size: 0.68rem; border-radius: 999px; padding: 0.08rem 0.45rem;
      margin-left: 0.35rem; background: rgb(var(--accent-rgb) / 0.14); color: var(--accent);
      font-weight: 700; white-space: nowrap; vertical-align: middle;
    }
    .sale-form { border-top: 1px dashed var(--border); padding-top: 0.6rem; }
    .lot-form {
      display: flex; align-items: end; gap: 0.6rem; flex-wrap: wrap;
      margin-top: 0.6rem; font-size: 0.8rem; color: var(--muted);
    }
    .lot-form label { display: flex; flex-direction: column; gap: 0.25rem; }
    .lot-form input {
      padding: 0.35rem 0.5rem; border: 1px solid var(--border); border-radius: 8px;
      font-size: 0.85rem; background: var(--surface); width: 8.5rem;
    }
    .date-editor {
      display: flex; align-items: center; gap: 0.75rem; flex-wrap: wrap;
      padding: 0.5rem 0.2rem; font-size: 0.85rem; color: var(--muted);
    }
    .date-editor label { display: flex; align-items: center; gap: 0.4rem; }
    .date-editor input {
      padding: 0.35rem 0.5rem; border: 1px solid var(--border); border-radius: 8px;
      font-size: 0.85rem; background: var(--surface);
    }
    .cash-row {
      display: flex; align-items: center; gap: 0.75rem; flex-wrap: wrap;
      padding: 0.65rem 0.2rem 0.15rem; font-size: 0.9rem;
    }
    .cash-label { color: var(--muted); font-weight: 600; }
    .cash-badge {
      display: inline-block; margin-left: 0.3rem; padding: 0.02rem 0.4rem;
      font-size: 0.6rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em;
      color: #334155; background: #e2e8f0; border-radius: 999px; vertical-align: middle;
    }
    .stale-badge {
      display: inline-block; margin-left: 0.3rem; padding: 0.02rem 0.35rem;
      font-size: 0.6rem; font-weight: 700; text-transform: uppercase;
      color: #92400e; background: #fef3c7; border-radius: 999px; vertical-align: middle;
    }
    .asof {
      font-size: 0.78rem; color: var(--muted); white-space: nowrap;
    }
    .chip.mini {
      padding: 0.1rem 0.5rem; border: 1px solid var(--border); border-radius: 999px;
      background: none; color: var(--muted); font-size: 0.65rem; cursor: pointer; margin-left: 0.3rem;
    }
    .chip.mini:hover { border-color: var(--accent); color: var(--accent); }
    .sym-status { margin-left: 0.4rem; }
    .chip.mini.on { color: #334155; background: #e2e8f0; border-color: #e2e8f0; }
    .review-banner {
      display: flex; align-items: center; gap: 0.6rem; flex-wrap: wrap;
      border: 1px solid rgb(var(--accent-rgb) / 0.35); font-size: 0.88rem; padding: 0.6rem 1rem;
    }
    .review-overlay {
      position: fixed; inset: 0; background: rgb(0 0 0 / 0.35); z-index: 100;
      display: flex; align-items: center; justify-content: center; padding: 1rem;
    }
    .review-dialog {
      background: var(--surface); border-radius: 12px; padding: 1.25rem 1.5rem;
      width: 100%; max-width: 34rem; max-height: 80vh; overflow-y: auto;
      box-shadow: 0 16px 48px rgb(0 0 0 / 0.25);
    }
    .review-dialog h3 { margin: 0 0 0.4rem; font-size: 1.05rem; }
    .review-row {
      display: flex; align-items: center; gap: 0.6rem;
      padding: 0.45rem 0.2rem; border-bottom: 1px solid var(--border); cursor: pointer;
    }
    .rr-name { font-weight: 600; }
    .rr-acct { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .rr-val { font-variant-numeric: tabular-nums; }
    .review-actions { display: flex; gap: 0.6rem; margin-top: 1rem; }
    .review-actions button {
      padding: 0.45rem 1.1rem; border: none; border-radius: 8px; background: var(--accent);
      color: var(--on-accent); font-size: 0.9rem; cursor: pointer;
    }
    .review-actions button:disabled { opacity: 0.5; cursor: default; }
    .cash-value { font-variant-numeric: tabular-nums; font-weight: 700; }
    .cash-input {
      width: 9rem; padding: 0.35rem 0.5rem; border: 1px solid var(--border); border-radius: 8px;
      font-size: 0.9rem; background: var(--surface);
    }
    .alloc-card h2 { font-size: 1rem; margin: 0.25rem 0 0.75rem; }
    .alloc { display: flex; gap: 1.5rem; align-items: center; flex-wrap: wrap; }
    .alloc-chart { width: 240px; max-width: 100%; flex-shrink: 0; }
    .alloc-legend { list-style: none; margin: 0; padding: 0; flex: 1; min-width: 280px; }
    .alloc-legend li {
      display: flex; align-items: center; gap: 0.5rem;
      padding: 0.28rem 0; border-bottom: 1px solid var(--border); font-size: 0.88rem;
    }
    .swatch { width: 0.7rem; height: 0.7rem; border-radius: 3px; flex-shrink: 0; }
    .alloc-sym { font-weight: 700; }
    .alloc-name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .alloc-qty { white-space: nowrap; margin-right: 0.5rem; }
    .alloc-value { font-weight: 700; font-variant-numeric: tabular-nums; }
  `,
})
export class HoldingsComponent implements OnDestroy {
  protected readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  private readonly notifications = inject(NotificationService);

  readonly holdings = signal<HoldingView[]>([]);
  /** All accounts (for empty Plaid groups + inferred cash). */
  readonly accounts = signal<AccountView[]>([]);
  readonly loadError = signal<string | null>(null);
  readonly priceBusy = signal(false);
  readonly priceMsg = signal<string | null>(null);

  // --- date range state ---
  readonly from = signal('');
  readonly to = signal('');
  readonly perf = signal<PerformanceView[]>([]);
  readonly rangeActive = computed(() => this.from() !== '' && this.to() !== '');
  readonly rangeError = signal<string | null>(null);

  /** Single-day mode: one date compared against the previous trading day —
   *  portfolio performance cards only, no per-stock tables. */
  readonly singleDay = signal(false);
  readonly prevDay = signal('');
  readonly singleDayView = computed(() => this.singleDay() && this.prevDay() !== '');

  readonly rangeRows = computed(() =>
    this.perf().filter((r) => r.startDate !== null && r.endDate !== null),
  );

  readonly rangePortfolios = computed<RangePortfolio[]>(() => {
    const byAccount = new Map<number, PerformanceView[]>();
    for (const r of this.rangeRows()) {
      if (!byAccount.has(r.accountId)) byAccount.set(r.accountId, []);
      byAccount.get(r.accountId)!.push(r);
    }
    return [...byAccount.entries()]
      .map(([accountId, rows]) => ({
        accountId,
        accountName: rows[0].accountName ?? 'Account #' + accountId,
        rows,
        totals: this.summarizeRange(rows),
      }))
      .sort((a, b) => b.totals.endValue - a.totals.endValue);
  });

  readonly rangeTotals = computed<RangePortfolioTotals>(() => this.summarizeRange(this.rangeRows()));

  readonly portfolios = computed<Portfolio[]>(() => {
    const byAccount = new Map<number, HoldingView[]>();
    for (const h of this.holdings()) {
      const key = h.accountId;
      if (!byAccount.has(key)) byAccount.set(key, []);
      byAccount.get(key)!.push(h);
    }
    const accountById = new Map(this.accounts().map((a) => [a.id, a]));
    const groups: Portfolio[] = [...byAccount.entries()].map(([accountId, holdingsList]) => {
      const first = holdingsList[0];
      const source = first.accountSource ?? null;
      // Only manual accounts carry an editable cash balance;
      // Plaid balances already include cash.
      const cash = source === 'MANUAL' ? (first.accountCashBalance ?? 0) : 0;
      const totals = this.summarize(holdingsList);
      const acct = accountById.get(accountId);
      const balance = acct?.balance ?? null;
      const available = acct?.availableBalance ?? null;
      const m = this.cashAndMatch(source, balance, available, holdingsList, totals.value);
      // Display model: Cash = the institution's reported cash portion
      // (Plaid available) or the manual account's editable cash; Stocks =
      // equity positions (cash-equivalents excluded); Value = cash + stocks.
      const displayCash = m.usesAvailableCash
        ? available
        : m.cash !== null ? m.cash : source === 'MANUAL' ? cash : null;
      const displayValue = m.usesAvailableCash
        ? (available as number) + m.stockValue
        : totals.value + cash + (m.cash ?? 0);
      return {
        accountId,
        accountName: first.accountName ?? 'Account #' + accountId,
        source,
        cash,
        holdings: holdingsList,
        totals,
        accountBalance: balance,
        availableBalance: available,
        usesAvailableCash: m.usesAvailableCash,
        matchState: m.matchState,
        gapAmount: m.gapAmount,
        staleAmount: m.staleAmount,
        estimatedCash: m.cash,
        stocks: m.stockValue,
        displayCash,
        displayValue,
        empty: false,
      };
    });
    // Plaid INVESTMENT accounts that returned no positions (Fidelity 401k/Roth…)
    // still get a group, so they're visible and can be filled in manually.
    for (const a of this.accounts()) {
      if (a.visible === false) continue;
      const isInvestment = a.type === 'investment' || a.type === 'broker'
        || (a.subtype ?? '') === 'hsa';
      if (!isInvestment || a.source === 'MANUAL') continue;
      if (this.isCryptoAccount(a)) continue; // Crypto page owns these
      if (byAccount.has(a.id)) continue;
      const m = this.cashAndMatch(a.source, a.balance, a.availableBalance, [], 0);
      groups.push({
        accountId: a.id,
        accountName: a.nickname || a.officialName || a.name || 'Account #' + a.id,
        source: a.source,
        cash: 0,
        holdings: [],
        totals: { value: 0, dayPl: 0, dayPct: 0, totalPl: 0, totalPlPct: 0, costBasis: 0 },
        accountBalance: a.balance,
        availableBalance: a.availableBalance,
        usesAvailableCash: m.usesAvailableCash,
        matchState: m.matchState,
        gapAmount: m.gapAmount,
        staleAmount: m.staleAmount,
        estimatedCash: m.cash,
        stocks: m.stockValue,
        displayCash: m.usesAvailableCash ? a.availableBalance : m.cash,
        displayValue: m.usesAvailableCash
          ? (a.availableBalance ?? 0) + m.stockValue
          : m.cash ?? 0,
        empty: true,
      });
    }
    return groups.sort((a, b) => b.displayValue - a.displayValue);
  });

  /**
   * Cash figure + invested-value match check for one account group.
   *
   * Fidelity-style semantics (verified against a captured payload):
   * `available` IS the cash position, and `current - available` is the
   * invested (stock) value. When Plaid reports an available below the total
   * balance, show it AS cash and compare it against the recorded non-cash
   * positions: matched = the ledger is complete; gap = a recent purchase
   * not entered yet (the note then offers manual entry). Cash-equivalent
   * positions (money market funds, flagged cash) are excluded from the
   * comparison — institutions report those separately, or as the whole
   * account (e.g. the HSA, which is one FDRXX money-market position).
   */
  private cashAndMatch(
    source: string | null,
    balance: number | null,
    available: number | null,
    holdingsList: HoldingView[],
    totalValue: number,
  ): { usesAvailableCash: boolean; matchState: 'matched' | 'gap' | 'stale' | null; gapAmount: number; staleAmount: number; cash: number | null; stockValue: number } {
    const isCashEquiv = (h: HoldingView) => h.cash || h.cashAuto || h.securityType === 'cash';
    const cashEquivValue = holdingsList
      .filter(isCashEquiv)
      .reduce((s, h) => s + (h.totalValue ?? 0), 0);
    const stockValue = Math.max(0, totalValue - cashEquivValue);

    // Stock positions valued at the PRIOR close: each holding's dailyChange
    // is (newest history close − prior close) per share, so value minus
    // dailyChange × qty steps it back one trading day. Trusted only when
    // every non-cash position has a dailyChange (full history coverage).
    const stockHoldings = holdingsList.filter((h) => !isCashEquiv(h) && (h.totalValue ?? 0) > 0);
    const prevDayStockValue = stockHoldings.length > 0
      && stockHoldings.every((h) => h.dailyChange !== null && h.quantity !== null)
      ? stockHoldings.reduce(
          (s, h) => s + (h.totalValue ?? 0) - (h.dailyChange as number) * (h.quantity as number), 0)
      : null;

    const usesAvailableCash = source !== 'MANUAL' && available !== null
      && balance !== null && available < balance - 0.01;
    if (usesAvailableCash) {
      const expectedInvested = (balance as number) - (available as number);
      // Two institution conventions exist for money-market positions: some
      // (Fidelity) count them INSIDE `available`, others (Schwab) count them
      // as invested. Match if the recorded positions cover the invested value
      // under EITHER convention; report the smaller (more plausible) gap.
      const gapStocks = expectedInvested - stockValue;
      const gapWithMMF = expectedInvested - stockValue - cashEquivValue;
      // Tolerance absorbs same-day price drift between Plaid's valuation and
      // our position prices; anything bigger is a real missing position.
      const tolerance = Math.max(100, expectedInvested * 0.01);
      const matched = Math.abs(gapStocks) <= tolerance || Math.abs(gapWithMMF) <= tolerance;
      const gapAmount = Math.abs(gapWithMMF) <= Math.abs(gapStocks) ? gapWithMMF : gapStocks;
      // Stale-balance check: past the general tolerance, but the institution's
      // invested value equals the positions' value at the PRIOR close within
      // tolerance — its balance endpoint is lagging one session while our
      // prices are the fresh official closes. The difference is pure price
      // move, not a missing/extra position (verified 2026-12-23 Roth 401K:
      // $16,780.05 = the 12/22→12/23 move, matching to the penny).
      const stale = !matched && prevDayStockValue !== null
        && Math.abs(expectedInvested - prevDayStockValue) <= tolerance;
      return {
        usesAvailableCash: true,
        matchState: matched ? 'matched' : stale ? 'stale' : 'gap',
        gapAmount,
        staleAmount: stale ? stockValue - (prevDayStockValue as number) : 0,
        cash: available,
        stockValue,
      };
    }
    // Fallback: whatever the balance exceeds in position values is cash &
    // settlements (inferred — the institution sweeps it invisibly).
    const cash = source !== 'MANUAL' && balance !== null
      ? Math.max(0, balance - totalValue)
      : null;
    return { usesAvailableCash: false, matchState: null, gapAmount: 0, staleAmount: 0, cash, stockValue };
  }

  /** Per-symbol allocation across all portfolios (position values; cash excluded). */
  readonly symbolAllocation = computed<AllocSlice[]>(() => {
    const bySymbol = new Map<string, AllocSlice>();
    for (const h of this.holdings()) {
      const value = h.totalValue ?? 0;
      if (value <= 0 || h.cash) continue;
      // Plaid sometimes sends an empty symbol — fall back to the security name
      const sym = (h.symbol && h.symbol.trim()) ? h.symbol : (h.securityName || '?');
      const existing = bySymbol.get(sym);
      if (existing) {
        existing.value += value;
        existing.qty += h.quantity ?? 0;
      } else {
        bySymbol.set(sym, { label: sym, name: h.securityName ?? '', value, qty: h.quantity ?? 0, color: '' });
      }
    }
    const sorted = [...bySymbol.values()].sort((a, b) => b.value - a.value);
    // Cap the doughnut at 12 slices; roll the tail into one "Other" wedge
    const capped = sorted.length > 12
      ? [...sorted.slice(0, 11), {
          label: `Other (${sorted.length - 11})`,
          name: 'smaller positions',
          value: sorted.slice(11).reduce((s, x) => s + x.value, 0),
          qty: 0, // mixed symbols — no meaningful share count
          color: '',
        }]
      : sorted;
    // Golden-angle hues keep many symbols visually distinct
    capped.forEach((s, i) => {
      s.color = `hsl(${Math.round((i * 137.508) % 360)}, 62%, 52%)`;
    });
    // Cash gets its own wedge: manual account balances + Plaid cash sweeps
    const cashValue = this.totalCash() + this.holdings()
      .filter((h) => h.cash)
      .reduce((s, h) => s + (h.totalValue ?? 0), 0);
    if (cashValue > 0) {
      capped.push({ label: 'Cash', name: 'cash balances & sweeps', value: cashValue, qty: 0, color: '#64748b' });
    }
    return capped;
  });

  private allocTotal = 0;

  /** Slice as a percentage of total position value. */
  pctOf(slice: AllocSlice): string {
    const total = this.allocTotal || this.symbolAllocation().reduce((s, x) => s + x.value, 0);
    if (!total) return '—';
    return ((slice.value / total) * 100).toFixed(2) + '%';
  }

  @ViewChild('allocCanvas') allocCanvas?: ElementRef<HTMLCanvasElement>;
  private allocChart: Chart | null = null;

  private renderAllocation(): void {
    const canvas = this.allocCanvas?.nativeElement;
    if (!canvas) return; // section is @if-gated; canvas appears after CD
    const slices = this.symbolAllocation();
    this.allocTotal = slices.reduce((s, x) => s + x.value, 0);
    const data = {
      labels: slices.map((s) => s.label),
      datasets: [{
        data: slices.map((s) => s.value),
        backgroundColor: slices.map((s) => s.color),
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
              label: (item) =>
                ' ' + item.label + ': $' +
                Number(item.parsed).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
            },
          },
        },
      },
    });
  }

  ngOnDestroy(): void {
    this.allocChart?.destroy();
  }

  // --- cash classification & stale prices ---

  /** Toggle the manual cash flag on a position (from the expand panel). */
  toggleCash(h: HoldingView): void {
    this.api.setHoldingCash(h.id, !h.cash).subscribe({
      next: () => {
        this.refreshAll();
        this.notifications.success(h.cash ? 'Position unmarked as cash' : 'Position marked as cash — excluded from symbol allocation');
      },
      error: () => this.actionError.set('Could not update the cash flag.'),
    });
  }

  // --- cash review queue (name-detection candidates) ---

  readonly cashAutoHoldings = computed(() => this.holdings().filter((h) => h.cashAuto));
  readonly reviewOpen = signal(false);
  readonly reviewDismissed = signal(false);
  readonly reviewBusy = signal(false);
  readonly reviewChecks = signal<Record<number, boolean>>({});

  openReview(): void {
    const checks: Record<number, boolean> = {};
    for (const h of this.cashAutoHoldings()) checks[h.id] = true;
    this.reviewChecks.set(checks);
    this.reviewOpen.set(true);
  }

  closeReview(): void {
    this.reviewOpen.set(false);
  }

  setReviewCheck(id: number, checked: boolean): void {
    this.reviewChecks.update((all) => ({ ...all, [id]: checked }));
  }

  applyReview(): void {
    const candidates = this.cashAutoHoldings();
    if (!candidates.length) { this.closeReview(); return; }
    this.reviewBusy.set(true);
    forkJoin(candidates.map((h) =>
      this.api.setHoldingCash(h.id, this.reviewChecks()[h.id] !== false),
    )).subscribe({
      next: () => {
        this.reviewBusy.set(false);
        this.reviewOpen.set(false);
        this.refreshAll();
        this.notifications.success('Cash classification saved');
      },
      error: () => {
        this.reviewBusy.set(false);
        this.actionError.set('Could not save the cash classification.');
      },
    });
  }

  /** True when a priced position's data is older than 7 days (stale estimate). */
  isStalePrice(h: HoldingView): boolean {
    if (h.cash || !h.priceAsOf || (h.totalValue ?? 0) <= 0) return false;
    const asOf = new Date(h.priceAsOf + 'T00:00:00');
    if (Number.isNaN(asOf.getTime())) return false;
    const ageDays = (Date.now() - asOf.getTime()) / 86_400_000;
    return ageDays > 7;
  }

  readonly totalCash = computed(() => this.portfolios().reduce((sum, p) => sum + p.cash, 0));

  readonly actionError = signal<string | null>(null);

  // --- pending investment trades (Plaid feed) ---
  readonly pendingTrades = signal<TransactionView[]>([]);

  // --- purchase-lot (per-symbol detail) state ---
  readonly expandedId = signal<number | null>(null);
  readonly lotDate = signal('');
  readonly lotQty = signal<number | ''>('');
  readonly lotPrice = signal<number | ''>('');
  readonly lotCost = signal<number | ''>('');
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
  readonly cashEditId = signal<number | null>(null);
  // number inputs emit numbers via NumberValueAccessor — accept both
  readonly cashDraft = signal<string | number>('');
  readonly cashBusy = signal(false);
  readonly cashMsg = signal<string | null>(null);

  readonly totals = computed<PortfolioTotals>(() => this.summarize(this.holdings()));

  readonly latestPriceDate = computed(() => {
    const dates = this.holdings()
      .map((h) => h.priceAsOf)
      .filter((d): d is string => !!d)
      .sort();
    return dates.length ? dates[dates.length - 1] : null;
  });

  // Deep link from the dashboard: /investments#acct-<accountId> scrolls to
  // that account's portfolio section — no more manual scrolling through the
  // page. The sections only exist after the async load renders, so the
  // scroll waits for them (one-shot per component visit).
  private readonly router = inject(Router);
  private deepLinkDone = false;
  private readonly deepLinkEffect = effect(() => {
    if (this.deepLinkDone || !this.portfolios().length) return;
    const frag = this.router.parseUrl(this.router.url).fragment;
    if (!frag || !frag.startsWith('acct-')) return;
    this.deepLinkDone = true;
    const id = 'acct-' + frag.slice('acct-'.length);
    // One macrotask so change detection has inserted the sections first.
    setTimeout(() => this.deepLinkScroll(id), 60);
  });

  /**
   * Scroll to a deep-linked section, then keep re-checking for a couple of
   * seconds: the page's other cards (allocation, pending trades)
   * load on separate subscribes and can grow ABOVE the target after the
   * first scroll, pushing it down. Corrections stop as soon as the section
   * sits near the top (or the attempt budget runs out). The budget is
   * generous (~6s) because a cold first visit can have API responses
   * (allocation) landing well after the initial scroll.
   */
  private deepLinkScroll(id: string): void {
    const el = document.getElementById(id);
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    let tries = 0;
    const correct = (): void => {
      const e = document.getElementById(id);
      if (!e) {
        if (tries++ < 12) setTimeout(correct, 250);
        return;
      }
      const top = e.getBoundingClientRect().top;
      // Already at the page bottom? Then the section simply cannot reach the
      // top (not enough content below it) — stop; it's on screen either way.
      const atFloor = window.scrollY >=
        document.documentElement.scrollHeight - window.innerHeight - 2;
      if (Math.abs(top) > 120 && tries < 12 && !atFloor) {
        tries++;
        e.scrollIntoView({ behavior: 'smooth', block: 'start' });
        setTimeout(correct, 500);
      }
    };
    setTimeout(correct, 450);
  }

  constructor() {
    this.refreshAll();
  }

  refreshAll(): void {
    // Accounts load FIRST: the holdings filter below needs the crypto set.
    this.api.accountsAll().subscribe({
      next: (list) => {
        this.accounts.set(list);
        this.loadHoldings();
      },
      error: () => {
        this.accounts.set([]);
        this.loadHoldings();
      },
    });
    this.loadPendingTrades();
  }

  /** True for standalone crypto-exchange accounts (they live on the Crypto page). */
  private isCryptoAccount(a: { subtype?: string | null; investmentCategory?: string | null }): boolean {
    return a.subtype === 'crypto exchange' || a.investmentCategory === 'Crypto';
  }

  private loadHoldings(): void {
    // Crypto exchange accounts belong on the Crypto page with their own total —
    // their positions are kept out of this investments view entirely.
    const cryptoIds = new Set(
      this.accounts().filter((a) => this.isCryptoAccount(a)).map((a) => a.id),
    );
    this.api.holdings().subscribe({
      next: (list) => {
        this.holdings.set(cryptoIds.size ? list.filter((h) => !cryptoIds.has(h.accountId)) : list);
        // Canvas is inserted by CD after the @if flips — render one macrotask later
        setTimeout(() => this.renderAllocation());
      },
      error: (err) =>
        this.loadError.set(
          err?.status === 401 ? 'Session expired — please sign in again.' : 'Could not load holdings.',
        ),
    });
  }

  loadPendingTrades(): void {
    this.api.pendingInvestmentTrades().subscribe({
      next: (list) => this.pendingTrades.set(list),
      error: () => this.pendingTrades.set([]),
    });
  }

  /**
   * Lot coverage vs. the position total. For Plaid positions the institution
   * supplies the authoritative quantity + aggregate cost basis; manually added
   * lots supply purchase DATES. Whatever the lots don't cover is inferred as
   * a residual: shares = position - lots, avg price = remaining basis / shares.
   */
  lotCoverage(h: HoldingView): {
    residualQty: number;
    residualCost: number;
    residualAvg: number | null;
  } | null {
    if (h.quantity == null || h.quantity <= 0) return null;
    const lots = h.lots ?? [];
    const coveredQty = lots.reduce((a, l) => a + (l.quantity ?? 0), 0);
    const knownCost = lots.reduce((a, l) => a + (l.quantity ?? 0) * (l.pricePerShare ?? 0), 0);
    const residualQty = h.quantity - coveredQty;
    const residualCost = h.costBasis != null ? Math.max(0, h.costBasis - knownCost) : 0;
    const residualAvg = residualQty > 0.0001 && residualCost > 0 ? residualCost / residualQty : null;
    return { residualQty, residualCost, residualAvg };
  }

  updatePrices(): void {
    this.priceBusy.set(true);
    this.priceMsg.set(null);
    this.api.backfillPrices('2025-01-01').subscribe({
      next: (r) => {
        let msg = `Updated ${r.symbols} symbols: ${r.pricePoints} price points, ${r.dividends} dividends`;
        if (r.adjustments && r.adjustments.length) {
          msg += ` · 🔀 ${r.adjustments.join('; ')}`;
        }
        if (r.errors.length) msg += ` — ⚠ ${r.errors.join('; ')}`;
        this.priceMsg.set(msg);
        this.priceBusy.set(false);
        this.refreshAll();
      },
      error: () => {
        this.priceMsg.set('Price update failed — is the backend running?');
        this.priceBusy.set(false);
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
        this.refreshAll();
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
    this.symStatus.set(null);
    this.actionError.set(null);
  }

  // --- symbol resolve (mirrors the Portfolios page: 300ms debounce,
  //     stale-guarded, field replaced with the exact Yahoo symbol) ---

  readonly symStatus = signal<{ checking: boolean; valid: boolean; text: string } | null>(null);
  private symCheckTimer: ReturnType<typeof setTimeout> | null = null;

  /** Typing handler: debounce the Yahoo lookup ~300ms after the last keystroke. */
  onSymInput(value: string): void {
    this.symDraft.set(value);
    if (this.symCheckTimer) clearTimeout(this.symCheckTimer);
    if (!value.trim()) {
      this.symStatus.set(null);
      return;
    }
    this.symCheckTimer = setTimeout(() => this.checkSymbol(), 300);
  }

  /** Resolve the typed text against Yahoo and replace the field with the real ticker. */
  checkSymbol(): void {
    if (this.symCheckTimer) {
      clearTimeout(this.symCheckTimer);
      this.symCheckTimer = null;
    }
    const s = this.symDraft().trim();
    if (!s) {
      this.symStatus.set(null);
      return;
    }
    this.symStatus.set({ checking: true, valid: true, text: `Resolving "${s}" on Yahoo Finance…` });
    const queried = s.toUpperCase();
    this.api.resolveSymbol(s).subscribe({
      next: (r) => {
        // Ignore stale responses: only apply while the box still holds what we asked about
        const current = this.symDraft().trim().toUpperCase();
        if (current !== queried && current !== r.symbol.toUpperCase()) return;
        // Valid: populate the field with the exact Yahoo symbol
        if (r.valid) this.symDraft.set(r.symbol);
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
                text: `✗ "${s}" not found on Yahoo Finance — check the ticker or try the fund's full name.`,
              },
        );
      },
      error: () => this.symStatus.set({ checking: false, valid: false, text: 'Resolve failed — is the backend running?' }),
    });
  }

  /** "+ symbol" on a tickerless row: expand the panel and open symbol editing. */
  startSymbolSetup(h: HoldingView): void {
    if (this.expandedId() !== h.id) this.toggleExpand(h.id);
    this.startSymbolEdit(h);
  }

  saveSymbolEdit(h: HoldingView): void {
    const symbol = this.symDraft().trim();
    if (!symbol) return;
    // Manual portfolios keep the lenient rename; Plaid-sourced holdings go
    // through the Yahoo-validated endpoint (funds without tickers).
    const call: import('rxjs').Observable<unknown> = h.accountSource === 'MANUAL'
      ? this.api.updateHolding(h.id, { symbol })
      : this.api.setHoldingSymbol(h.id, symbol);
    call.subscribe({
      next: () => {
        this.symbolEditing.set(null);
        this.refreshAll();
      },
      error: (err) => {
        this.actionError.set(
          err?.status === 400
            ? (h.accountSource === 'MANUAL'
                ? 'Could not change symbol — a position with that symbol may already exist.'
                : `'${symbol}' was not found on Yahoo Finance — try the fund's ticker or a shorter name.`)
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
      totalCost: this.lotCost() === '' || this.lotCost() == null ? null : Number(this.lotCost()),
    }).subscribe({
      next: () => {
        this.lotBusy.set(false);
        this.lotQty.set('');
        this.lotPrice.set('');
        this.lotCost.set('');
        this.refreshAll();
      },
      error: () => {
        this.lotBusy.set(false);
        this.lotMsg.set('Could not add purchase.');
      },
    });
  }

  // --- manual position add (Plaid accounts that return no positions) ---
  readonly posFormFor = signal<number | null>(null);
  readonly posSymbol = signal('');
  readonly posQty = signal<number | ''>('');
  readonly posPrice = signal<number | ''>('');
  readonly posDate = signal('');
  readonly posBusy = signal(false);
  readonly posMsg = signal<string | null>(null);
  readonly posMsgOk = signal(false);

  togglePositionForm(accountId: number): void {
    this.posFormFor.set(this.posFormFor() === accountId ? null : accountId);
    this.posMsg.set(null);
  }

  submitPosition(p: Portfolio): void {
    const symbol = this.posSymbol().trim().toUpperCase();
    const quantity = Number(this.posQty());
    if (!symbol) {
      this.posMsgOk.set(false);
      this.posMsg.set('Enter a symbol.');
      return;
    }
    if (this.posQty() === '' || this.posQty() == null || Number.isNaN(quantity) || quantity <= 0) {
      this.posMsgOk.set(false);
      this.posMsg.set('Enter a positive quantity.');
      return;
    }
    const price = this.posPrice() === '' || this.posPrice() == null ? null : Number(this.posPrice());
    this.posBusy.set(true);
    this.posMsg.set(null);
    this.api.addPosition({
      accountId: p.accountId,
      symbol,
      quantity,
      pricePerShare: price !== null && !Number.isNaN(price) ? price : null,
      purchaseDate: this.posDate() || null,
    }).subscribe({
      next: () => {
        this.posBusy.set(false);
        this.posFormFor.set(null);
        this.posSymbol.set('');
        this.posQty.set('');
        this.posPrice.set('');
        this.posDate.set('');
        this.notifications.success(`Added ${symbol} to ${p.accountName}`);
        this.refreshAll();
      },
      error: (err) => {
        this.posBusy.set(false);
        this.posMsgOk.set(false);
        const msg = err?.error?.message;
        this.posMsg.set(msg ? String(msg) : 'Could not add the position — is the backend running?');
      },
    });
  }

  // --- per-lot targeted sale (sell part of one specific purchase) ---
  readonly lotSaleId = signal<number | null>(null);
  readonly lsQty = signal<number | ''>('');
  readonly lsPrice = signal<number | ''>('');
  readonly lsProceeds = signal<number | ''>('');
  readonly lsDate = signal('');
  readonly lsBusy = signal(false);
  readonly lsMsg = signal<string | null>(null);
  readonly lsMsgOk = signal(false);

  /** Shares of a lot not yet consumed by recorded sales. */
  lotRemaining(lot: HoldingLot): number {
    return (lot.quantity ?? 0) - (lot.soldQuantity ?? 0);
  }

  toggleLotSale(lot: HoldingLot, h: HoldingView): void {
    if (this.lotSaleId() === lot.id) {
      this.lotSaleId.set(null);
      return;
    }
    this.lotSaleId.set(lot.id);
    const remaining = this.lotRemaining(lot);
    this.lsQty.set(remaining > 0 ? Number(remaining.toFixed(6)) : '');
    this.lsPrice.set('');
    this.lsProceeds.set('');
    this.lsDate.set(new Date().toISOString().slice(0, 10));
    this.lsMsg.set(null);
  }

  confirmLotSale(lot: HoldingLot, h: HoldingView): void {
    const quantity = Number(this.lsQty());
    const remaining = this.lotRemaining(lot);
    if (this.lsQty() === '' || this.lsQty() == null || Number.isNaN(quantity) || quantity <= 0) {
      this.lsMsgOk.set(false);
      this.lsMsg.set('Enter the shares to sell.');
      return;
    }
    if (quantity > remaining + 0.0001) {
      this.lsMsgOk.set(false);
      this.lsMsg.set(`Only ${this.qty(remaining)} share(s) remain in that purchase.`);
      return;
    }
    const price = this.lsPrice() === '' || this.lsPrice() == null ? null : Number(this.lsPrice());
    const proceeds = this.lsProceeds() === '' || this.lsProceeds() == null ? null : Number(this.lsProceeds());
    this.lsBusy.set(true);
    this.lsMsg.set(null);
    this.api.recordSale(h.id, {
      lotId: lot.id,
      quantity,
      pricePerShare: price !== null && !Number.isNaN(price) ? price : null,
      proceeds: proceeds !== null && !Number.isNaN(proceeds) ? proceeds : null,
      saleDate: this.lsDate() || null,
    }).subscribe({
      next: (s) => {
        this.lsBusy.set(false);
        this.lotSaleId.set(null);
        this.notifications.success(s.realizedPL !== null
          ? `Sale recorded — realized ${this.signedMoney(s.realizedPL)} from the ${lot.purchaseDate || 'selected'} purchase`
          : 'Sale recorded (cost basis unknown — that purchase has no price)');
        this.refreshAll();
      },
      error: (err) => {
        this.lsBusy.set(false);
        this.lsMsgOk.set(false);
        const msg = err?.error?.message;
        this.lsMsg.set(msg ? String(msg) : 'Could not record the sale.');
      },
    });
  }

  /** Manual reconciliation: re-derive quantity/cost basis from the purchase lots. */
  async syncFromLotsAction(h: HoldingView): Promise<void> {
    const name = h.symbol || h.securityName || 'this position';
    const ok = await this.notifications.confirm(
      `Re-derive ${name}'s quantity and cost basis from its ${h.lots.length} purchase lot(s)? ` +
      `Manual accounts also get their balance re-derived. Plaid-managed positions are ` +
      `re-synced from the institution on the next sync anyway.`,
      { confirmLabel: 'Sync from lots', cancelLabel: 'Cancel' });
    if (!ok) return;
    this.api.syncFromLots(h.id).subscribe({
      next: () => {
        this.notifications.success(`${name} reconciled from its purchase lots`);
        this.refreshAll();
      },
      error: (err) => {
        const msg = err?.error?.message;
        this.notifications.error(msg ? String(msg) : 'Could not sync from lots.');
      },
    });
  }

  // --- sale recording (FIFO/LIFO realized P&L) ---
  readonly saleDate = signal('');
  readonly saleQty = signal<number | ''>('');
  readonly salePrice = signal<number | ''>('');
  readonly saleProceeds = signal<number | ''>('');
  readonly saleMethod = signal<'FIFO' | 'LIFO'>('FIFO');
  readonly saleBusy = signal(false);
  readonly saleMsg = signal<string | null>(null);
  readonly saleMsgOk = signal(false);

  recordSaleForm(h: HoldingView): void {
    const quantity = Number(this.saleQty());
    if (!this.saleQty() && this.saleQty() !== 0) {
      this.saleMsgOk.set(false);
      this.saleMsg.set('Enter the shares sold.');
      return;
    }
    if (Number.isNaN(quantity) || quantity <= 0) {
      this.saleMsgOk.set(false);
      this.saleMsg.set('Enter a positive share quantity.');
      return;
    }
    const price = this.salePrice() === '' || this.salePrice() == null ? null : Number(this.salePrice());
    const proceeds = this.saleProceeds() === '' || this.saleProceeds() == null ? null : Number(this.saleProceeds());
    this.saleBusy.set(true);
    this.saleMsg.set(null);
    this.api.recordSale(h.id, {
      saleDate: this.saleDate() || null,
      quantity,
      pricePerShare: price !== null && !Number.isNaN(price) ? price : null,
      proceeds: proceeds !== null && !Number.isNaN(proceeds) ? proceeds : null,
      method: this.saleMethod(),
    }).subscribe({
      next: (s) => {
        this.saleBusy.set(false);
        this.saleQty.set('');
        this.salePrice.set('');
        this.saleProceeds.set('');
        this.saleMsgOk.set(true);
        this.saleMsg.set(s.realizedPL !== null
          ? `Sale recorded — realized ${this.signedMoney(s.realizedPL)} (${s.method})`
          : `Sale recorded — proceeds ${this.money(s.proceeds)}; cost basis unknown (no priced lots matched)`);
        this.refreshAll();
      },
      error: (err) => {
        this.saleBusy.set(false);
        this.saleMsgOk.set(false);
        const serverMsg = err?.error?.message;
        this.saleMsg.set(serverMsg ? String(serverMsg) : 'Could not record the sale — is the backend running?');
      },
    });
  }

  async removeLot(lot: HoldingLot): Promise<void> {
    const ok = await this.notifications.confirm(
      `Delete the ${this.qty(lot.quantity)} share purchase from ${lot.purchaseDate || 'unknown date'}?`,
      { confirmLabel: 'Delete', cancelLabel: 'Keep' });
    if (!ok) return;
    this.api.deleteLot(lot.id).subscribe({
      next: () => { this.refreshAll(); this.notifications.success('Purchase deleted'); },
      error: () => this.notifications.error('Could not delete the purchase.'),
    });
  }

  /** Delete a manually-tracked position (manual/imported accounts only). */
  async removeHolding(h: HoldingView): Promise<void> {
    const name = h.symbol || h.securityName || 'this position';
    const ok = await this.notifications.confirm(
      `Remove ${name} from ${h.accountName ?? 'this account'}? This cannot be undone.`,
      { confirmLabel: 'Remove', cancelLabel: 'Keep' });
    if (!ok) return;
    this.actionError.set(null);
    this.api.deleteHolding(h.id).subscribe({
      next: () => { this.refreshAll(); this.notifications.success(`${name} removed`); },
      error: () => this.notifications.error(`Could not remove ${name}.`),
    });
  }

  startCashEdit(p: Portfolio): void {
    this.cashEditId.set(p.accountId);
    this.cashDraft.set(String(p.cash ?? 0));
    this.cashMsg.set(null);
  }

  saveCash(p: Portfolio): void {
    const draft = this.cashDraft();
    const raw = draft === null || draft === undefined ? '' : String(draft).trim();
    const value = raw === '' ? 0 : Number(raw);
    if (Number.isNaN(value)) {
      this.cashMsg.set('Enter a valid amount.');
      return;
    }
    this.cashBusy.set(true);
    this.cashMsg.set(null);
    this.api.updateCashBalance(p.accountId, value).subscribe({
      next: () => {
        this.cashBusy.set(false);
        this.cashEditId.set(null);
        this.refreshAll();
      },
      error: () => {
        this.cashBusy.set(false);
        this.cashMsg.set('Could not save cash balance.');
      },
    });
  }


  // --- range mode ---

  applyRange(): void {
    const f = this.from();
    const t = this.to();
    this.rangeError.set(null);
    if (f && t && f === t && !this.singleDay()) {
      // Same date in both boxes = the single-day view (that day vs the
      // previous trading day) — portfolio performance only.
      this.singleDay.set(true);
      this.to.set('');
      this.applySingleDay();
      return;
    }
    if (!f || !t || f > t) {
      this.perf.set([]);
      return;
    }
    this.api.holdingPerformance(f, t).subscribe({
      next: (rows) => this.perf.set(rows),
      error: (err) => {
        this.perf.set([]);
        this.rangeError.set(
          err?.status === 404
            ? 'Range endpoint not found — restart the backend to load the new code.'
            : 'Could not load range performance (HTTP ' + (err?.status ?? '?') + ').',
        );
      },
    });
  }

  @ViewChild('rangeChips') rangeChips?: RangeChipsComponent;

  onRangeChips(r: { from: string; to: string }): void {
    this.singleDay.set(false);
    this.prevDay.set('');
    this.from.set(r.from);
    this.to.set(r.to);
    this.applyRange();
  }

  clearRange(): void {
    this.from.set('');
    this.to.set('');
    this.perf.set([]);
    this.rangeError.set(null);
    this.singleDay.set(false);
    this.prevDay.set('');
    this.rangeChips?.clear();
  }

  toggleSingleDay(): void {
    const on = !this.singleDay();
    this.singleDay.set(on);
    this.rangeError.set(null);
    this.perf.set([]);
    this.prevDay.set('');
    if (!on) return;
    // Seed with the newest date we actually have closes for (else today).
    if (!this.from()) this.from.set(this.latestPriceDate() ?? this.iso(new Date()));
    this.to.set('');
    this.applySingleDay();
  }

  pickSingleDay(v: string): void {
    this.from.set(v);
    this.applySingleDay();
  }

  /**
   * Single-day performance: resolve the previous TRADING day from the stored
   * daily valuation series (weekends/holidays drop out automatically), then
   * load day-vs-prev-day through the same engine as range mode. Portfolio
   * cards only — the per-stock tables and index comparison stay hidden.
   */
  applySingleDay(): void {
    const day = this.from();
    this.rangeError.set(null);
    this.perf.set([]);
    this.prevDay.set('');
    if (!day || !this.singleDay()) return;
    const start = new Date(day + 'T00:00:00');
    start.setDate(start.getDate() - 21);
    this.api.performanceDaily(this.iso(start), day).subscribe({
      next: (r) => {
        const dates = (r.points ?? []).map((p) => p.date).filter((d) => d <= day).sort();
        if (!dates.includes(day)) {
          this.rangeError.set('No stored closing prices for ' + day + ' — pick a trading day.');
          return;
        }
        const prev = dates.filter((d) => d < day).pop();
        if (!prev) {
          this.rangeError.set('No earlier trading day found before ' + day + '.');
          return;
        }
        this.prevDay.set(prev);
        this.api.holdingPerformance(prev, day).subscribe({
          next: (rows) => this.perf.set(rows),
          error: () => this.rangeError.set('Could not load day performance.'),
        });
      },
      error: () => this.rangeError.set('Could not load the daily series.'),
    });
  }

  /** Local-date ISO string (toISOString would shift the date in UTC evenings). */
  private iso(d: Date): string {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  private summarizeRange(rows: PerformanceView[]): RangePortfolioTotals {
    let startValue = 0;
    let endValue = 0;
    for (const r of rows) {
      if (r.startPrice !== null && r.quantity !== null) startValue += r.startPrice * r.quantity;
      endValue += r.valueAtEnd ?? 0;
    }
    const change = endValue - startValue;
    const changePct = startValue > 0 ? (change / startValue) * 100 : 0;
    return { startValue, endValue, change, changePct };
  }

  // --- current mode ---

  private summarize(list: HoldingView[]): PortfolioTotals {
    let value = 0;
    let dayPl = 0;
    let prevValue = 0;
    let totalPl = 0;
    let costBasis = 0;
    for (const h of list) {
      value += h.totalValue ?? 0;
      totalPl += h.totalPL ?? 0;
      costBasis += h.costBasis ?? 0;
      if (h.dailyChange !== null && h.dailyChangePct !== null && h.dailyChangePct !== -100) {
        const dayDelta = h.dailyChange * (h.quantity ?? 0);
        dayPl += dayDelta;
        prevValue += (h.totalValue ?? 0) - dayDelta;
      }
    }
    const dayPct = prevValue > 0 ? (dayPl / prevValue) * 100 : 0;
    const totalPlPct = costBasis > 0 ? (totalPl / costBasis) * 100 : 0;
    return { value, dayPl, dayPct, totalPl, totalPlPct, costBasis };
  }

  weight(h: HoldingView, p: Portfolio): string {
    if (!p.totals.value) return '—';
    return (((h.totalValue ?? 0) / p.totals.value) * 100).toFixed(2) + '%';
  }

  /**
   * Position-level day P&L in DOLLARS: the per-share daily change times the
   * shares held (the backend's dailyChange is per share, not per position).
   */
  dayPL(h: HoldingView): number | null {
    return h.dailyChange !== null && h.quantity !== null
      ? h.dailyChange * h.quantity
      : null;
  }

  // ==================== positions table sorting ====================

  /** Per-account sort state for the positions table. */
  private readonly posSortMap = signal<Record<number, { col: string; dir: 1 | -1 } | undefined>>({});

  /** Text columns open ascending on the first click; numeric columns descending. */
  private static readonly TEXT_SORT_COLS = new Set(['symbol', 'name']);

  togglePosSort(accountId: number, col: string): void {
    this.posSortMap.update((m) => {
      const cur = m[accountId];
      const dir: 1 | -1 = cur && cur.col === col
        ? (cur.dir === 1 ? -1 : 1)
        : (HoldingsComponent.TEXT_SORT_COLS.has(col) ? 1 : -1);
      return { ...m, [accountId]: { col, dir } };
    });
  }

  sortArrow(accountId: number, col: string): string {
    const s = this.posSortMap()[accountId];
    if (!s || s.col !== col) return '';
    return s.dir === 1 ? ' ▲' : ' ▼';
  }

  /** One account group's positions under its active sort — nulls always sink last. */
  sortedHoldings(p: Portfolio): HoldingView[] {
    const s = this.posSortMap()[p.accountId];
    if (!s) return p.holdings;
    const total = p.totals.value;
    const val = (h: HoldingView): number | string | null => {
      switch (s.col) {
        case 'symbol': return h.symbol ? h.symbol.toLowerCase() : null;
        case 'name': return h.securityName ? h.securityName.toLowerCase() : null;
        case 'qty': return h.quantity;
        case 'asof': return h.priceAsOf ? h.priceAsOf.replaceAll('-', '') : null;
        case 'price': return h.price;
        case 'value': return h.totalValue;
        case 'weight': return total ? (h.totalValue ?? 0) / total : null;
        case 'dayPx': return h.dailyChange;
        case 'day': return this.dayPL(h);
        case 'dayPct': return h.dailyChangePct;
        case 'pl': return h.totalPL;
        default: return null;
      }
    };
    return [...p.holdings].sort((a, b) => {
      const av = val(a);
      const bv = val(b);
      if (av === null && bv === null) return 0;
      if (av === null) return 1;
      if (bv === null) return -1;
      const cmp = typeof av === 'number' && typeof bv === 'number'
        ? av - bv
        : String(av).localeCompare(String(bv));
      return cmp * s.dir;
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

  /** Short label for a price's as-of date (ISO yyyy-MM-dd -> "12/23/2026"). */
  asOfLabel(iso: string): string {
    const d = new Date(iso + 'T00:00:00');
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric' });
  }

  /** Exposed for templates (amount sign formatting). */
  Math = Math;
}
