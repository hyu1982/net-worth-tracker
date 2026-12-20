import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLinkActive } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { AppTopbarComponent } from '../../core/topbar.component';
import { AuthService } from '../../core/auth.service';
import { FidelityImportResult, ImportSummary } from '../../core/models';

@Component({
  selector: 'app-import',
  imports: [AppTopbarComponent, CommonModule, FormsModule],
  template: `
    <app-topbar />

    <main>
      <h1>Import Data</h1>
      <p class="muted note">
        For brokerage accounts that cannot connect via Plaid. Files are parsed server-side and
        re-imports are safe — existing accounts, holdings, and price points are updated, not duplicated.
      </p>

      <section class="card">
        <h2>HSBC / Manual Brokerage</h2>
        <p class="muted">
          Upload the HSBC "Holdings" export (.xlsx). The "History" export is optional and adds
          dividends &amp; trades. Creates/updates the manual <strong>HSBC Brokerage</strong> account.
        </p>
        <div class="file-row">
          <label>
            Holdings file (required)
            <input type="file" accept=".xlsx,.xls" (change)="holdingsPicked($event)" />
          </label>
          <label>
            History file (optional)
            <input type="file" accept=".xlsx,.xls" (change)="historyPicked($event)" />
          </label>
        </div>
        <button (click)="runHsbc()" [disabled]="busy() || !holdingsFile()">
          {{ busy() ? 'Importing…' : 'Import HSBC files' }}
        </button>
        @if (hsbcResult()) {
          <p class="result ok">
            ✓ {{ hsbcResult()!.account }}: {{ hsbcResult()!.holdings }} holdings,
            {{ hsbcResult()!.activities }} activities, {{ hsbcResult()!.pricePoints }} price points
            ({{ hsbcResult()!.securitiesCreated }} new securities)
          </p>
        }
        @if (hsbcError()) {
          <p class="result error">✕ {{ hsbcError() }}</p>
        }
      </section>

      <section class="card">
        <h2>Fidelity Tax Lots</h2>
        <p class="muted">
          Upload the per-symbol <strong>Tax Lots</strong> CSV exports from fidelity.com (select all of
          them at once — e.g. <em>NVDA_Tax_Lots_Acct_5200_….csv</em>). Each file's account is matched
          by name (Traditional 401K / Roth 401K…), every lot becomes a dated purchase on the
          Investments page, and the account's <strong>cash is inferred</strong> from the Plaid daily
          balance minus position values. Re-importing is safe — identical lots are skipped.
        </p>
        <div class="file-row">
          <label>
            Tax-lots CSV files (multiple)
            <input type="file" accept=".csv" multiple (change)="fidelityPicked($event)" />
          </label>
        </div>
        @if (fidelityFiles().length) {
          <p class="muted small">{{ fidelityFiles().length }} file(s) selected</p>
        }
        <button (click)="runFidelity()" [disabled]="fidelityBusy() || !fidelityFiles().length">
          {{ fidelityBusy() ? 'Importing…' : 'Import Fidelity tax lots' }}
        </button>
        @if (fidelityResult(); as fr) {
          <div class="result ok">
            <p style="margin: 0 0 0.4rem">
              ✓ {{ fidelityTotalImported(fr) }} lot(s) imported across {{ fidelityOkCount(fr) }} file(s)
              @if (fidelitySkippedCount(fr)) { ({{ fidelitySkippedCount(fr) }} already present) }
            </p>
            @if (fr.accounts.length) {
              <table class="result-table">
                <thead>
                  <tr><th>Account</th><th class="right">Plaid balance</th><th class="right">Positions</th><th class="right">Inferred cash</th></tr>
                </thead>
                <tbody>
                  @for (a of fr.accounts; track a.accountName) {
                    <tr>
                      <td>{{ a.accountName }}</td>
                      <td class="right num">{{ money(a.accountBalance) }}</td>
                      <td class="right num">{{ money(a.positionValue) }}</td>
                      <td class="right num">{{ money(a.inferredCash) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            }
            @for (f of fr.files; track f.fileName) {
              @if (f.error) {
                <p class="result error" style="margin: 0.3rem 0 0">✕ {{ f.fileName }}: {{ f.error }}</p>
              } @else if (f.error === null && f.lotsImported === 0 && f.lotsSkipped === 0) {
                <p class="muted small" style="margin: 0.2rem 0 0">{{ f.fileName }}: no lot rows</p>
              }
            }
          </div>
        }
        @if (fidelityError()) {
          <p class="result error">✕ {{ fidelityError() }}</p>
        }
      </section>

      <section class="card">
        <h2>Prices &amp; Indices</h2>
        <p class="muted">
          Generic file with columns <strong>Symbol, Date, Price</strong> (optional 4th column
          <strong>Type</strong>, e.g. "Index"). CSV or Excel. Use this to import index data
          (S&amp;P 500, NASDAQ…) for benchmark comparison — check the box to flag them as indices.
        </p>
        <div class="file-row">
          <label>
            Price file
            <input type="file" accept=".csv,.xlsx,.xls" (change)="pricesPicked($event)" />
          </label>
          <label class="check">
            <input type="checkbox" [checked]="benchmarkFlag()" (change)="benchmarkFlag.set($event.target.checked)" />
            These symbols are indices / benchmarks
          </label>
        </div>
        <button (click)="runPrices()" [disabled]="busy() || !pricesFile()">
          {{ busy() ? 'Importing…' : 'Import prices' }}
        </button>
        @if (pricesResult()) {
          <p class="result ok">
            ✓ {{ pricesResult()!.pricePoints }} price points imported
            ({{ pricesResult()!.securitiesCreated }} new securities)
          </p>
        }
        @if (pricesError()) {
          <p class="result error">✕ {{ pricesError() }}</p>
        }
      </section>

      <section class="card">
        <h2>Plaid transaction history</h2>
        <p class="muted">
          Deep-import past transactions (deposits &amp; withdrawals) from all connected Plaid accounts —
          this feeds the <strong>Performance vs contributions</strong> numbers on the Investments page.
          Safe to re-run (idempotent); how far back data exists is institution-dependent.
          Manual rows and type overrides are never touched.
        </p>
        <div class="file-row">
          <label>
            Months of history (1–120)
            <input type="number" min="1" max="120" style="max-width: 8rem"
                   [ngModel]="historyMonths()" (ngModelChange)="onMonthsInput($event)" />
          </label>
          <label>
            From (optional)
            <input type="date" [ngModel]="historyFrom()" (ngModelChange)="historyFrom.set($event)" />
          </label>
          <label>
            To (optional)
            <input type="date" [ngModel]="historyTo()" (ngModelChange)="historyTo.set($event)" />
          </label>
        </div>
        <p class="muted small" style="margin: 0.3rem 0 0.6rem">
          Set a <strong>From/To</strong> range to test the import over a few specific dates first —
          it takes priority over the months field. Imports are idempotent, so a wider re-run
          afterwards never duplicates anything.
        </p>
        <button (click)="runHistoryImport()" [disabled]="historyBusy()">
          {{ historyBusy() ? 'Importing…' : 'Import Plaid history' }}
        </button>
        @if (historyResult()) {
          <p class="result ok">
            ✓ {{ historyResult()!.imported }} transaction{{ historyResult()!.imported === 1 ? '' : 's' }}
            imported ({{ historyResult()!.from }} → {{ historyResult()!.to }})
          </p>
        }
        @if (historyError()) {
          <p class="result error">✕ {{ historyError() }}</p>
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
    nav { display: flex; gap: 1.25rem; }
    nav a { color: var(--muted); text-decoration: none; font-weight: 600; }
    nav a.active, nav a:hover { color: var(--accent); }
    .user { display: flex; align-items: center; gap: 0.75rem; color: var(--muted); font-size: 0.9rem; }
    h1 { font-size: 1.3rem; margin: 0 0 0.3rem; }
    .note { font-size: 0.85rem; margin: 0 0 1.5rem; }
    .card {
      background: var(--surface); border-radius: 12px; padding: 1.5rem;
      box-shadow: 0 2px 12px rgb(0 0 0 / 0.06); margin-bottom: 1.5rem;
    }
    h2 { margin: 0 0 0.5rem; font-size: 1.05rem; }
    .muted { color: var(--muted); font-size: 0.88rem; }
    .file-row { display: flex; gap: 1.5rem; flex-wrap: wrap; margin: 1rem 0; align-items: end; }
    label { display: flex; flex-direction: column; gap: 0.35rem; font-size: 0.85rem; color: var(--muted); }
    label.check { flex-direction: row; align-items: center; gap: 0.5rem; padding-bottom: 0.4rem; }
    input[type='file'] {
      padding: 0.4rem; border: 1px dashed var(--border); border-radius: 8px;
      font-size: 0.85rem; background: var(--bg); max-width: 320px;
    }
    /* Style the native "Choose file" button like the app's buttons — the
       component button rule can't reach inside the input. Uses
       ::file-selector-button (Chrome/Edge 89+, Safari 14.1+, FF 127+);
       older browsers keep the UA button, which still works. Accent tokens
       make it theme-aware for free. NOTE: never use backticks inside these
       template-literal styles — they end the string and break the build
       (the dev server then silently keeps serving the last good bundle). */
    input[type='file']::file-selector-button {
      padding: 0.45rem 1rem; margin-right: 0.7rem; border: none; border-radius: 6px;
      background: var(--accent); color: var(--on-accent);
      font: inherit; font-weight: 600; cursor: pointer;
    }
    button {
      padding: 0.6rem 1.2rem; border: none; border-radius: 8px;
      background: var(--accent); color: var(--on-accent); font-size: 0.95rem; cursor: pointer;
    }
    button:disabled { opacity: 0.5; cursor: default; }
    .result { font-size: 0.9rem; margin: 0.9rem 0 0; }
    .result.ok { color: #166534; }
    .result.error { color: var(--danger); }
    .result-table { border-collapse: collapse; margin-top: 0.4rem; }
    .result-table th, .result-table td {
      padding: 0.25rem 0.9rem 0.25rem 0; font-size: 0.8rem;
      border-bottom: 1px solid var(--border); text-align: left;
    }
    .result-table th { color: var(--muted); font-size: 0.68rem; text-transform: uppercase; }
    .result-table .right { text-align: right; }
    .num { font-variant-numeric: tabular-nums; }
    .small { font-size: 0.8rem; }
    button.ghost {
      padding: 0.35rem 0.8rem; border: 1px solid var(--accent); border-radius: 8px;
      background: none; color: var(--accent); cursor: pointer; font-size: 0.85rem;
    }
  `,
})
export class ImportComponent {
  protected readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);

  readonly busy = signal(false);

  holdingsFile = signal<File | null>(null);
  historyFile = signal<File | null>(null);
  pricesFile = signal<File | null>(null);
  readonly benchmarkFlag = signal(false);

  readonly hsbcResult = signal<ImportSummary | null>(null);
  readonly hsbcError = signal<string | null>(null);
  readonly pricesResult = signal<ImportSummary | null>(null);
  readonly pricesError = signal<string | null>(null);

  readonly historyMonths = signal(24);
  /** Optional explicit import range (ISO dates) — takes priority over months. */
  readonly historyFrom = signal('');
  readonly historyTo = signal('');
  readonly historyBusy = signal(false);
  readonly historyResult = signal<{ imported: number; from: string; to: string } | null>(null);
  readonly historyError = signal<string | null>(null);

  onMonthsInput(value: string | number): void {
    const n = Number(value);
    this.historyMonths.set(Number.isFinite(n) ? Math.max(1, Math.min(120, Math.round(n))) : 24);
  }

  runHistoryImport(): void {
    const from = this.historyFrom().trim();
    const to = this.historyTo().trim();
    // Both dates filled → explicit range (test a few dates); else the months field.
    const body = from && to ? { startDate: from, endDate: to } : { months: this.historyMonths() };
    this.historyBusy.set(true);
    this.historyError.set(null);
    this.api.plaidImportHistory(body).subscribe({
      next: (r) => {
        this.historyBusy.set(false);
        this.historyResult.set(r);
      },
      error: (err) => {
        this.historyBusy.set(false);
        const msg = err?.error?.message;
        this.historyError.set(msg ? String(msg)
          : 'History import failed — are your Plaid connections linked?');
      },
    });
  }

  // --- Fidelity tax-lots bulk import ---
  readonly fidelityFiles = signal<File[]>([]);
  readonly fidelityBusy = signal(false);
  readonly fidelityResult = signal<FidelityImportResult | null>(null);
  readonly fidelityError = signal<string | null>(null);

  fidelityPicked(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.fidelityFiles.set(input.files ? Array.from(input.files) : []);
    this.fidelityResult.set(null);
    this.fidelityError.set(null);
  }

  runFidelity(): void {
    const files = this.fidelityFiles();
    if (!files.length) return;
    this.fidelityBusy.set(true);
    this.fidelityError.set(null);
    this.api.importFidelityTaxLots(files).subscribe({
      next: (res) => {
        this.fidelityResult.set(res);
        this.fidelityBusy.set(false);
        this.fidelityFiles.set([]);
      },
      error: (err) => {
        this.fidelityError.set(this.describe(err));
        this.fidelityBusy.set(false);
      },
    });
  }

  fidelityTotalImported(r: FidelityImportResult): number {
    return r.files.reduce((a, f) => a + (f.lotsImported || 0), 0);
  }

  fidelitySkippedCount(r: FidelityImportResult): number {
    return r.files.reduce((a, f) => a + (f.lotsSkipped || 0), 0);
  }

  fidelityOkCount(r: FidelityImportResult): number {
    return r.files.filter((f) => !f.error).length;
  }

  money(v: number | null | undefined): string {
    if (v === null || v === undefined) return '—';
    return v.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
  }

  holdingsPicked(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.holdingsFile.set(input.files?.[0] ?? null);
    this.hsbcResult.set(null);
    this.hsbcError.set(null);
  }

  historyPicked(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.historyFile.set(input.files?.[0] ?? null);
  }

  pricesPicked(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.pricesFile.set(input.files?.[0] ?? null);
    this.pricesResult.set(null);
    this.pricesError.set(null);
  }

  runHsbc(): void {
    const holdings = this.holdingsFile();
    if (!holdings) return;
    this.busy.set(true);
    this.hsbcError.set(null);
    this.api.importHsbc(holdings, this.historyFile()).subscribe({
      next: (res) => {
        this.hsbcResult.set(res);
        this.busy.set(false);
      },
      error: (err) => {
        this.hsbcError.set(this.describe(err));
        this.busy.set(false);
      },
    });
  }

  runPrices(): void {
    const file = this.pricesFile();
    if (!file) return;
    this.busy.set(true);
    this.pricesError.set(null);
    this.api.importPrices(file, this.benchmarkFlag()).subscribe({
      next: (res) => {
        this.pricesResult.set(res);
        this.busy.set(false);
      },
      error: (err) => {
        this.pricesError.set(this.describe(err));
        this.busy.set(false);
      },
    });
  }

  private describe(err: unknown): string {
    const e = err as { status?: number; error?: { message?: string; detail?: string } };
    const msg = e?.error?.message || e?.error?.detail;
    if (msg) return msg;
    if (e?.status) return `Import failed (HTTP ${e.status}).`;
    return 'Import failed — is the backend running?';
  }
}