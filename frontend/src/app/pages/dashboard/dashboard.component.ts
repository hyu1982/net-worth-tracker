import { AfterViewInit, Component, ElementRef, computed, effect, inject, OnDestroy, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  ArcElement,
  CategoryScale,
  Chart,
  DoughnutController,
  Filler,
  LineController,
  LineElement,
  LinearScale,
  PointElement,
  Tooltip,
} from 'chart.js';
import { forkJoin } from 'rxjs';
import { ApiService } from '../../core/api.service';
import { AppTopbarComponent } from '../../core/topbar.component';
import { AuthService } from '../../core/auth.service';
import { PlaidLinkService } from '../../core/plaid-link.service';
import { ThemeService } from '../../core/theme.service';
import {
  AccountView,
  MetalView,
  NetWorthPoint,
  NetWorthSummary,
  OtherAsset,
  RealEstateSettings,
} from '../../core/models';

Chart.register(LineController, LineElement, PointElement, LinearScale, CategoryScale,
  Tooltip, Filler, DoughnutController, ArcElement);

interface AllocationSlice {
  label: string;
  value: number;
  color: string;
}

interface AccountGroup {
  name: string;
  accounts: AccountView[];
  subtotal: number;
}

@Component({
  selector: 'app-dashboard',
  imports: [AppTopbarComponent, RouterLink, FormsModule],
  template: `
    <app-topbar />

    <main>
      @if (showOnboarding()) {
        <section class="card onboard">
          <div class="onboard-head">
            <h2>👋 Welcome — let's get you started</h2>
            <button type="button" class="onboard-dismiss" title="Dismiss" (click)="dismissOnboarding()">✕</button>
          </div>
          <p class="muted small" style="margin: 0 0 0.6rem">A few first steps to fill your dashboard:</p>
          <ol class="onboard-steps">
            <li><strong>Connect your accounts</strong> —
              <button type="button" class="onboard-link" [disabled]="busy()" (click)="linkAccounts()">link with Plaid</button>,
              or add a manual account in the list below.</li>
            <li><a class="onboard-link" routerLink="/import">Import history</a> — brokerage exports, price files, or years of Plaid transactions.</li>
            <li><a class="onboard-link" routerLink="/investments">Add holdings</a> by hand, or let a sync populate them.</li>
            <li><a class="onboard-link" routerLink="/tracking">Tracking</a> decides what syncs and prices daily — and the <a class="onboard-link" routerLink="/faq">Help &amp; FAQ</a> explains every page.</li>
          </ol>
        </section>
      }

      <section class="cards">
        <div class="card highlight"
             title="Net worth excluding precious metals and crypto — the pure investments picture">
          <span class="label">Investment net worth</span>
          <span class="value">{{ money(summary()?.investmentNetWorth) }}</span>
          <span class="sub">excl. metals &amp; crypto</span>
        </div>
        <div class="card">
          <span class="label">Total net worth</span>
          <span class="value" [class.negative]="(summary()?.netWorth ?? 0) < 0">
            {{ money(summary()?.netWorth) }}
          </span>
        </div>
        <div class="card">
          <span class="label">Assets</span>
          <span class="value">{{ money(summary()?.assets) }}</span>
        </div>
        <div class="card">
          <span class="label">Liabilities</span>
          <span class="value">{{ money(summary()?.liabilities) }}</span>
        </div>
      </section>

      <p class="estimate-note top">
        ⚠️ Net worth figures are <strong>estimates</strong> and may not be fully accurate —
        they combine synced account balances, imported purchase lots and latest market
        prices, and some institutions report with a lag. Verify important figures
        against your actual institutions.
      </p>

      <!-- Link/sync buttons live on the Plaid Sync page now -->

      <section class="chart-card">
        <div class="history-head">
          <h2>History</h2>
          <div class="history-toggle" role="group" aria-label="History series">
            <button type="button" [class.on]="historyMode() === 'investments'"
                    (click)="setHistoryMode('investments')">Investments</button>
            <button type="button" [class.on]="historyMode() === 'total'"
                    (click)="setHistoryMode('total')">Total net worth</button>
          </div>
        </div>
        <div class="chart-wrap"><canvas #chartCanvas></canvas></div>
        @if (!history().length) {
          <p class="muted">Your net worth history will appear here as snapshots accumulate.</p>
        }
        @if (history().length && historyMode() === 'investments' && !historyHasInvestmentPoints()) {
          <p class="muted small-note">
            Investment-net-worth points start being recorded from the next dashboard
            visit — earlier snapshots only stored the total, and history is never
            reconstructed after the fact.
          </p>
        }
        <p class="estimate-note">
          ⚠️ <strong>Estimates, not statements</strong> — each point is a snapshot of
          synced balances, imported lots and latest prices taken at visit time; some
          institutions report with a lag.
        </p>
      </section>

      <section class="chart-card">
        <h2>Asset allocation</h2>
        @if (allocation().length) {
          <div class="alloc">
            <div class="alloc-chart"><canvas #allocCanvas></canvas></div>
            <ul class="alloc-legend">
              @for (s of allocation(); track s.label) {
                <li>
                  <span class="swatch" [style.background]="s.color"></span>
                  <span class="alloc-label">{{ s.label }}</span>
                  <span class="alloc-value">{{ money(s.value) }}</span>
                  <span class="muted small">{{ pct(s) }}</span>
                </li>
              }
            </ul>
          </div>
          <p class="muted hint-block">
            Depository &amp; investment accounts (incl. cash balances), precious metals at latest
            stored price, real estate equity (when included in net worth), and included other assets.
            Crypto held inside brokerage accounts is counted under Investments.
          </p>
        } @else {
          <p class="muted">Allocation appears once you have assets to allocate.</p>
        }
      </section>

      <section class="accounts-card">
        <h2>Accounts <span class="muted hint">(✏️ rename · dropdown to categorize · banks → transactions · investments → holdings)</span></h2>
        @if (!accounts().length) {
          <p class="muted">No accounts yet — link a bank to get started.</p>
        }
        @for (group of groupedAccounts(); track group.name) {
          <div class="group">
            <h3>
              {{ group.name }}
              <span class="subtotal" [class.negative]="group.subtotal < 0">{{ money(group.subtotal) }}</span>
            </h3>
            <table>
              <colgroup>
                <col style="width: 36%" />
                <col style="width: 18%" />
                <col style="width: 29%" />
                <col style="width: 17%" />
              </colgroup>
              <tbody>
                @for (account of group.accounts; track account.id) {
                  <tr
                    class="clickable"
                    [routerLink]="targetRoute(account)"
                    [queryParams]="isInvestment(account) ? null : { accountId: account.id }"
                    [fragment]="targetRoute(account) === '/investments' ? 'acct-' + account.id : undefined"
                  >
                    <td>
                      @if (editingId() === account.id) {
                        <input
                          class="rename-input"
                          [ngModel]="editName()"
                          (ngModelChange)="editName.set($event)"
                          (keydown.enter)="saveRename(account)"
                          (keydown.escape)="cancelRename()"
                          (blur)="saveRename(account)"
                          (click)="$event.stopPropagation()"
                          autofocus
                        />
                      } @else {
                        {{ displayName(account) }}
                        @if (account.mask) { <span class="muted">··{{ account.mask }}</span> }
                        <button
                          class="icon"
                          title="Rename"
                          (click)="startRename(account, $event)"
                        >✏️</button>
                      }
                    </td>
                    <td class="muted">
                      {{ account.subtype || account.type }}
                      @if (isInvestment(account)) { <span class="badge-inv">holdings →</span> }
                    </td>
                    <td class="group-cell">
                      <div class="group-selects">
                        <select
                          class="group-select"
                          [ngModel]="account.group ?? ''"
                          (ngModelChange)="setGroup(account, $event)"
                          (click)="$event.stopPropagation()"
                          title="Category"
                        >
                          <option value="">Auto: {{ autoGroup(account) }}</option>
                          <option value="Investments">Investments</option>
                          <option value="Cash">Cash</option>
                          <option value="Credit">Credit</option>
                          <option value="Other">Other</option>
                        </select>
                        @if (effectiveGroup(account) === 'Investments') {
                          <select
                            class="group-select"
                            [ngModel]="account.investmentCategory ?? ''"
                            (ngModelChange)="setInvestmentType(account, $event)"
                            (click)="$event.stopPropagation()"
                            title="Investment type"
                          >
                            <option value="">
                              Auto{{ autoInvestmentType(account) ? ': ' + autoInvestmentType(account) : '' }}
                            </option>
                            @for (t of investmentTypes; track t) {
                              <option [value]="t">{{ t }}</option>
                            }
                          </select>
                        }
                      </div>
                    </td>
                    <td class="amount" [class.negative]="(account.balance ?? 0) < 0">
                      {{ money(account.balance) }}
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </section>
    </main>
  `,
  styles: `
    :host { display: block; padding: 1rem 1.5rem 3rem; }
    .topbar {
      display: flex; justify-content: space-between; align-items: center;
      padding: 0.75rem 0; border-bottom: 1px solid var(--border); margin-bottom: 1.5rem;
    }
    .topbar h1 { font-size: 1.2rem; margin: 0; }
    nav { display: flex; gap: 1.25rem; }
    nav a { color: var(--muted); text-decoration: none; font-weight: 600; }
    nav a.active, nav a:hover { color: var(--accent); }
    .user { display: flex; align-items: center; gap: 0.75rem; color: var(--muted); font-size: 0.9rem; }
    .hint { font-size: 0.75rem; font-weight: 400; }
    tr.clickable { cursor: pointer; }
    tr.clickable:hover td { background: rgb(var(--accent-rgb) / 0.06); }
    .cards {
      display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: 1rem; margin-bottom: 1.5rem;
    }
    .card {
      background: var(--surface); border-radius: 12px; padding: 1.25rem;
      display: flex; flex-direction: column; gap: 0.4rem;
      box-shadow: 0 2px 12px rgb(0 0 0 / 0.06);
    }
    .card.highlight { background: var(--accent); color: var(--on-accent); }
    .card.highlight .label { color: var(--on-accent); opacity: 0.8; }
    .label { font-size: 0.85rem; color: var(--muted); }
    .value { font-size: 1.6rem; font-weight: 700; }
    .card .sub { font-size: 0.72rem; color: var(--muted); }
    .card.highlight .sub { color: var(--on-accent); opacity: 0.75; }
    /* Disclaimer right under the headline numbers (2026-12-20): the figures
       are reconstructed estimates, not institution statements. Muted + small
       is the deliberate look — present but not shouting. */
    .estimate-note {
      color: var(--muted); font-size: 0.78rem; line-height: 1.55;
      margin: 0 0 1.5rem; max-width: 68rem;
    }
    .estimate-note.top { margin-top: -0.9rem; }
    .chart-card .estimate-note { margin: 0.75rem 0 0; }
    /* History chart header: title + Investments/Total segmented toggle */
    .history-head {
      display: flex; align-items: center; justify-content: space-between;
      gap: 1rem; flex-wrap: wrap; margin-bottom: 0.5rem;
    }
    .history-head h2 { margin: 0; }
    .history-toggle { display: flex; gap: 0.35rem; }
    .history-toggle button {
      padding: 0.3rem 0.8rem; border: 1px solid var(--border); border-radius: 999px;
      background: none; color: var(--muted); font-size: 0.78rem; cursor: pointer;
    }
    .history-toggle button:hover { border-color: var(--accent); color: var(--accent); }
    .history-toggle button.on {
      background: var(--accent); border-color: var(--accent);
      color: var(--on-accent); font-weight: 600;
    }
    .small-note { font-size: 0.78rem; }
    .value.negative, .amount.negative, .subtotal.negative { color: var(--loss); }
    .card.highlight .value.negative { color: var(--on-accent-negative); }
    .actions { display: flex; align-items: center; gap: 0.75rem; margin: 1.5rem 0; }
    button {
      padding: 0.6rem 1.1rem; border: none; border-radius: 8px;
      background: var(--accent); color: var(--on-accent); font-size: 0.95rem; cursor: pointer;
    }
    button.ghost { background: none; color: var(--accent); border: 1px solid var(--accent); }
    button:disabled { opacity: 0.5; cursor: default; }
    button.icon {
      background: none; border: none; padding: 0 0.2rem; font-size: 0.8rem; opacity: 0.55;
      color: var(--muted); /* explicit: base button rule carries on-accent text */
    }
    button.icon:hover { opacity: 1; }
    .message { color: var(--muted); font-size: 0.9rem; }
    .chart-card, .accounts-card {
      background: var(--surface); border-radius: 12px; padding: 1.25rem;
      box-shadow: 0 2px 12px rgb(0 0 0 / 0.06); margin-bottom: 1.5rem;
    }
    /* Compact fixed-height history chart — must not scale with page width */
    .chart-wrap { position: relative; height: 170px; }
    .alloc { display: flex; gap: 1.5rem; align-items: center; flex-wrap: wrap; }
    .alloc-chart { width: 220px; max-width: 100%; flex-shrink: 0; }
    .alloc-legend { list-style: none; margin: 0; padding: 0; flex: 1; min-width: 240px; }
    .alloc-legend li {
      display: flex; align-items: center; gap: 0.5rem;
      padding: 0.3rem 0; border-bottom: 1px solid var(--border); font-size: 0.88rem;
    }
    .swatch { width: 0.7rem; height: 0.7rem; border-radius: 3px; flex-shrink: 0; }
    .alloc-label { flex: 1; }
    .alloc-value { font-weight: 700; font-variant-numeric: tabular-nums; }
    .hint-block { font-size: 0.72rem; margin: 0.75rem 0 0; }
    h2 { margin: 0 0 1rem; font-size: 1rem; }
    .group { margin-bottom: 1.25rem; }
    .group h3 {
      display: flex; justify-content: space-between; align-items: baseline;
      font-size: 0.9rem; margin: 0.5rem 0 0.25rem; color: var(--accent);
      text-transform: uppercase; letter-spacing: 0.03em;
    }
    /* Right margin mirrors the balance column's cell padding so subtotals
       line up with the numbers beneath them. */
    .subtotal { font-variant-numeric: tabular-nums; color: inherit; margin-right: 0.4rem; }
    /* Fixed layout + colgroup: every account group's table shares identical
       column boundaries (auto-layout let each table size its own columns,
       so names/types/balances drifted out of alignment between groups). */
    table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    th, td {
      text-align: left; padding: 0.55rem 0.4rem; border-bottom: 1px solid var(--border);
      vertical-align: middle; overflow-wrap: break-word;
    }
    th { color: var(--muted); font-size: 0.8rem; text-transform: uppercase; }
    .amount { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    /* Mobile: fixed layout squishes columns into the card with no way to
       swipe — fall back to auto layout so the global scroll-container rule
       (table = overflow-x:auto) keeps working like every other grid. */
    @media (max-width: 899px) {
      .accounts-card table { table-layout: auto; }
    }
    .muted { color: var(--muted); }
    .error { color: var(--danger); }
    .rename-input {
      padding: 0.25rem 0.5rem; border: 1px solid var(--accent); border-radius: 6px;
      font-size: 0.95rem; width: 12rem;
    }
    .group-select {
      /* One universal size for every dropdown on the dashboard (2026-12-20):
         fixed width instead of content-sized, so the category and
         investment-type selects are identical across all rows. 14rem fits
         the longest label ("Auto: Traditional 401K") with room for the
         arrow; max-width:100% lets narrow cells shrink them gracefully
         instead of spilling into the balance column. */
      width: 14rem; max-width: 100%;
      padding: 0.25rem 0.4rem; border: 1px solid var(--border); border-radius: 6px;
      font-size: 0.8rem; color: var(--muted); background: var(--surface); cursor: pointer;
    }
    /* The flex wrapper (not the <td>) keeps the cell in normal table-cell
       layout — display:flex on a td drops it out of column alignment. */
    .group-selects { display: flex; gap: 0.4rem; flex-wrap: wrap; }
    .badge-inv {
      font-size: 0.68rem; color: var(--accent); background: rgb(var(--accent-rgb) / 0.1);
      border-radius: 999px; padding: 0.1rem 0.45rem; margin-left: 0.35rem; white-space: nowrap;
    }
    .onboard { border-left: 4px solid var(--accent); margin-bottom: 1rem; }
    .onboard-head { display: flex; align-items: center; justify-content: space-between; gap: 1rem; }
    .onboard-head h2 { margin: 0; font-size: 1.05rem; }
    .onboard-dismiss {
      background: none; border: none; color: var(--muted); cursor: pointer;
      font-size: 0.9rem; padding: 0.2rem 0.4rem; border-radius: 6px;
    }
    .onboard-dismiss:hover { color: var(--accent); background: var(--nav-hover); }
    .onboard-steps { margin: 0; padding-left: 1.3rem; font-size: 0.9rem; line-height: 1.9; }
    .onboard-link {
      background: none; border: none; padding: 0; cursor: pointer;
      color: var(--accent); font: inherit; text-decoration: underline;
    }
  `,
})
export class DashboardComponent implements AfterViewInit, OnDestroy {
  protected readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  private readonly plaidLink = inject(PlaidLinkService);
  private readonly theme = inject(ThemeService);

  static readonly GROUP_ORDER = ['Investments', 'Crypto', 'Cash', 'Credit', 'Other'];

  readonly investmentTypes = [
    'Brokerage (Taxable)',
    'Traditional 401K',
    'Roth 401K',
    'Traditional IRA',
    'Roth IRA',
    'Education 529',
    'HSA',
    'Pension',
    '403(b) / 457(b)',
    'Annuity',
    'Crypto',
    'Real Estate / REIT',
    'Trust',
    'Other',
  ];

  readonly summary = signal<NetWorthSummary | null>(null);
  readonly accounts = signal<AccountView[]>([]);
  readonly history = signal<NetWorthPoint[]>([]);
  readonly busy = signal(false);
  readonly message = signal<string | null>(null);
  readonly loadError = signal<string | null>(null);

  readonly editingId = signal<number | null>(null);
  readonly editName = signal('');

  private readonly chartCanvas = viewChild<ElementRef<HTMLCanvasElement>>('chartCanvas');
  private chart: Chart | null = null;

  private readonly allocCanvas = viewChild<ElementRef<HTMLCanvasElement>>('allocCanvas');
  private allocChart: Chart | null = null;

  // Extra sources for the asset-allocation donut
  private readonly metals = signal<MetalView[]>([]);
  private readonly otherAssets = signal<OtherAsset[]>([]);
  private readonly reSettings = signal<RealEstateSettings | null>(null);

  readonly groupedAccounts = signal<AccountGroup[]>([]);

  // --- First-run onboarding card (fresh accounts only, dismissible) ---
  private static readonly ONBOARD_KEY = 'nwt_onboarding_dismissed';
  private readonly onboardingDismissed = signal(
    localStorage.getItem(DashboardComponent.ONBOARD_KEY) === '1');
  readonly showOnboarding = computed(() =>
    !this.onboardingDismissed() && this.summary() !== null && this.accounts().length === 0);

  constructor() {
    // Canvas charts bake their colors in at render time — redraw whenever
    // the theme or palette changes so the history line and donut follow.
    effect(() => {
      this.theme.theme();
      this.theme.palette();
      this.renderChart();
      this.renderAllocation();
    });
  }

  ngAfterViewInit(): void {
    this.refresh();
  }

  ngOnDestroy(): void {
    this.chart?.destroy();
    this.allocChart?.destroy();
  }

  refresh(): void {
    forkJoin({
      summary: this.api.netWorth(),
      accounts: this.api.accounts(),
      history: this.api.netWorthHistory(),
      metals: this.api.metals(),
      otherAssets: this.api.otherAssets(),
      reSettings: this.api.realEstateSettings(),
    }).subscribe({
      next: ({ summary, accounts, history, metals, otherAssets, reSettings }) => {
        this.summary.set(summary);
        this.accounts.set(accounts);
        this.history.set(history);
        this.metals.set(metals);
        this.otherAssets.set(otherAssets);
        this.reSettings.set(reSettings);
        this.loadError.set(null);
        this.regenerateGroups(accounts);
        this.renderChart();
        // The allocation canvas only enters the DOM after change detection
        // inserts it (the section is @if-gated on allocation() having data),
        // so defer one macrotask — by then the template has updated.
        setTimeout(() => this.renderAllocation());
      },
      error: (err) =>
        this.loadError.set(
          err?.status === 401
            ? 'Session expired — please sign in again.'
            : 'Could not load data. Is the backend running?',
        ),
    });
  }

  dismissOnboarding(): void {
    this.onboardingDismissed.set(true);
    localStorage.setItem(DashboardComponent.ONBOARD_KEY, '1');
  }

  async linkAccounts(): Promise<void> {
    this.busy.set(true);
    this.message.set(null);
    try {
      await this.plaidLink.openLink();
      this.message.set('Accounts linked!');
      this.refresh();
    } catch (err) {
      if (err instanceof Error) {
        this.message.set('Linking failed: ' + err.message);
      }
    } finally {
      this.busy.set(false);
    }
  }

  readonly hasInvestments = computed(() =>
    this.accounts().some(
      (a) => a.type === 'investment' || a.type === 'broker' || a.subtype === 'hsa',
    ),
  );

  syncInvestments(): void {
    this.busy.set(true);
    this.message.set(null);
    this.api.syncInvestments().subscribe({
      next: (res) => {
        let msg = `Investments synced: ${res.accountsUpdated} balance${res.accountsUpdated === 1 ? '' : 's'} updated`;
        if (res.errors && res.errors.length) {
          msg += ' — ⚠ ' + res.errors.join(' | ');
        }
        this.message.set(msg);
        this.refresh();
      },
      error: () => this.message.set('Investment sync failed — is the backend running?'),
      complete: () => this.busy.set(false),
    });
  }

  sync(): void {
    this.busy.set(true);
    this.message.set(null);
    this.api.sync().subscribe({
      next: (res) => {
        let msg = `Synced: +${res.added} new, ~${res.modified} updated`;
        if (res.errors && res.errors.length) {
          msg += ' — ⚠ ' + res.errors.join(' | ');
        }
        this.message.set(msg);
        this.refresh();
      },
      error: () => this.message.set('Sync failed — is the backend running?'),
      complete: () => this.busy.set(false),
    });
  }

  // --- rename & categorize ---

  startRename(account: AccountView, event: Event): void {
    event.stopPropagation();
    this.editingId.set(account.id);
    this.editName.set(account.nickname ?? account.officialName ?? account.name ?? '');
  }

  saveRename(account: AccountView): void {
    if (this.editingId() !== account.id) return; // guard double-fire (blur after enter)
    this.editingId.set(null);
    const nickname = this.editName().trim();
    this.api
      .updateAccount(account.id, {
        nickname: nickname || null,
        group: account.group,
        investmentCategory: account.investmentCategory,
      })
      .subscribe({ next: () => this.refresh() });
  }

  cancelRename(): void {
    this.editingId.set(null);
  }

  setGroup(account: AccountView, group: string): void {
    this.api
      .updateAccount(account.id, {
        nickname: account.nickname,
        group: group || null,
        investmentCategory: account.investmentCategory,
      })
      .subscribe({ next: () => this.refresh() });
  }

  setInvestmentType(account: AccountView, investmentCategory: string): void {
    this.api
      .updateAccount(account.id, {
        nickname: account.nickname,
        group: account.group,
        investmentCategory: investmentCategory || null,
      })
      .subscribe({ next: () => this.refresh() });
  }

  effectiveGroup(account: AccountView): string {
    return account.group && account.group.trim() ? account.group.trim() : this.autoGroup(account);
  }

  /** Investment-type accounts (incl. HSA) open the Holdings page; banks open Transactions. */
  isInvestment(account: AccountView): boolean {
    return (
      account.type === 'investment' ||
      account.type === 'broker' ||
      account.subtype === 'hsa'
    );
  }

  /**
   * Standalone crypto-exchange accounts (Plaid subtype or the user's Crypto
   * category). Crypto has its OWN total — kept out of the Investments bucket
   * and shown on the Crypto page instead.
   */
  isCryptoAccount(account: AccountView): boolean {
    return account.subtype === 'crypto exchange' || account.investmentCategory === 'Crypto';
  }

  targetRoute(account: AccountView): string {
    if (this.isCryptoAccount(account)) return '/crypto';
    return this.isInvestment(account) ? '/investments' : '/transactions';
  }

  /** Best-effort investment type from Plaid's subtype; shown as the "Auto" option. */
  autoInvestmentType(account: AccountView): string | null {
    switch (account.subtype) {
      case 'roth_401k':
        return 'Roth 401K';
      case '401k':
      case '401a':
        return 'Traditional 401K';
      case 'roth':
      case 'roth_ira':
        return 'Roth IRA';
      case 'ira':
        return 'Traditional IRA';
      case 'brokerage':
        return 'Brokerage (Taxable)';
      case 'education_529':
        return 'Education 529';
      case 'pension':
        return 'Pension';
      case '403a':
      case '403b':
      case '457b':
        return '403(b) / 457(b)';
      case 'fixed_annuity':
      case 'variable_annuity':
        return 'Annuity';
      default:
        return null;
    }
  }

  displayName(account: AccountView): string {
    return account.nickname || account.officialName || account.name || 'Account';
  }

  autoGroup(account: AccountView): string {
    if (this.isCryptoAccount(account)) return 'Crypto';
    switch (account.type) {
      case 'investment':
      case 'broker':
        return 'Investments';
      case 'depository':
        return 'Cash';
      case 'credit':
        return 'Credit';
      default:
        return 'Other';
    }
  }

  private regenerateGroups(accounts: AccountView[]): void {
    const byGroup = new Map<string, AccountView[]>();
    for (const account of accounts) {
      const name = account.group && account.group.trim() ? account.group.trim() : this.autoGroup(account);
      if (!byGroup.has(name)) byGroup.set(name, []);
      byGroup.get(name)!.push(account);
    }
    const groups: AccountGroup[] = [...byGroup.entries()].map(([name, accs]) => ({
      name,
      accounts: accs,
      subtotal: accs.reduce((sum, a) => sum + (a.balance ?? 0), 0),
    }));
    groups.sort((a, b) => {
      const ai = DashboardComponent.GROUP_ORDER.indexOf(a.name);
      const bi = DashboardComponent.GROUP_ORDER.indexOf(b.name);
      return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi) || a.name.localeCompare(b.name);
    });
    this.groupedAccounts.set(groups);
  }

  money(value: number | null | undefined): string {
    if (value === null || value === undefined) return '—';
    return value.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
  }

  /** Allocation slices: accounts by type, metals, real-estate equity, other assets. */
  readonly allocation = computed<AllocationSlice[]>(() => {
    const slices: AllocationSlice[] = [];
    const push = (label: string, value: number, color: string): void => {
      if (value > 0) slices.push({ label, value, color });
    };

    let cash = 0;
    let investments = 0;
    let crypto = 0;
    for (const a of this.accounts()) {
      const value = (a.balance ?? 0) + (a.cashBalance ?? 0);
      if (a.type === 'depository') cash += value;
      else if (this.isCryptoAccount(a)) crypto += value;
      else if (a.type === 'investment' || a.type === 'broker') investments += value;
    }
    // Greenback-inspired categorical palette: blue security thread for cash,
    // engraved bill green for investments (theme-aware), antique gold, bronze,
    // copper — earthy banknote tones instead of neon
    push('Cash & bank', cash, '#4f6df5');
    push('Investments', investments, this.theme.accentColor());
    push('Crypto', crypto, '#f7931a');
    push('Precious metals',
      this.metals().reduce((s, m) => s + (m.currentValue ?? 0), 0), '#c9a227');
    push('Real estate', this.reSettings()?.equityIncluded ?? 0, '#8d6e63');
    push('Other assets',
      this.otherAssets().reduce(
        (s, a) => s + (a.includeInNetWorth ? (a.estimatedValue ?? 0) : 0), 0),
      '#c2703d');
    return slices;
  });

  /** Slice as a percentage of the allocated total. */
  pct(slice: AllocationSlice): string {
    const total = this.allocation().reduce((s, x) => s + x.value, 0);
    if (!total) return '—';
    return ((slice.value / total) * 100).toFixed(2) + '%';
  }

  /** #rrggbb → rgba(...) with alpha (for Chart.js fills). */
  private rgba(hex: string, alpha: number): string {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
  }

  private renderAllocation(): void {
    const canvas = this.allocCanvas()?.nativeElement;
    if (!canvas) return; // section hidden until allocation() has data

    const slices = this.allocation();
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

  /** Rolling window for the history chart (days, inclusive of today). */
  private static readonly HISTORY_DAYS = 14;

  /** History chart series — investments first (user priority), total on toggle. */
  readonly historyMode = signal<'investments' | 'total'>('investments');

  setHistoryMode(mode: 'investments' | 'total'): void {
    if (this.historyMode() === mode) return;
    this.historyMode.set(mode);
    this.renderChart();
  }

  /** True once at least one snapshot carries an investment-net-worth value. */
  historyHasInvestmentPoints = computed(
    () => this.history().some((p) => p.investmentNetWorth !== null && p.investmentNetWorth !== undefined),
  );

  private renderChart(): void {
    const canvas = this.chartCanvas()?.nativeElement;
    if (!canvas) return;

    // Rolling 14-day window: a full date axis (today−13 … today) with each
    // snapshot placed on its day. Days without a snapshot are null and the
    // line spans them (spanGaps), so the chart always covers 14 days and
    // stale points age out of the window on their own.
    // Investments mode plots the investment-net-worth series (null on old
    // snapshots — they simply don't draw a point).
    const investments = this.historyMode() === 'investments';
    const byDate = new Map(
      this.history().map((p) => [
        p.date,
        investments ? (p.investmentNetWorth ?? null) : p.netWorth,
      ]),
    );
    const labels: string[] = [];
    const values: (number | null)[] = [];
    const now = new Date();
    for (let i = DashboardComponent.HISTORY_DAYS - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      labels.push(iso);
      values.push(byDate.get(iso) ?? null);
    }
    const filled = values.filter((v) => v !== null).length;
    const data = {
      labels,
      datasets: [
        {
          label: investments ? 'Investment net worth' : 'Net worth',
          data: values,
          spanGaps: true,
          borderColor: this.theme.accentColor(),
          backgroundColor: this.rgba(this.theme.accentColor(), 0.12),
          fill: true,
          tension: 0.25,
          // Points were inheriting the dataset's faint 12% fill as their
          // background — nearly invisible. Solid accent dots, bigger radius,
          // and a generous hover radius (2026-12-20).
          pointBackgroundColor: this.theme.accentColor(),
          pointBorderColor: this.theme.accentColor(),
          pointRadius: filled > 60 ? 0 : 5,
          pointHoverRadius: 9,
          pointHoverBorderWidth: 3,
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
        maintainAspectRatio: false, // fixed-height wrapper; don't scale with width
        // Tooltip follows the nearest column anywhere over the chart instead
        // of requiring a pixel-perfect hover on the dot itself.
        interaction: { mode: 'index', intersect: false },
        plugins: { legend: { display: false } },
        scales: {
          y: {
            ticks: {
              callback: (value) =>
                '$' + Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
            },
          },
        },
      },
    });
  }
}