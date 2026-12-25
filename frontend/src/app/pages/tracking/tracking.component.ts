import { Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLinkActive } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { AppTopbarComponent } from '../../core/topbar.component';
import { AuthService } from '../../core/auth.service';
import { NotificationService } from '../../core/notification.service';
import { AccountView, DailySyncSettings, FinnhubSettings, FinnhubTestResult, PlaidConnection, RetentionSettings, TrackingItem } from '../../core/models';

@Component({
  selector: 'app-tracking',
  imports: [AppTopbarComponent, CommonModule, FormsModule],
  template: `
    <app-topbar />

    <main>
      <h1>Tracking settings</h1>
      <p class="muted note">
        Two lists, one goal — only track what you care about.
        <strong>Accounts</strong>: hide an account to drop it from the dashboard and your net-worth totals
        (its data is kept). <strong>Symbols</strong>: exclude an investment to skip it in the daily
        price refresh and live snapshots (positions and balances are unaffected).
      </p>

      @if (loadError()) { <p class="error">{{ loadError() }}</p> }
      @if (saveError()) { <p class="error">{{ saveError() }}</p> }

      <div class="card">
        <div class="section-head">
          <h2>Daily automation — 5:00 PM ET, weekdays (Robinhood: 4:05 PM)</h2>
        </div>
        <p class="muted small" style="margin: 0 0 0.4rem">
          Plaid investments sync — per connection (one batched call each; unchecked connections are skipped).
          Transactions, however, sync daily for <strong>every</strong> connection regardless of these
          toggles or account visibility, so the ledger stays complete:
        </p>
        @for (c of connections(); track c.id) {
          <div class="auto-row">
            <label>
              <input type="checkbox" [checked]="c.dailySync"
                     [disabled]="connectionBusyIds().has(c.id)"
                     (change)="toggleConnection(c, $any($event.target).checked)" />
              {{ c.label }}
            </label>
            <span class="muted small">…{{ c.itemId.slice(-4) }}</span>
            <button class="unlink-btn" title="Unlink this connection — removes its accounts, transactions and positions"
                    [disabled]="unlinkBusyIds().has(c.id)"
                    (click)="unlinkConnection(c)">unlink ✕</button>
          </div>
        }
        @if (!connections().length) {
          <p class="muted small" style="margin: 0 0 0.4rem">No Plaid connections linked.</p>
        }
        <div class="auto-row">
          <label>
            <input type="checkbox" [checked]="daily()?.marketData ?? true"
                   [disabled]="dailyBusy()" (change)="toggleDaily('marketData', $any($event.target).checked)" />
            Market data update (Yahoo)
          </label>
          <span class="muted small">Prices, dividends &amp; splits for tracked symbols only</span>
        </div>
        <p class="muted small" style="margin-top: 0.5rem">
          Turn these off to skip the daily batch entirely — manual syncs from the Dashboard and
          “↻ Update prices” on Holdings keep working regardless.
        </p>
      </div>

      <div class="card">
        <div class="section-head">
          <h2>Live snapshot — Finnhub API key <span class="muted small" style="font-weight: 400">(optional)</span></h2>
        </div>
        <p class="muted small" style="margin: 0 0 0.5rem">
          The <strong>Live Snapshot</strong> page asks <strong>Finnhub first</strong> for live prices and
          falls back to <strong>Yahoo Finance</strong> for anything Finnhub can't answer (crypto pairs,
          indices, rate limits). Store your finnhub.io key here — it lives only in this app's database
          and is never shown again after saving (only the last 4 characters). Display-only: no prices
          are ever stored from it.
        </p>
        @if (finnhub(); as f) {
          <div class="auto-row">
            <span class="muted small">
              @if (f.configured) { ✓ Key saved {{ f.maskedKey }} } @else { No key saved — using Yahoo only }
            </span>
          </div>
        }
        <div class="auto-row" style="flex-wrap: wrap; gap: 0.5rem">
          <input type="password" style="flex: 1; min-width: 14rem; padding: 0.4rem 0.6rem;
                        border: 1px solid var(--border); border-radius: 8px; background: var(--bg); color: var(--text)"
                 [placeholder]="finnhub()?.configured ? 'Replace key (leave blank to keep)…' : 'Paste your finnhub.io API key'"
                 [value]="finnhubKeyInput()" (input)="finnhubKeyInput.set($any($event.target).value)" />
          <button class="ghost" [disabled]="finnhubBusy()" (click)="saveFinnhub()">
            {{ finnhubBusy() ? 'Saving…' : 'Save key' }}
          </button>
          @if (finnhub()?.configured) {
            <button class="ghost" [disabled]="finnhubBusy()" (click)="clearFinnhub()">Clear</button>
          }
        </div>
        <div class="auto-row" style="flex-wrap: wrap; gap: 0.5rem; margin-top: 0.4rem">
          <input type="text" style="width: 7rem; padding: 0.4rem 0.6rem; text-transform: uppercase;
                        border: 1px solid var(--border); border-radius: 8px; background: var(--bg); color: var(--text)"
                 [value]="finnhubTestSymbol()" (input)="finnhubTestSymbol.set($any($event.target).value)" />
          <button class="ghost" [disabled]="finnhubTestBusy()" (click)="runFinnhubTest()">
            {{ finnhubTestBusy() ? 'Testing…' : '⟳ Test quote' }}
          </button>
          @if (finnhubTest(); as t) {
            <span class="small" [class.positive]="t.ok" [class.negative]="!t.ok">
              {{ t.ok ? '✓' : '✕' }} {{ t.message }}
              @if (t.ok && t.price !== null) { — {{ t.symbol }} {{ t.price | currency: 'USD' : 'symbol' : '1.2-2' }}, {{ t.latencyMs }} ms }
            </span>
          }
        </div>
        <p class="muted small" style="margin-top: 0.5rem">
          Free tier: ~60 calls/minute. The snapshot walks every tracked symbol once — if Finnhub
          rate-limits mid-run, the rest automatically come from Yahoo.
        </p>
      </div>

      <div class="card">
        <div class="section-head">
          <h2>Data retention — keep the database from growing forever</h2>
        </div>
        <div class="auto-row">
          <label>
            <input type="checkbox" [checked]="retentionEnabled()"
                   [disabled]="retentionBusy()" (change)="toggleRetention($any($event.target).checked)" />
            Discard old data automatically
          </label>
          @if (retentionEnabled()) {
            <label>
              Keep the last
              <input type="number" min="1" max="3650" style="width: 5rem; margin: 0 0.35rem"
                     [value]="retentionDaysInput()"
                     (change)="onRetentionDaysInput($event)"
                     (blur)="saveRetentionDays()" />
              days
            </label>
          }
        </div>
        <div class="auto-row" style="margin-top: 0.5rem">
          <label>
            Sync payload logs — keep the last
            <input type="number" min="0" max="3650" style="width: 5rem; margin: 0 0.35rem"
                   [value]="payloadDaysInput()"
                   (change)="onPayloadDaysInput($event)"
                   (blur)="savePayloadDays()" />
            days
            <span class="muted small">(0 = keep everything)</span>
          </label>
        </div>
        <p class="muted small" style="margin-top: 0.5rem">
          Runs nightly at 3:15 AM ET. <strong>Nothing is discarded automatically unless you set a
          cutoff:</strong> Plaid-synced transactions only when “Discard old data automatically” is
          on, sync payload logs only when the cutoff above is greater than 0 (it ships at 0 —
          payload logs are kept for future reference). Manual entries, holdings, purchase lots,
          price history and your net-worth history are never touched. “Run cleanup now” applies
          the current cutoffs immediately.
        </p>
        <div class="auto-row" style="margin-top: 0.5rem">
          <button class="ghost" [disabled]="pruneBusy()" (click)="runPruneNow()">
            {{ pruneBusy() ? 'Running…' : 'Run cleanup now' }}
          </button>
          @if (pruneMessage()) { <span class="muted small">{{ pruneMessage() }}</span> }
        </div>
      </div>

      <div class="card">
        <div class="section-head">
          <h2>Accounts</h2>
          <span class="muted small">{{ visibleAccountCount() }} of {{ accounts().length }} shown on dashboard &amp; in totals</span>
        </div>
        @for (g of accountGroups(); track g.name) {
          <h3 class="group-label">{{ g.name }} <span class="muted small">({{ g.items.filter((a) => a.visible).length }}/{{ g.items.length }} shown)</span></h3>
          <table class="accounts-table">
            <thead>
              <tr>
                <th class="check-col">Show</th>
                <th>Account</th>
                <th>Type</th>
                <th>Source</th>
                <th class="right">Balance</th>
              </tr>
            </thead>
            <tbody>
              @for (a of g.items; track a.id) {
                <tr [class.excluded]="!a.visible">
                  <td class="check-col">
                    <input type="checkbox" [checked]="a.visible"
                           [disabled]="accountBusyIds().has(a.id)"
                           (change)="toggleAccount(a, $any($event.target).checked)" />
                  </td>
                  <td class="symbol">{{ accountName(a) }}</td>
                  <td class="muted">{{ a.type || '—' }}{{ a.subtype ? ' · ' + a.subtype : '' }}</td>
                  <td class="muted">{{ a.source === 'MANUAL' ? 'Manual' : 'Plaid' }}</td>
                  <td class="right num">{{ money(a.balance) }}</td>
                </tr>
              }
            </tbody>
          </table>
        }
        @if (!accounts().length) {
          <p class="muted small">No accounts yet — link accounts or import holdings first.</p>
        }
        <p class="muted small" style="margin-top: 0.75rem">
          Hidden accounts are excluded from the dashboard, net-worth totals, the Holdings page, and the
          Portfolios list — but their data stays intact (transactions and Plaid syncs continue in the
          background), and past net-worth snapshots are unchanged. Flip the box back on anytime.
        </p>
      </div>

      <div class="card">
        <div class="section-head">
          <h2>Symbols — daily price refresh &amp; snapshots</h2>
          <input type="text" [ngModel]="filter()" (ngModelChange)="filter.set($event)"
                 placeholder="Filter by symbol or name…" />
        </div>
        <p class="muted small" style="margin: 0 0 0.5rem">{{ trackedCount() }} of {{ items().length }} included</p>

        @for (g of symbolGroups(); track g.name) {
          <h3 class="group-label">{{ g.name }} <span class="muted small">({{ g.items.filter((i) => i.tracked).length }}/{{ g.items.length }} tracked)</span></h3>
          <table class="symbols-table">
            <thead>
              <tr>
                <th class="check-col">Track</th>
                <th>Symbol</th>
                <th>Name</th>
                <th>Type</th>
                <th class="right">Positions</th>
              </tr>
            </thead>
            <tbody>
              @for (item of g.items; track item.id) {
                <tr [class.excluded]="!item.tracked">
                  <td class="check-col">
                    <input type="checkbox" [checked]="item.tracked"
                           [disabled]="busyIds().has(item.id)"
                           (change)="toggle(item, $any($event.target).checked)" />
                  </td>
                  <td class="symbol">{{ item.symbol }}</td>
                  <td>{{ item.name || '—' }}</td>
                  <td class="muted">{{ item.securityType || '—' }}</td>
                  <td class="right num">{{ item.positions || '—' }}</td>
                </tr>
              }
            </tbody>
          </table>
        }
        @if (!filtered().length) {
          <p class="muted small">Nothing matches — link accounts, import holdings, or add indices first.</p>
        }
        <p class="muted small" style="margin-top: 0.75rem">
          Changes apply immediately: the nightly 5 PM daily refresh, “↻ Update prices”, and live snapshots
          all skip unchecked symbols.
        </p>
      </div>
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
    h1 { font-size: 1.3rem; margin: 0 0 0.3rem; }
    .note { font-size: 0.85rem; margin: 0 0 1.25rem; max-width: 46rem; }
    .section-head {
      display: flex; justify-content: space-between; align-items: center;
      gap: 1rem; flex-wrap: wrap; margin-bottom: 0.6rem;
    }
    h2 { font-size: 1rem; margin: 0; }
    .section-head input {
      padding: 0.4rem 0.6rem; border: 1px solid var(--border); border-radius: 8px;
      font-size: 0.85rem; background: var(--bg); width: 14rem;
    }
    .group-label {
      font-size: 0.8rem; text-transform: uppercase; letter-spacing: 0.04em;
      color: var(--muted); margin: 1rem 0 0.35rem;
    }
    .group-label:first-of-type { margin-top: 0.25rem; }
    .auto-row {
      display: flex; align-items: baseline; gap: 0.75rem; flex-wrap: wrap;
      padding: 0.35rem 0; font-size: 0.9rem;
    }
    .auto-row label { display: flex; align-items: center; gap: 0.5rem; font-weight: 600; cursor: pointer; }
    .auto-row input { width: 1rem; height: 1rem; accent-color: var(--accent); cursor: pointer; }
    .unlink-btn {
      margin-left: auto; padding: 0.35rem 0.95rem; border: 1px solid var(--border); border-radius: 999px;
      background: none; color: var(--muted); font-size: 0.82rem; font-weight: 600; cursor: pointer;
    }
    .unlink-btn:hover { border-color: var(--danger); color: var(--danger); background: rgb(220 38 38 / 0.06); }
    .unlink-btn:disabled { opacity: 0.5; cursor: default; }
    .num { font-variant-numeric: tabular-nums; }
    .card {
      background: var(--surface); border-radius: 12px; padding: 1rem 1.25rem 1.25rem;
      box-shadow: 0 2px 12px rgb(0 0 0 / 0.06); margin-bottom: 1.25rem;
    }
    .toolbar { display: flex; justify-content: space-between; align-items: center; gap: 1rem; margin-bottom: 0.75rem; }
    .toolbar input {
      padding: 0.45rem 0.6rem; border: 1px solid var(--border); border-radius: 8px;
      font-size: 0.9rem; background: var(--bg); width: 16rem;
    }
    table { width: 100%; border-collapse: collapse; }
    /* Desktop: fixed shared column geometry WITHIN each table family
       (accounts across groups; symbols across groups) so columns line up;
       Account/Name absorb the slack; checkbox columns keep their .check-col
       width; 1900px cap stops the ultrawide stretch. */
    @media (min-width: 900px) {
      .accounts-table { table-layout: fixed; max-width: 1048px; } /* ACCOUNT ~528px (+10%) */
      .symbols-table { table-layout: fixed; max-width: 946px; }   /* NAME ~506px (+10%) */
      .accounts-table td:nth-child(2),
      .symbols-table td:nth-child(3) {
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      }
      .accounts-table th:nth-child(3) { width: 12rem; }  /* Type */
      .accounts-table th:nth-child(4) { width: 8rem; }   /* Source */
      .accounts-table th:nth-child(5) { width: 9rem; }   /* Balance */
      .symbols-table th:nth-child(2) { width: 7rem; }    /* Symbol */
      .symbols-table th:nth-child(4) { width: 9rem; }    /* Type */
      .symbols-table th:nth-child(5) { width: 8rem; }    /* Positions */
    }
    th, td { text-align: left; padding: 0.5rem 0.4rem; border-bottom: 1px solid var(--border); font-size: 0.9rem; }
    th { color: var(--muted); font-size: 0.72rem; text-transform: uppercase; }
    .right { text-align: right; }
    .check-col { width: 3.5rem; text-align: center; }
    .check-col input { width: 1rem; height: 1rem; accent-color: var(--accent); cursor: pointer; }
    .num { font-variant-numeric: tabular-nums; }
    .symbol { font-weight: 700; }
    .muted { color: var(--muted); }
    .small { font-size: 0.78rem; }
    .error { color: var(--danger); }
    tr.excluded td { opacity: 0.45; }
    button.ghost {
      padding: 0.35rem 0.8rem; border: 1px solid var(--accent); border-radius: 8px;
      background: none; color: var(--accent); cursor: pointer; font-size: 0.85rem;
    }
  `,
})
export class TrackingComponent {
  protected readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  private readonly notifications = inject(NotificationService);

  readonly accounts = signal<AccountView[]>([]);
  readonly accountBusyIds = signal<ReadonlySet<number>>(new Set());

  readonly daily = signal<DailySyncSettings | null>(null);
  readonly dailyBusy = signal(false);

  readonly retention = signal<RetentionSettings | null>(null);
  readonly retentionBusy = signal(false);
  readonly retentionDaysInput = signal('90');
  /** Sync payload log cutoff in days; '0' = keep everything (the default). */
  readonly payloadDaysInput = signal('0');
  readonly pruneBusy = signal(false);
  readonly pruneMessage = signal<string | null>(null);

  // ---- Finnhub live-quote key (global setting, Tracking page) ----
  readonly finnhub = signal<FinnhubSettings | null>(null);
  readonly finnhubKeyInput = signal('');
  readonly finnhubBusy = signal(false);
  readonly finnhubTestSymbol = signal('AAPL');
  readonly finnhubTestBusy = signal(false);
  readonly finnhubTest = signal<FinnhubTestResult | null>(null);

  readonly connections = signal<PlaidConnection[]>([]);
  readonly connectionBusyIds = signal<ReadonlySet<number>>(new Set());
  readonly unlinkBusyIds = signal<ReadonlySet<number>>(new Set());

  readonly items = signal<TrackingItem[]>([]);
  readonly filter = signal('');
  readonly loadError = signal<string | null>(null);
  readonly saveError = signal<string | null>(null);
  readonly busyIds = signal<ReadonlySet<number>>(new Set());

  readonly filtered = computed(() => {
    const f = this.filter().trim().toLowerCase();
    if (!f) return this.items();
    return this.items().filter((i) =>
      (i.symbol ?? '').toLowerCase().includes(f) || (i.name ?? '').toLowerCase().includes(f));
  });

  readonly trackedCount = computed(() => this.items().filter((i) => i.tracked).length);
  readonly visibleAccountCount = computed(() => this.accounts().filter((a) => a.visible).length);

  /** Accounts split into Investments vs. everything else (bank, credit, loan…). */
  readonly accountGroups = computed(() => {
    const inv = this.accounts().filter((a) => this.isInvestment(a));
    const other = this.accounts().filter((a) => !this.isInvestment(a));
    return [
      { name: 'Investments', items: inv },
      { name: 'Other accounts', items: other },
    ].filter((g) => g.items.length > 0);
  });

  /** Symbols split into Indices / Precious metals / held investments (respects the filter box). */
  readonly symbolGroups = computed(() => {
    const rows = this.filtered();
    return [
      { name: 'Indices & benchmarks', items: rows.filter((i) => i.index) },
      { name: 'Precious metals', items: rows.filter((i) => i.securityType === 'metal') },
      { name: 'Investments you hold', items: rows.filter((i) => !i.index && i.securityType !== 'metal') },
    ].filter((g) => g.items.length > 0);
  });

  private isInvestment(a: AccountView): boolean {
    return a.type === 'investment' || a.type === 'broker' || (a.subtype ?? '') === 'hsa';
  }

  constructor() {
    this.load();
    this.loadFinnhub();
  }

  loadFinnhub(): void {
    this.api.finnhubSettings().subscribe({
      next: (f) => this.finnhub.set(f),
      error: () => this.finnhub.set(null),
    });
  }

  saveFinnhub(): void {
    const key = this.finnhubKeyInput().trim();
    if (!key) return;
    this.finnhubBusy.set(true);
    this.api.updateFinnhubKey(key).subscribe({
      next: (f) => {
        this.finnhub.set(f);
        this.finnhubKeyInput.set('');
        this.finnhubBusy.set(false);
        // Prove it works right away
        this.runFinnhubTest();
      },
      error: () => this.finnhubBusy.set(false),
    });
  }

  clearFinnhub(): void {
    this.finnhubBusy.set(true);
    this.api.updateFinnhubKey('').subscribe({
      next: (f) => {
        this.finnhub.set(f);
        this.finnhubTest.set(null);
        this.finnhubBusy.set(false);
      },
      error: () => this.finnhubBusy.set(false),
    });
  }

  runFinnhubTest(): void {
    this.finnhubTestBusy.set(true);
    this.api.testFinnhub(this.finnhubTestSymbol().trim() || 'AAPL').subscribe({
      next: (t) => {
        this.finnhubTest.set(t);
        this.finnhubTestBusy.set(false);
      },
      error: () => {
        this.finnhubTest.set({ ok: false, message: 'Test request failed', symbol: '', price: null, changePct: null, latencyMs: null });
        this.finnhubTestBusy.set(false);
      },
    });
  }

  load(): void {
    this.api.tracking().subscribe({
      next: (list) => {
        this.items.set(list);
        this.loadError.set(null);
      },
      error: () => this.loadError.set('Could not load tracking settings — is the backend running?'),
    });
    this.api.accountsAll().subscribe({
      next: (list) => this.accounts.set(list),
      error: () => this.accounts.set([]),
    });
    this.api.dailySettings().subscribe({
      next: (s) => this.daily.set(s),
      error: () => this.daily.set(null),
    });
    this.api.retentionSettings().subscribe({
      next: (s) => {
        this.retention.set(s);
        if (s.retentionDays > 0) this.retentionDaysInput.set(String(s.retentionDays));
        this.payloadDaysInput.set(String(s.payloadDays ?? 0));
      },
      error: () => this.retention.set(null),
    });
    this.api.plaidConnections().subscribe({
      next: (list) => this.connections.set(list),
      error: () => this.connections.set([]),
    });
  }

  /** Unlink a Plaid connection — removes its accounts, transactions, positions. */
  async unlinkConnection(c: PlaidConnection): Promise<void> {
    const ok = await this.notifications.confirm(
      `Unlink "${c.label}"?\n\nThis permanently removes its accounts, transactions, positions and purchase lots from the app. ` +
      `Your bank data at the institution is untouched, and manual accounts, ledger books and price history are kept. ` +
      `You can re-link afterwards.`,
      { confirmLabel: 'Unlink', cancelLabel: 'Keep' });
    if (!ok) return;
    this.unlinkBusyIds.update((s) => new Set(s).add(c.id));
    this.api.deletePlaidConnection(c.id).subscribe({
      next: () => {
        this.unlinkBusyIds.update((s) => { const n = new Set(s); n.delete(c.id); return n; });
        this.notifications.success(`Unlinked "${c.label}"`);
        this.loadConnections();
      },
      error: () => {
        this.unlinkBusyIds.update((s) => { const n = new Set(s); n.delete(c.id); return n; });
        this.saveError.set(`Could not unlink "${c.label}".`);
      },
    });
  }

  private loadConnections(): void {
    this.api.plaidConnections().subscribe({
      next: (list) => this.connections.set(list),
      error: () => this.connections.set([]),
    });
  }

  /** Optimistic per-connection daily-sync toggle. */
  toggleConnection(c: PlaidConnection, dailySync: boolean): void {
    this.connections.update((list) => list.map((x) => (x.id === c.id ? { ...x, dailySync } : x)));
    this.connectionBusyIds.update((s) => new Set(s).add(c.id));
    this.saveError.set(null);
    this.api.setPlaidConnectionDailySync(c.id, dailySync).subscribe({
      next: () => this.connectionBusyIds.update((s) => { const n = new Set(s); n.delete(c.id); return n; }),
      error: () => {
        this.connections.update((list) => list.map((x) => (x.id === c.id ? { ...x, dailySync: !dailySync } : x)));
        this.connectionBusyIds.update((s) => { const n = new Set(s); n.delete(c.id); return n; });
        this.saveError.set(`Could not save the sync setting for ${c.label}.`);
      },
    });
  }

  /** Optimistic toggle for the daily automation switches. */
  toggleDaily(field: 'plaidSync' | 'marketData', value: boolean): void {
    const current = this.daily();
    if (!current) return;
    this.daily.set({ ...current, [field]: value });
    this.dailyBusy.set(true);
    this.saveError.set(null);
    this.api.updateDailySettings({ [field]: value }).subscribe({
      next: (s) => {
        this.daily.set(s);
        this.dailyBusy.set(false);
      },
      error: () => {
        this.daily.set(current);
        this.dailyBusy.set(false);
        this.saveError.set('Could not save the daily automation setting.');
      },
    });
  }

  retentionEnabled(): boolean {
    return (this.retention()?.retentionDays ?? 0) > 0;
  }

  toggleRetention(enabled: boolean): void {
    const days = enabled ? this.parseRetentionDays() : 0;
    this.retentionBusy.set(true);
    this.saveError.set(null);
    this.api.updateRetentionSettings(days).subscribe({
      next: (s) => {
        this.retention.set(s);
        this.retentionDaysInput.set(String(s.retentionDays || 90));
        this.retentionBusy.set(false);
      },
      error: () => {
        this.retentionBusy.set(false);
        this.saveError.set('Could not save the data retention setting.');
      },
    });
  }

  saveRetentionDays(): void {
    const days = this.parseRetentionDays();
    this.retentionDaysInput.set(String(days));
    if ((this.retention()?.retentionDays ?? 0) === days) return;
    this.retentionBusy.set(true);
    this.saveError.set(null);
    this.api.updateRetentionSettings(days).subscribe({
      next: (s) => {
        this.retention.set(s);
        this.retentionBusy.set(false);
      },
      error: () => {
        this.retentionBusy.set(false);
        this.saveError.set('Could not save the data retention setting.');
      },
    });
  }

  onRetentionDaysInput(event: Event): void {
    this.retentionDaysInput.set(String((event.target as HTMLInputElement).value));
  }

  onPayloadDaysInput(event: Event): void {
    this.payloadDaysInput.set(String((event.target as HTMLInputElement).value));
  }

  /** Save the payload-log cutoff (0 = keep everything). Sent alongside the
   *  current transaction setting; the backend leaves unspecified fields
   *  untouched. */
  savePayloadDays(): void {
    const raw = parseInt(this.payloadDaysInput(), 10);
    const days = Number.isNaN(raw) ? 0 : Math.min(3650, Math.max(0, raw));
    this.payloadDaysInput.set(String(days));
    if ((this.retention()?.payloadDays ?? 0) === days) return;
    this.pruneBusy.set(false);
    this.retentionBusy.set(true);
    this.saveError.set(null);
    this.api.updateRetentionSettings(this.retention()?.retentionDays ?? 0, days).subscribe({
      next: (s) => {
        this.retention.set(s);
        this.payloadDaysInput.set(String(s.payloadDays ?? 0));
        this.retentionBusy.set(false);
      },
      error: () => {
        this.retentionBusy.set(false);
        this.saveError.set('Could not save the payload log retention setting.');
      },
    });
  }

  private parseRetentionDays(): number {
    const n = parseInt(this.retentionDaysInput(), 10);
    if (Number.isNaN(n)) return 90;
    return Math.min(3650, Math.max(1, n));
  }

  runPruneNow(): void {
    this.pruneBusy.set(true);
    this.pruneMessage.set(null);
    this.api.runRetentionPrune().subscribe({
      next: (r) => {
        this.pruneBusy.set(false);
        this.pruneMessage.set(
          `${r.transactionsDeleted} transaction(s), ${r.payloadsDeleted} payload log(s) removed.`);
      },
      error: () => {
        this.pruneBusy.set(false);
        this.pruneMessage.set('Cleanup failed — is the backend running?');
      },
    });
  }

  accountName(a: AccountView): string {
    return a.nickname || a.officialName || a.name || 'Account #' + a.id;
  }

  money(value: number | null | undefined): string {
    if (value === null || value === undefined) return '—';
    return value.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
  }

  /** Optimistic show/hide toggle; reverts if the server rejects it. */
  toggleAccount(a: AccountView, visible: boolean): void {
    this.accounts.update((list) => list.map((x) => (x.id === a.id ? { ...x, visible } : x)));
    this.accountBusyIds.update((s) => new Set(s).add(a.id));
    this.saveError.set(null);
    this.api.setAccountVisible(a.id, visible).subscribe({
      next: () => {
        this.accountBusyIds.update((s) => { const n = new Set(s); n.delete(a.id); return n; });
        this.notifications.info(visible
          ? `${this.accountName(a)} is visible on the dashboard & in totals`
          : `${this.accountName(a)} hidden from dashboard & totals (data kept)`);
      },
      error: () => {
        this.accounts.update((list) => list.map((x) => (x.id === a.id ? { ...x, visible: !visible } : x)));
        this.accountBusyIds.update((s) => { const n = new Set(s); n.delete(a.id); return n; });
        this.saveError.set(`Could not save the visibility for ${this.accountName(a)}.`);
      },
    });
  }

  /** Optimistic toggle; reverts if the server rejects the change. */
  toggle(item: TrackingItem, checked: boolean): void {
    this.applyLocal(item.id, checked);
    this.markBusy(item.id, true);
    this.saveError.set(null);
    this.api.setTracked(item.id, checked).subscribe({
      next: () => this.markBusy(item.id, false),
      error: () => {
        this.applyLocal(item.id, !checked);
        this.markBusy(item.id, false);
        this.saveError.set(`Could not save the setting for ${item.symbol}.`);
      },
    });
  }

  private applyLocal(id: number, tracked: boolean): void {
    this.items.update((list) => list.map((i) => (i.id === id ? { ...i, tracked } : i)));
  }

  private markBusy(id: number, busy: boolean): void {
    this.busyIds.update((set) => {
      const next = new Set(set);
      if (busy) next.add(id);
      else next.delete(id);
      return next;
    });
  }
}