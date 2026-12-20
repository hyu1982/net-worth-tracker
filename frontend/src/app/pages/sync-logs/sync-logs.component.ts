import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLinkActive } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { AppTopbarComponent } from '../../core/topbar.component';
import { AuthService } from '../../core/auth.service';
import { PlaidConnection, SyncLogDetail, SyncLogSummary } from '../../core/models';

@Component({
  selector: 'app-sync-logs',
  imports: [AppTopbarComponent, CommonModule, FormsModule],
  template: `
    <app-topbar />

    <main>
      <div class="head">
        <h1>Sync Payload Logs</h1>
        <button class="ghost" (click)="load()">Refresh</button>
      </div>
      <p class="muted note">
        The full archive of Plaid responses (transactions, balances, holdings) — the Plaid Sync
        page only shows the last 72 hours, everything older lives here. Click a row to inspect
        the raw payload. Secrets are never logged; payloads are kept for 30 days.
      </p>

      <div class="filters">
        <label>Connection
          <select [ngModel]="filterItem()" (ngModelChange)="onFilterItemChange($event)">
            <option value="">All connections</option>
            @for (c of connections(); track c.id) {
              <option [value]="c.itemId">{{ c.label }}</option>
            }
          </select>
        </label>
        <label>From
          <input type="date" [ngModel]="filterFrom()" (ngModelChange)="onFilterDateChange('from', $event)" />
        </label>
        <label>To
          <input type="date" [ngModel]="filterTo()" (ngModelChange)="onFilterDateChange('to', $event)" />
        </label>
        @if (filterFrom() || filterTo() || filterItem()) {
          <button class="ghost" (click)="clearFilters()">Clear filters</button>
        }
        <span class="muted small count">{{ logs().length }} entr{{ logs().length === 1 ? 'y' : 'ies' }}</span>
      </div>

      @if (loadError()) {
        <p class="error">{{ loadError() }}</p>
      }

      <section class="table-card">
        <table>
          <thead>
            <tr>
              <th>When</th>
              <th>Endpoint</th>
              <th>Item</th>
              <th>Status</th>
              <th class="right">Size</th>
              <th>Error</th>
            </tr>
          </thead>
          <tbody>
            @for (log of logs(); track log.id) {
              <tr class="clickable" (click)="open(log)">
                <td class="nowrap">{{ time(log.createdAt) }}</td>
                <td class="mono">{{ log.endpoint }}</td>
                <td class="muted" [title]="log.itemId || ''">{{ institutionLabel(log.itemId) }}</td>
                <td>
                  <span class="badge" [class.ok]="log.httpStatus === 'OK'" [class.bad]="log.httpStatus !== 'OK'">
                    {{ log.httpStatus }}
                  </span>
                </td>
                <td class="right num">{{ kb(log.bodySize) }}</td>
                <td class="muted err">{{ log.errorMessage || '' }}</td>
              </tr>
            }
          </tbody>
        </table>
        @if (!logs().length && !loadError()) {
          <p class="muted">No payloads logged yet — run a Sync first.</p>
        }
      </section>

      @if (selected()) {
        <section class="detail-card">
          <div class="detail-head">
            <h2>
              Payload #{{ selected()!.id }} — {{ selected()!.endpoint }}
              <span class="badge" [class.ok]="selected()!.httpStatus === 'OK'" [class.bad]="selected()!.httpStatus !== 'OK'">
                {{ selected()!.httpStatus }}
              </span>
            </h2>
            <button class="ghost" (click)="selected.set(null)">Close</button>
          </div>
          @if (selected()!.errorMessage) {
            <p class="error">{{ selected()!.errorMessage }}</p>
          }
          <pre>{{ pretty(selected()!.responseBody) }}</pre>
        </section>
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
    .head { display: flex; justify-content: space-between; align-items: center; }
    h1 { font-size: 1.3rem; margin: 0; }
    .note { font-size: 0.82rem; margin: 0.4rem 0 1.2rem; }
    .table-card, .detail-card {
      background: var(--surface); border-radius: 12px; padding: 0.75rem 1.25rem 1rem;
      box-shadow: 0 2px 12px rgb(0 0 0 / 0.06); margin-bottom: 1.5rem;
    }
    table { width: 100%; border-collapse: collapse; }
    th, td { text-align: left; padding: 0.5rem 0.4rem; border-bottom: 1px solid var(--border); font-size: 0.88rem; }
    th { color: var(--muted); font-size: 0.72rem; text-transform: uppercase; }
    tr.clickable { cursor: pointer; }
    tr.clickable:hover td { background: rgb(var(--accent-rgb) / 0.06); }
    .right { text-align: right; }
    .num { font-variant-numeric: tabular-nums; }
    .nowrap { white-space: nowrap; }
    .mono { font-family: Consolas, monospace; font-size: 0.82rem; }
    .muted { color: var(--muted); }
    .err { max-width: 260px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.78rem; }
    .badge {
      font-size: 0.72rem; border-radius: 999px; padding: 0.12rem 0.55rem; font-weight: 600;
    }
    .badge.ok { background: #dcfce7; color: #166534; }
    .badge.bad { background: #fee2e2; color: #991b1b; }
    .detail-head { display: flex; justify-content: space-between; align-items: center; }
    .detail-head h2 { font-size: 0.95rem; margin: 0.4rem 0; }
    pre {
      background: #0f172a; color: #e2e8f0; border-radius: 8px; padding: 1rem;
      font-size: 0.78rem; overflow: auto; max-height: 480px; white-space: pre-wrap; word-break: break-all;
    }
    .error { color: var(--danger); font-size: 0.85rem; }
    .filters {
      display: flex; gap: 0.75rem; align-items: end; flex-wrap: wrap; margin-bottom: 0.9rem;
    }
    .filters label {
      display: flex; flex-direction: column; gap: 0.25rem;
      font-size: 0.75rem; color: var(--muted); text-transform: uppercase; letter-spacing: 0.03em;
    }
    .filters select, .filters input {
      padding: 0.4rem 0.55rem; border: 1px solid var(--border); border-radius: 8px;
      font-size: 0.85rem; background: var(--bg); color: var(--text);
    }
    .filters .count { margin-left: auto; align-self: center; }
    button.ghost {
      padding: 0.35rem 0.8rem; border: 1px solid var(--accent); border-radius: 8px;
      background: none; color: var(--accent); cursor: pointer; font-size: 0.85rem;
    }
  `,
})
export class SyncLogsComponent {
  protected readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);

  readonly logs = signal<SyncLogSummary[]>([]);
  readonly selected = signal<SyncLogDetail | null>(null);
  readonly loadError = signal<string | null>(null);

  /** Troubleshooting filters: connection (itemId), inclusive date range. */
  readonly connections = signal<PlaidConnection[]>([]);
  readonly filterItem = signal('');
  readonly filterFrom = signal('');
  readonly filterTo = signal('');

  constructor() {
    this.api.plaidConnections().subscribe({
      next: (list) => this.connections.set(list),
      error: () => this.connections.set([]),
    });
    this.load();
  }

  load(): void {
    this.api.syncLogs(500, {
      from: this.filterFrom() || undefined,
      to: this.filterTo() || undefined,
      itemId: this.filterItem() || undefined,
    }).subscribe({
      next: (list) => {
        this.logs.set(list);
        this.loadError.set(null);
      },
      error: () => this.loadError.set('Could not load sync logs.'),
    });
  }

  onFilterItemChange(value: string): void {
    this.filterItem.set(value ?? '');
    this.load();
  }

  onFilterDateChange(which: 'from' | 'to', value: string): void {
    if (which === 'from') this.filterFrom.set(value ?? '');
    else this.filterTo.set(value ?? '');
    this.load();
  }

  clearFilters(): void {
    this.filterItem.set('');
    this.filterFrom.set('');
    this.filterTo.set('');
    this.load();
  }

  /** Connection nickname/label when known, else the trimmed item id. */
  institutionLabel(itemId: string | null): string {
    if (!itemId) return '—';
    const c = this.connections().find((c) => c.itemId === itemId);
    return c ? c.label : itemId.slice(0, 10) + '…';
  }

  open(log: SyncLogSummary): void {
    this.api.syncLog(log.id).subscribe({
      next: (detail) => this.selected.set(detail),
      error: () => this.loadError.set('Could not load payload.'),
    });
  }

  time(iso: string): string {
    return new Date(iso).toLocaleString('en-US', {
      month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
  }

  kb(size: number): string {
    return size >= 1024 ? (size / 1024).toFixed(1) + ' KB' : size + ' B';
  }

  pretty(body: string | null): string {
    if (!body) return '(no response body stored)';
    try {
      return JSON.stringify(JSON.parse(body), null, 2);
    } catch {
      return body;
    }
  }
}