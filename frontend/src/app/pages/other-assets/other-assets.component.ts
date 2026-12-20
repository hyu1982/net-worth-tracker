import { Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../../core/api.service';
import { NotificationService } from '../../core/notification.service';
import { AppTopbarComponent } from '../../core/topbar.component';
import { OtherAsset } from '../../core/models';

/**
 * Other assets — the general manual ledger for anything outside the account,
 * investment, metals, and real-estate trackers: vehicles, collectibles,
 * life-insurance cash value, loans receivable, tax refunds, business
 * interests, … Flat estimated values; included assets count toward net worth.
 */
@Component({
  selector: 'app-other-assets',
  imports: [AppTopbarComponent, CommonModule, FormsModule],
  template: `
    <app-topbar />

    <main>
      <h1>Other assets</h1>
      <p class="muted note">
        Everything that isn't an account position, metal, or property — vehicles,
        collectibles, life-insurance cash value, loans receivable, tax refunds,
        business interests, … Enter an estimated value; assets flagged
        <strong>in net worth</strong> count toward the Dashboard totals and daily snapshots.
      </p>

      @if (loadError()) { <p class="error">{{ loadError() }}</p> }
      @if (saveError()) { <p class="error">{{ saveError() }}</p> }

      <section class="table-card summary">
        <div class="stats">
          <div class="stat">
            <span class="stat-label">Assets</span>
            <span class="stat-value">{{ assets().length }}</span>
          </div>
          <div class="stat">
            <span class="stat-label">Total value</span>
            <span class="stat-value big">{{ money(totalValue()) }}</span>
          </div>
          <div class="stat">
            <span class="stat-label">Counted in net worth</span>
            <span class="stat-value big">{{ money(includedValue()) }}</span>
          </div>
        </div>
      </section>

      @if (assets().length) {
        <section class="table-card">
          <table>
            <thead>
              <tr>
                <th>Asset</th><th>Category</th>
                <th class="right">Estimated value</th>
                <th>Notes</th>
                <th class="check-col" title="Include in net worth">Net worth</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              @for (a of assets(); track a.id) {
                <tr [class.excluded]="!a.includeInNetWorth">
                  <td class="symbol">{{ a.name }}</td>
                  <td><span class="cat-badge">{{ a.category }}</span></td>
                  <td class="right num">{{ money(a.estimatedValue) }}</td>
                  <td class="muted small notes">{{ a.notes || '—' }}</td>
                  <td class="check-col">
                    <input type="checkbox" [checked]="a.includeInNetWorth"
                           [disabled]="includeBusyIds().has(a.id)"
                           (change)="toggleInclude(a, $any($event.target).checked)" />
                  </td>
                  <td class="right">
                    <button class="icon-btn" title="Edit" (click)="startEdit(a)">✎</button>
                    <button class="icon-btn danger" title="Remove" (click)="remove(a)">✕</button>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </section>
      } @else {
        <p class="muted small">No other assets yet — add a vehicle, collectible, or anything else below.</p>
      }

      <section class="table-card">
        <h3>{{ editingId() !== null ? 'Edit asset' : 'Add an asset' }}</h3>
        <div class="add-grid">
          <label>Name *
            <input type="text" [ngModel]="form().name" (ngModelChange)="set('name', $event)"
                   placeholder="2018 Tesla Model 3, Patek watch, IRA loan to Sam…" />
          </label>
          <label>Category
            <input type="text" list="oa-categories" [ngModel]="form().category" (ngModelChange)="set('category', $event)"
                   placeholder="Vehicle, Collectible…" />
          </label>
          <label>Estimated value ($)
            <input type="number" step="0.01" [ngModel]="form().value" (ngModelChange)="set('value', $event)" placeholder="optional" />
          </label>
          <label class="wide">Notes
            <input type="text" [ngModel]="form().notes" (ngModelChange)="set('notes', $event)"
                   placeholder="KBB estimate, policy number, owed by…" />
          </label>
          <label class="check">
            <input type="checkbox" [checked]="form().include" (change)="include.set($any($event.target).checked)" />
            Include in net worth
          </label>
        </div>
        <div class="add-actions">
          @if (editingId() !== null) {
            <button (click)="save()" [disabled]="busy() || !form().name.trim()">Save changes</button>
            <button class="cancel" (click)="cancelEdit()">Cancel</button>
          } @else {
            <button (click)="add()" [disabled]="busy() || !form().name.trim()">Add asset</button>
          }
        </div>
        <datalist id="oa-categories">
          @for (c of categories; track c) { <option [value]="c"></option> }
        </datalist>
      </section>
    </main>
  `,
  styles: `
    :host { display: block; padding: 1rem 1.5rem 3rem; }
    h1 { font-size: 1.3rem; margin: 0 0 0.3rem; }
    h3 { font-size: 0.95rem; margin: 0 0 0.6rem; }
    .note { font-size: 0.85rem; margin: 0 0 1rem; max-width: 48rem; }
    .table-card {
      background: var(--surface); border-radius: 12px; padding: 0.75rem 1.25rem 1rem;
      box-shadow: 0 2px 12px rgb(0 0 0 / 0.06); margin-bottom: 1.25rem;
    }
    .stats { display: flex; gap: 2.5rem; flex-wrap: wrap; padding: 0.5rem 0; }
    .stat { display: flex; flex-direction: column; gap: 0.15rem; }
    .stat-label { font-size: 0.72rem; text-transform: uppercase; color: var(--muted); }
    .stat-value { font-size: 1rem; font-weight: 700; font-variant-numeric: tabular-nums; }
    .stat-value.big { font-size: 1.3rem; }
    table { width: 100%; border-collapse: collapse; }
    th, td { text-align: left; padding: 0.45rem 0.4rem; border-bottom: 1px solid var(--border); font-size: 0.88rem; }
    th { color: var(--muted); font-size: 0.7rem; text-transform: uppercase; }
    tr.excluded td { opacity: 0.55; }
    .right { text-align: right; }
    .check-col { text-align: center; width: 4.5rem; }
    .num { font-variant-numeric: tabular-nums; }
    .symbol { font-weight: 600; }
    .cat-badge {
      display: inline-block; padding: 0.08rem 0.55rem; border-radius: 999px;
      font-size: 0.68rem; font-weight: 600;
      color: var(--muted); border: 1px solid var(--border);
    }
    .notes { max-width: 18rem; }
    .muted { color: var(--muted); }
    .small { font-size: 0.78rem; }
    .error { color: var(--danger); }
    .add-grid { display: flex; gap: 0.5rem; flex-wrap: wrap; align-items: end; }
    .add-grid label { display: flex; flex-direction: column; gap: 0.2rem; font-size: 0.78rem; color: var(--muted); }
    .add-grid input {
      padding: 0.45rem 0.6rem; border: 1px solid var(--border); border-radius: 8px;
      font-size: 0.9rem; background: var(--bg); width: 12rem;
    }
    .add-grid input[type="number"] { width: 8rem; }
    .add-grid label.wide input { width: 20rem; }
    .add-grid label.check {
      flex-direction: row; align-items: center; gap: 0.35rem; font-size: 0.8rem; padding-bottom: 0.45rem;
    }
    .add-actions { display: flex; gap: 0.5rem; margin-top: 0.6rem; }
    .add-actions button {
      padding: 0.5rem 1.1rem; border: none; border-radius: 8px; background: var(--accent);
      color: var(--on-accent); font-size: 0.9rem; cursor: pointer;
    }
    .add-actions button.cancel { background: none; border: 1px solid var(--border); color: var(--muted); }
    .add-actions button:disabled { opacity: 0.5; cursor: default; }
    .icon-btn {
      background: none; border: none; cursor: pointer; color: var(--muted);
      font-size: 0.9rem; padding: 0.1rem 0.35rem;
    }
    .icon-btn:hover { color: var(--accent); }
    .icon-btn.danger:hover { color: var(--danger); }
  `,
})
export class OtherAssetsComponent {
  private readonly api = inject(ApiService);
  private readonly notifications = inject(NotificationService);

  readonly assets = signal<OtherAsset[]>([]);
  readonly loadError = signal<string | null>(null);
  readonly saveError = signal<string | null>(null);
  readonly busy = signal(false);
  readonly includeBusyIds = signal<Set<number>>(new Set());

  readonly categories = [
    'Vehicle', 'Motorcycle', 'Watercraft', 'Aircraft', 'RV / Camper',
    'Collectible', 'Art', 'Wine / Spirits', 'Watches', 'Coins (numismatic)',
    'Musical instrument', 'Memorabilia',
    'Life insurance (cash value)', 'Loan receivable', 'Tax refund receivable',
    'Business interest', 'Other',
  ];

  private static readonly EMPTY_FORM: AssetForm = {
    name: '', category: '', value: '', notes: '', include: true,
  };

  readonly form = signal<AssetForm>({ ...OtherAssetsComponent.EMPTY_FORM });
  readonly include = signal(true);
  readonly editingId = signal<number | null>(null);

  readonly totalValue = computed(() =>
    this.assets().reduce((s, a) => s + (a.estimatedValue ?? 0), 0));
  readonly includedValue = computed(() =>
    this.assets().reduce((s, a) => s + (a.includeInNetWorth ? (a.estimatedValue ?? 0) : 0), 0));

  constructor() {
    this.load();
  }

  load(): void {
    this.api.otherAssets().subscribe({
      next: (list) => { this.assets.set(list); this.loadError.set(null); },
      error: () => this.loadError.set('Could not load other assets — is the backend running?'),
    });
  }

  set(field: keyof AssetForm, value: string): void {
    this.form.update((f) => ({ ...f, [field]: value }));
  }

  add(): void {
    const f = this.form();
    if (!f.name.trim()) return;
    this.busy.set(true);
    this.saveError.set(null);
    this.api.createOtherAsset(this.toRequest(f, this.include())).subscribe({
      next: () => {
        this.busy.set(false);
        this.resetForm();
        this.load();
        this.notifications.success('Asset added');
      },
      error: () => {
        this.busy.set(false);
        this.saveError.set('Could not add the asset.');
      },
    });
  }

  save(): void {
    const id = this.editingId();
    if (id === null) return;
    const f = this.form();
    if (!f.name.trim()) return;
    this.busy.set(true);
    this.saveError.set(null);
    this.api.updateOtherAsset(id, this.toRequest(f, this.include())).subscribe({
      next: () => {
        this.busy.set(false);
        this.resetForm();
        this.load();
        this.notifications.success('Asset updated');
      },
      error: () => {
        this.busy.set(false);
        this.saveError.set('Could not update the asset.');
      },
    });
  }

  startEdit(a: OtherAsset): void {
    this.editingId.set(a.id);
    this.form.set({
      name: a.name,
      category: a.category ?? '',
      value: a.estimatedValue !== null ? String(a.estimatedValue) : '',
      notes: a.notes ?? '',
      include: a.includeInNetWorth,
    });
    this.include.set(a.includeInNetWorth);
  }

  cancelEdit(): void {
    this.editingId.set(null);
    this.resetForm();
  }

  async remove(a: OtherAsset): Promise<void> {
    const ok = await this.notifications.confirm(
      `Remove "${a.name}" from your other assets? This cannot be undone.`,
      { confirmLabel: 'Remove', cancelLabel: 'Keep' });
    if (!ok) return;
    if (this.editingId() === a.id) this.cancelEdit();
    this.api.deleteOtherAsset(a.id).subscribe({
      next: () => { this.load(); this.notifications.success('Asset removed'); },
      error: () => this.notifications.error('Could not remove the asset.'),
    });
  }

  toggleInclude(a: OtherAsset, include: boolean): void {
    this.includeBusyIds.update((s) => new Set(s).add(a.id));
    this.api.setOtherAssetInclude(a.id, include).subscribe({
      next: () => { this.load(); },
      error: () => {
        this.saveError.set('Could not update the asset.');
        this.includeBusyIds.update((s) => { const n = new Set(s); n.delete(a.id); return n; });
      },
    });
  }

  private resetForm(): void {
    this.form.set({ ...OtherAssetsComponent.EMPTY_FORM });
    this.include.set(true);
  }

  private toRequest(f: AssetForm, include: boolean) {
    return {
      name: f.name.trim(),
      category: f.category.trim() || null,
      estimatedValue: f.value === '' ? null : Number(f.value),
      notes: f.notes.trim() || null,
      includeInNetWorth: include,
    };
  }

  money(value: number | null | undefined): string {
    if (value === null || value === undefined) return '—';
    return value.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
}

interface AssetForm {
  name: string;
  category: string;
  value: string;
  notes: string;
  include: boolean;
}