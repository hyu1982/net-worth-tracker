import { Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { Observable } from 'rxjs';
import { ApiService } from '../../core/api.service';
import { AppTopbarComponent } from '../../core/topbar.component';
import { NotificationService } from '../../core/notification.service';
import { PlaidLinkService } from '../../core/plaid-link.service';
import {
  PlaidConnection,
  PlaidReplayResult,
  PlaidRetryResult,
  SyncLogDetail,
  SyncLogSummary,
  SyncResult,
} from '../../core/models';

/** Per-row outcome of a manual per-connection sync. */
interface RowResult {
  ok: boolean;
  text: string;
}

@Component({
  selector: 'app-plaid',
  imports: [AppTopbarComponent, CommonModule, RouterLink],
  template: `
    <app-topbar />

    <main>
      <div class="head">
        <h1>Plaid Sync</h1>
        <div class="head-actions">
          <button class="ghost" (click)="load()" [disabled]="loading()">Refresh</button>
          <button class="ghost" (click)="syncAll()" [disabled]="syncBusy()">
            {{ syncBusy() ? 'Syncing…' : '⟳ Sync all' }}
          </button>
          <button class="ghost" (click)="syncInvestmentsOnly()" [disabled]="syncBusy()">
            Sync investments
          </button>
          <button class="ghost" (click)="linkAccounts()" [disabled]="linkBusy()">
            {{ linkBusy() ? 'Opening…' : '+ Link accounts' }}
          </button>
        </div>
      </div>
      <p class="muted note">
        Sync each connection individually instead of hitting everything at once, and reprocess
        failed Plaid responses straight from the payload log — exactly as if fresh updates had
        arrived from Plaid (the same processing a webhook would trigger).
        <strong>⟳ Sync all</strong> hits every connection at once; <strong>Sync investments</strong>
        refreshes investment/HSA balances and holdings only (banks untouched). The nightly
        daily-sync job runs at 5:00 PM ET on weekdays (Robinhood connections at 4:05 PM ET,
        right after the close — their feed switches to extended-hours prices after the bell).
      </p>

      @if (syncMessage(); as msg) {
        <p class="retry-result" [class.ok]="msg.ok" [class.bad]="!msg.ok">{{ msg.text }}</p>
      }

      <section class="card">
        <div class="section-head">
          <h2>Connections</h2>
          <span class="muted small">Sync = transactions + balances + holdings for this connection only</span>
        </div>
        @for (c of connections(); track c.id) {
          <div class="conn-row">
            <div class="conn-info">
              @if (editingId() === c.id) {
                <input
                  class="nick-input"
                  type="text"
                  maxlength="60"
                  placeholder="Nickname (blank = institution name)"
                  [value]="editValue()"
                  (input)="editValue.set($any($event.target).value)"
                  (keyup.enter)="saveNickname(c)"
                  (keyup.escape)="editingId.set(null)"
                />
                <button class="icon-rerun" title="Save nickname" [disabled]="nickBusy()" (click)="saveNickname(c)">✓</button>
                <button class="icon-rerun" title="Cancel" (click)="editingId.set(null)">✕</button>
              } @else {
                <span class="conn-label">{{ c.label }}</span>
                <button class="icon-rerun" title="Rename this connection (nickname)"
                        (click)="startRename(c)">✎</button>
              }
              <span class="muted small mono">…{{ shortTail(c.itemId) }}</span>
              @if (c.dailySync) { <span class="pill">daily sync</span> }
              @if (c.consentExpiration; as exp) {
                @if (consentDays(exp) < 0) {
                  <span class="pill consent-danger" title="Plaid access has expired — re-link this connection">⚠ expired</span>
                } @else if (consentDays(exp) < 30) {
                  <span class="pill consent-danger" [title]="'Plaid access expires ' + expDate(exp) + ' — re-link before then'">
                    ⏳ {{ expDate(exp) }} · {{ consentDays(exp) }}d
                  </span>
                } @else if (consentDays(exp) < 90) {
                  <span class="pill" [title]="'Plaid access expires ' + expDate(exp) + ' — re-link before then'">
                    ⏳ {{ expDate(exp) }} · {{ consentDays(exp) }}d
                  </span>
                } @else {
                  <span class="consent-far" [title]="'Plaid access expires ' + expDate(exp)">
                    ⏳ {{ expDate(exp) }}
                  </span>
                }
              } @else {
                <span class="consent-far" title="Plaid reports no expiration for this connection">no expiry</span>
              }
            </div>
            <button class="ghost sync-btn" [disabled]="busyIds().has(c.id)" (click)="syncConnection(c)">
              {{ busyIds().has(c.id) ? 'Syncing…' : '⟳ Sync' }}
            </button>
            @if (results()[c.id]; as r) {
              <span class="row-result" [class.ok]="r.ok" [class.bad]="!r.ok">{{ r.text }}</span>
            }
          </div>
        }
        @if (!connections().length && !loadError()) {
          <p class="muted small">No Plaid connections linked yet — use “+ Link accounts” to add one.</p>
        }
        @if (loadError()) { <p class="error">{{ loadError() }}</p> }
      </section>

      <section class="card">
        <div class="section-head">
          <h2>Payload log</h2>
          <div class="head-actions">
            <button class="ghost" [disabled]="replayBusy()" (click)="replayAll()">
              {{ replayBusy() ? 'Replaying…' : '⟳ Replay all payloads' }}
            </button>
            <button class="ghost" [disabled]="retryBusy() || !failedCount()" (click)="retryFailed()">
              {{ retryBusy() ? 'Retrying…' : '⟳ Retry failed (live)' }}
            </button>
          </div>
        </div>
        <p class="muted small" style="margin: 0 0 0.5rem">
          Stored Plaid responses for your connections — <strong>last 72 hours only</strong>;
          older entries live on the <a routerLink="/sync-logs">Sync Logs</a> page.
          <strong>Click a row to inspect the raw payload</strong>. <strong>⟳ (per row)</strong>
          re-applies one stored response and <strong>Replay all</strong> re-applies every stored
          response through the same pipeline a sync uses — both are idempotent and fully offline
          (zero Plaid calls), so nothing can duplicate. <strong>Retry failed (live)</strong> is
          different: it re-syncs affected connections from Plaid itself.
        </p>
        @if (replayMessage(); as msg) {
          <p class="retry-result" [class.ok]="msg.ok" [class.bad]="!msg.ok">{{ msg.text }}</p>
        }
        @if (retryMessage(); as msg) {
          <p class="retry-result" [class.ok]="msg.ok" [class.bad]="!msg.ok">{{ msg.text }}</p>
        }
        <table>
          <thead>
            <tr>
              <th>When</th>
              <th>Endpoint</th>
              <th>Connection</th>
              <th>Status</th>
              <th class="right">Size</th>
              <th>Error</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            @for (l of payloadLogs(); track l.id) {
              <tr class="clickable" (click)="toggleLog(l)">
                <td class="nowrap">{{ time(l.createdAt) }}</td>
                <td class="mono">{{ l.endpoint }}</td>
                <td class="muted mono">{{ connectionShort(l.itemId) }}</td>
                <td>
                  <span class="badge" [class.ok]="l.httpStatus === 'OK'" [class.bad]="l.httpStatus !== 'OK'">
                    {{ l.httpStatus }}
                  </span>
                </td>
                <td class="right num">{{ kb(l.bodySize) }}</td>
                <td class="muted err">{{ l.errorMessage || '' }}</td>
                <td class="right nowrap">
                  @if (l.httpStatus === 'OK') {
                    <button class="icon-rerun" title="Re-run this payload (idempotent, offline)"
                            [disabled]="rerunBusyIds().has(l.id)" (click)="replayOne(l, $event)">
                      {{ rerunBusyIds().has(l.id) ? '…' : '⟳' }}
                    </button>
                  }
                </td>
              </tr>
              @if (openLogId() === l.id) {
                <tr class="detail-row">
                  <td colspan="7">
                    @if (logDetailLoading()) {
                      <span class="muted small">Loading payload…</span>
                    } @else if (logDetail(); as d) {
                      @if (d.errorMessage) { <p class="error small" style="margin: 0.2rem 0">{{ d.errorMessage }}</p> }
                      <pre>{{ pretty(d.responseBody) }}</pre>
                    }
                  </td>
                </tr>
              }
            }
          </tbody>
        </table>
        @if (!payloadLogs().length) {
          <p class="muted small">No payloads stored yet — run a sync first.</p>
        }
      </section>
    </main>
  `,
  styles: `
    :host { display: block; padding: 1rem 1.5rem 3rem; }
    .head { display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap; }
    .head-actions { display: flex; gap: 0.5rem; }
    h1 { font-size: 1.3rem; margin: 0; }
    .note { font-size: 0.85rem; margin: 0.4rem 0 1.25rem; max-width: 46rem; }
    .card {
      background: var(--surface); border-radius: 12px; padding: 1rem 1.25rem 1.25rem;
      box-shadow: 0 2px 12px rgb(0 0 0 / 0.06); margin-bottom: 1.25rem;
    }
    .section-head {
      display: flex; justify-content: space-between; align-items: center;
      gap: 1rem; flex-wrap: wrap; margin-bottom: 0.6rem;
    }
    h2 { font-size: 1rem; margin: 0; }
    .conn-row {
      display: flex; align-items: center; gap: 0.75rem; flex-wrap: wrap;
      padding: 0.5rem 0; border-bottom: 1px solid var(--border); font-size: 0.9rem;
    }
    .conn-row:last-of-type { border-bottom: none; }
    .conn-info { display: flex; align-items: center; gap: 0.6rem; flex-wrap: wrap; min-width: 14rem; }
    .conn-label { font-weight: 700; }
    .nick-input {
      border: 1px solid var(--border); border-radius: 8px; padding: 0.25rem 0.5rem;
      font-size: 0.88rem; min-width: 13rem; background: var(--bg); color: inherit;
    }
    .nick-input:focus { outline: none; border-color: var(--accent); }
    .pill {
      font-size: 0.7rem; border-radius: 999px; padding: 0.1rem 0.5rem; font-weight: 600;
      background: rgb(var(--accent-rgb, 30 107 58) / 0.12); color: var(--accent);
    }
    .sync-btn { margin-left: auto; white-space: nowrap; }
    /* Consent-expiration badges — theme-safe: danger token for <30d, accent
       pill for <90d, plain muted text when far out or absent. */
    .consent-danger { background: rgb(239 68 68 / 0.12); color: var(--danger); white-space: nowrap; font-variant-numeric: tabular-nums; }
    .consent-far { font-size: 0.72rem; color: var(--muted); white-space: nowrap; font-variant-numeric: tabular-nums; }
    .row-result { font-size: 0.8rem; max-width: 100%; }
    .row-result.ok { color: var(--accent); }
    .row-result.bad { color: var(--danger); }
    .retry-result { font-size: 0.85rem; margin: 0 0 0.6rem; }
    .retry-result.ok { color: var(--accent); }
    .retry-result.bad { color: var(--danger); }
    table { width: 100%; border-collapse: collapse; }
    th, td { text-align: left; padding: 0.5rem 0.4rem; border-bottom: 1px solid var(--border); font-size: 0.88rem; }
    th { color: var(--muted); font-size: 0.72rem; text-transform: uppercase; }
    .right { text-align: right; }
    .nowrap { white-space: nowrap; }
    .mono { font-family: Consolas, monospace; font-size: 0.82rem; }
    .muted { color: var(--muted); }
    .small { font-size: 0.78rem; }
    .error { color: var(--danger); }
    .err { max-width: 320px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.78rem; }
    .badge { font-size: 0.72rem; border-radius: 999px; padding: 0.12rem 0.55rem; font-weight: 600; }
    .badge.bad { background: #fee2e2; color: #991b1b; }
    .badge.ok { background: #dcfce7; color: #166534; }
    .num { font-variant-numeric: tabular-nums; }
    tr.clickable { cursor: pointer; }
    tr.clickable:hover td { background: rgb(var(--accent-rgb) / 0.06); }
    .detail-row td { background: var(--bg); padding: 0.4rem 0.6rem 0.8rem; }
    .detail-row pre {
      background: #0f172a; color: #e2e8f0; border-radius: 8px; padding: 0.8rem 1rem;
      font-size: 0.75rem; overflow: auto; max-height: 420px; white-space: pre-wrap; word-break: break-all;
      margin: 0;
    }
    .icon-rerun {
      background: none; border: 1px solid var(--border); border-radius: 8px; cursor: pointer;
      color: var(--accent); font-size: 0.85rem; padding: 0.15rem 0.5rem;
    }
    .icon-rerun:hover { border-color: var(--accent); }
    .icon-rerun:disabled { opacity: 0.5; cursor: default; }
    button.ghost {
      padding: 0.35rem 0.8rem; border: 1px solid var(--accent); border-radius: 8px;
      background: none; color: var(--accent); cursor: pointer; font-size: 0.85rem;
    }
    button.ghost:disabled { opacity: 0.5; cursor: default; }
  `,
})
export class PlaidComponent {
  private readonly api = inject(ApiService);
  private readonly notifications = inject(NotificationService);
  private readonly plaidLink = inject(PlaidLinkService);

  readonly connections = signal<PlaidConnection[]>([]);
  readonly busyIds = signal<ReadonlySet<number>>(new Set());
  readonly results = signal<Record<number, RowResult>>({});
  readonly payloadLogs = signal<SyncLogSummary[]>([]);
  readonly failedCount = computed(() => this.payloadLogs().filter((l) => l.httpStatus !== 'OK').length);
  readonly openLogId = signal<number | null>(null);
  readonly logDetail = signal<SyncLogDetail | null>(null);
  readonly logDetailLoading = signal(false);
  readonly rerunBusyIds = signal<ReadonlySet<number>>(new Set());
  readonly replayBusy = signal(false);
  readonly replayMessage = signal<{ ok: boolean; text: string } | null>(null);
  readonly retryBusy = signal(false);
  readonly retryMessage = signal<{ ok: boolean; text: string } | null>(null);
  readonly linkBusy = signal(false);
  readonly loading = signal(false);
  readonly loadError = signal<string | null>(null);
  readonly syncBusy = signal(false);
  readonly syncMessage = signal<{ ok: boolean; text: string } | null>(null);
  readonly editingId = signal<number | null>(null);
  readonly editValue = signal('');
  readonly nickBusy = signal(false);

  constructor() {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.loadError.set(null);
    this.api.plaidConnections().subscribe({
      next: (list) => {
        this.connections.set(list);
        this.loading.set(false);
      },
      error: () => {
        this.connections.set([]);
        this.loading.set(false);
        this.loadError.set('Could not load connections — is the backend running?');
      },
    });
    this.api.plaidPayloadLogs(100).subscribe({
      next: (list) => this.payloadLogs.set(list),
      error: () => this.payloadLogs.set([]),
    });
  }

  /** Full sync of every connection (moved here from the dashboard). */
  syncAll(): void {
    this.runPlaidSync(this.api.sync(), 'Sync');
  }

  /** Investments-only sync: balances + holdings; bank accounts untouched. */
  syncInvestmentsOnly(): void {
    this.runPlaidSync(this.api.syncInvestments(), 'Investment sync');
  }

  private runPlaidSync(req: Observable<SyncResult>, label: string): void {
    this.syncBusy.set(true);
    this.syncMessage.set(null);
    req.subscribe({
      next: (r) => {
        this.syncBusy.set(false);
        const errors = r.errors ?? [];
        const base = `${label}: +${r.added} new, ~${r.modified} modified, −${r.removed} removed, ` +
          `${r.accountsUpdated} account${r.accountsUpdated === 1 ? '' : 's'} updated`;
        this.syncMessage.set({
          ok: errors.length === 0,
          text: errors.length ? `${base} — ⚠ ${errors.join(' | ')}` : base,
        });
        this.load(); // refresh the payload log and connection rows
      },
      error: (err) => {
        this.syncBusy.set(false);
        const msg = err?.error?.message;
        this.syncMessage.set({ ok: false, text: msg ? String(msg) : `${label} failed — is the backend running?` });
      },
    });
  }

  /** Start inline renaming of a connection — the nickname replaces the long label. */
  startRename(c: PlaidConnection): void {
    this.editingId.set(c.id);
    this.editValue.set(c.nickname ?? '');
  }

  /** Save the nickname (blank clears it); the returned view updates the row in place. */
  saveNickname(c: PlaidConnection): void {
    if (this.nickBusy()) return;
    this.nickBusy.set(true);
    this.api.setPlaidConnectionNickname(c.id, this.editValue().trim()).subscribe({
      next: (v) => {
        this.connections.update((list) =>
          list.map((x) => (x.id === v.id ? { ...x, label: v.label, nickname: v.nickname } : x)));
        this.nickBusy.set(false);
        this.editingId.set(null);
      },
      error: (err) => {
        this.nickBusy.set(false);
        const msg = err?.error?.message;
        this.results.update((r) => ({
          ...r,
          [c.id]: { ok: false, text: msg ? String(msg) : 'Rename failed.' },
        }));
      },
    });
  }

  /** Click a log row: expand/collapse the raw stored payload beneath it. */
  toggleLog(l: SyncLogSummary): void {
    if (this.openLogId() === l.id) {
      this.openLogId.set(null);
      this.logDetail.set(null);
      return;
    }
    this.openLogId.set(l.id);
    this.logDetail.set(null);
    this.logDetailLoading.set(true);
    this.api.plaidPayloadLog(l.id).subscribe({
      next: (d) => {
        this.logDetail.set(d);
        this.logDetailLoading.set(false);
      },
      error: () => this.logDetailLoading.set(false),
    });
  }

  /** Idempotent offline re-run of ONE stored payload (per-row ⟳). */
  replayOne(l: SyncLogSummary, event: Event): void {
    event.stopPropagation();
    this.rerunBusyIds.update((s) => new Set(s).add(l.id));
    this.replayMessage.set(null);
    this.api.replayPayload(l.id).subscribe({
      next: (r) => {
        this.rerunBusyIds.update((s) => this.without(s, l.id));
        this.replayMessage.set({ ok: true, text: `Re-ran #${l.id} ${l.endpoint}: ${this.describeReplay(r)}` });
      },
      error: (err) => {
        this.rerunBusyIds.update((s) => this.without(s, l.id));
        const msg = err?.error?.message;
        this.replayMessage.set({ ok: false, text: msg ? String(msg) : 'Re-run failed.' });
      },
    });
  }

  /** Idempotent offline replay of EVERY stored payload. */
  replayAll(): void {
    this.replayBusy.set(true);
    this.replayMessage.set(null);
    this.api.replayAllPayloads().subscribe({
      next: (r) => {
        this.replayBusy.set(false);
        this.replayMessage.set({
          ok: !r.errors.length,
          text: `Replay: scanned ${r.entriesScanned}, applied ${r.entriesApplied} — ${this.describeReplay(r)}`,
        });
        this.notifications.success('Payload replay complete (idempotent, offline)');
      },
      error: (err) => {
        this.replayBusy.set(false);
        const msg = err?.error?.message;
        this.replayMessage.set({ ok: false, text: msg ? String(msg) : 'Replay failed — is the backend running?' });
      },
    });
  }

  private describeReplay(r: PlaidReplayResult): string {
    const base =
      `+${r.transactionsAdded} txns, ~${r.transactionsModified} modified, −${r.transactionsRemoved} removed, ` +
      `${r.accountsUpserted} accounts, ${r.holdingsApplied} holdings`;
    return r.errors.length ? `${base} — ⚠ ${r.errors.join(' | ')}` : base;
  }

  pretty(body: string | null): string {
    if (!body) return '(no stored body)';
    try {
      return JSON.stringify(JSON.parse(body), null, 2);
    } catch {
      return body;
    }
  }

  kb(n: number): string {
    return n >= 1024 ? (n / 1024).toFixed(1) + ' KB' : n + ' B';
  }

  /** Full sync for a single connection — result shown inline on its row. */
  syncConnection(c: PlaidConnection): void {
    this.busyIds.update((s) => new Set(s).add(c.id));
    this.results.update((r) => ({ ...r, [c.id]: undefined as unknown as RowResult }));
    this.api.syncPlaidConnection(c.id).subscribe({
      next: (res) => {
        this.busyIds.update((s) => this.without(s, c.id));
        this.results.update((r) => ({ ...r, [c.id]: { ok: !res.errors?.length, text: this.describe(res) } }));
      },
      error: () => {
        this.busyIds.update((s) => this.without(s, c.id));
        this.results.update((r) => ({
          ...r,
          [c.id]: { ok: false, text: `Sync failed for "${c.label}" — see Sync Logs for the raw response.` },
        }));
      },
    });
  }

  /** Re-run syncs for every connection with failed payload-log entries. */
  retryFailed(): void {
    this.retryBusy.set(true);
    this.retryMessage.set(null);
    this.api.retryPlaidFailed().subscribe({
      next: (res: PlaidRetryResult) => {
        this.retryBusy.set(false);
        if (!res.itemsRetried) {
          this.retryMessage.set({
            ok: true,
            text: 'Nothing to retry — no failed responses matched one of your connections.',
          });
        } else {
          const names = res.items.join(', ');
          this.retryMessage.set({
            ok: !res.errors.length,
            text:
              `Retried ${res.itemsRetried} connection${res.itemsRetried === 1 ? '' : 's'} (${names}): ` +
              `+${res.added} new, ~${res.modified} updated, −${res.removed} removed, ` +
              `${res.accountsUpdated} account${res.accountsUpdated === 1 ? '' : 's'} balance-refreshed` +
              (res.errors.length ? ` — ⚠ ${res.errors.join(' | ')}` : ''),
          });
          if (res.errors.length) {
            this.notifications.info(`Retry finished with issues on ${res.itemsRetried} connection(s) — see details.`);
          }
        }
        this.load();
      },
      error: () => {
        this.retryBusy.set(false);
        this.retryMessage.set({ ok: false, text: 'Retry failed — is the backend running?' });
      },
    });
  }

  async linkAccounts(): Promise<void> {
    this.linkBusy.set(true);
    try {
      await this.plaidLink.openLink();
      this.notifications.success('Connection linked and synced');
      this.load();
    } catch {
      // User closed the popup or Link failed — nothing to report
    } finally {
      this.linkBusy.set(false);
    }
  }

  private describe(res: SyncResult): string {
    const base =
      `+${res.added} new, ~${res.modified} updated, −${res.removed} removed, ` +
      `${res.accountsUpdated} account${res.accountsUpdated === 1 ? '' : 's'} balance-refreshed`;
    return res.errors?.length ? `${base} — ⚠ ${res.errors.join(' | ')}` : base;
  }

  private without(set: ReadonlySet<number>, id: number): ReadonlySet<number> {
    const n = new Set(set);
    n.delete(id);
    return n;
  }

  /** Map a Plaid item id to a connection label when we know it. */
  connectionShort(itemId: string | null): string {
    if (!itemId) return '—';
    const match = this.connections().find((c) => c.itemId === itemId);
    return match ? match.label : '…' + this.shortTail(itemId);
  }

  shortTail(itemId: string): string {
    return itemId.length > 4 ? itemId.slice(-4) : itemId;
  }

  /** Days until Plaid consent expires (negative = already expired). */
  consentDays(iso: string): number {
    return Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000);
  }

  expDate(iso: string): string {
    return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }

  time(iso: string): string {
    return new Date(iso).toLocaleString('en-US', {
      month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
    });
  }
}