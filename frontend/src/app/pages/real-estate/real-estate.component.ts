import { Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { forkJoin } from 'rxjs';
import { ApiService } from '../../core/api.service';
import { NotificationService } from '../../core/notification.service';
import { AppTopbarComponent } from '../../core/topbar.component';
import { RealEstateExpense, RealEstateProperty, RealEstateSettings } from '../../core/models';

/**
 * Real estate holdings: manually tracked properties (address, estimated
 * value, optional mortgage) with an improvements/expenses ledger kept as
 * documentary cost basis for a future sale. Equity (estimated value −
 * mortgage) optionally counts toward net worth via a master toggle plus a
 * per-property include flag.
 */
@Component({
  selector: 'app-real-estate',
  imports: [AppTopbarComponent, CommonModule, FormsModule],
  template: `
    <app-topbar />

    <main>
      <h1>Real estate</h1>
      <p class="muted note">
        Manually tracked properties — address, estimated value and an improvements ledger
        (roof, HVAC, kitchen reno, …) so the accumulated cost basis is documented when a
        home is sold. Optionally include each property's <strong>equity</strong>
        (estimated value − mortgage remaining) in your net worth.
      </p>

      @if (loadError()) { <p class="error">{{ loadError() }}</p> }
      @if (saveError()) { <p class="error">{{ saveError() }}</p> }

      <section class="table-card networth-card">
        <label class="nw-toggle">
          <input type="checkbox" [checked]="settings()?.includeInNetWorth ?? false"
                 [disabled]="settingsBusy()"
                 (change)="toggleNetWorth($any($event.target).checked)" />
          <span>
            <strong>Include real estate in net worth</strong>
            <span class="muted small block">
              Adds each included property's equity (estimated value − mortgage remaining) to the
              Dashboard assets &amp; net-worth totals and daily snapshots.
            </span>
          </span>
        </label>
        @if (settings()?.includeInNetWorth) {
          <p class="small" style="margin: 0.4rem 0 0">
            Currently counting <strong>{{ money(settings()?.equityIncluded ?? 0) }}</strong>
            from {{ includedCount() }} of {{ properties().length }} propert{{ properties().length === 1 ? 'y' : 'ies' }}.
          </p>
        } @else {
          <p class="muted small" style="margin: 0.4rem 0 0">
            Turned off — net worth matches the account-based totals only.
          </p>
        }
      </section>

      @if (properties().length) {
        <section class="table-card summary">
          <div class="stats">
            <div class="stat">
              <span class="stat-label">Properties</span>
              <span class="stat-value">{{ properties().length }}</span>
            </div>
            <div class="stat">
              <span class="stat-label">Estimated value</span>
              <span class="stat-value big">{{ money(totalValue()) }}</span>
            </div>
            <div class="stat">
              <span class="stat-label">Improvements</span>
              <span class="stat-value">{{ money(totalImprovements()) }}</span>
            </div>
            <div class="stat">
              <span class="stat-label">Mortgage left</span>
              <span class="stat-value">{{ money(totalMortgage()) }}</span>
            </div>
            <div class="stat">
              <span class="stat-label">Total equity</span>
              <span class="stat-value big">{{ money(totalEquity()) }}</span>
            </div>
          </div>
        </section>
      }

      @for (p of properties(); track p.id) {
        <section class="table-card property-card">
          <div class="prop-head">
            <div>
              <h2>
                {{ p.nickname || p.address }}
                <span class="type-badge" [class.investment]="p.propertyType === 'INVESTMENT'"
                      [class.land]="p.propertyType === 'LAND'">
                  {{ typeLabel(p.propertyType) }}
                </span>
              </h2>
              <div class="muted small location">{{ locationLine(p) }}</div>
              <div class="prop-stats">
                <span class="muted small">value <strong>{{ money(p.estimatedValue) }}</strong></span>
                <span class="muted small">
                  bought <strong>{{ p.purchasePrice !== null ? money(p.purchasePrice) : '—' }}</strong>
                  @if (p.purchaseDate) { <span class="faint">({{ p.purchaseDate }})</span> }
                </span>
                <span class="muted small">mortgage <strong>{{ money(p.mortgageRemaining) }}</strong></span>
                <span class="muted small">improvements <strong>{{ money(p.totalImprovements) }}</strong></span>
                <span class="muted small">equity <strong>{{ money(p.equity) }}</strong></span>
              </div>
            </div>
            <div class="prop-actions">
              <label class="include-toggle" title="Include this property's equity in net worth (when the master switch is on)">
                <input type="checkbox" [checked]="p.includeInNetWorth"
                       [disabled]="includeBusyIds().has(p.id)"
                       (change)="toggleInclude(p, $any($event.target).checked)" />
                in net worth
              </label>
              <button class="icon-btn" title="Edit property details" (click)="startEdit(p)">✎</button>
              <button class="icon-btn danger" title="Remove property and its ledger" (click)="removeProperty(p)">✕</button>
            </div>
          </div>

          @if (editFormId() === p.id) {
            <div class="edit-form">
              <h4>Property details</h4>
              <label>Nickname
                <input type="text" [ngModel]="editForm().nickname" (ngModelChange)="setEdit('nickname', $event)" placeholder="Beach house…" />
              </label>
              <label class="wide">Address
                <input type="text" [ngModel]="editForm().address" (ngModelChange)="setEdit('address', $event)" placeholder="Street address" />
              </label>
              <label>City <input type="text" [ngModel]="editForm().city" (ngModelChange)="setEdit('city', $event)" /></label>
              <label>State / Province / Region
                <input type="text" [ngModel]="editForm().state" (ngModelChange)="setEdit('state', $event)" placeholder="optional" />
              </label>
              <label>ZIP / Postal code
                <input type="text" [ngModel]="editForm().zip" (ngModelChange)="setEdit('zip', $event)" placeholder="optional" />
              </label>
              <label>Country
                <input type="text" list="re-countries" [ngModel]="editForm().country" (ngModelChange)="setEdit('country', $event)" placeholder="USA" />
              </label>
              <label>Type
                <select [ngModel]="editForm().type" (ngModelChange)="setEdit('type', $event)">
                  <option value="PRIMARY">Primary residence</option>
                  <option value="INVESTMENT">Investment</option>
                  <option value="LAND">Land / vacant lot</option>
                </select>
              </label>
              <label>Estimated value ($)
                <input type="number" step="0.01" [ngModel]="editForm().estValue" (ngModelChange)="setEdit('estValue', $event)" placeholder="optional" />
              </label>
              <label>Purchase price ($)
                <input type="number" step="0.01" [ngModel]="editForm().purchasePrice" (ngModelChange)="setEdit('purchasePrice', $event)" placeholder="optional" />
              </label>
              <label>Purchase date
                <input type="date" [ngModel]="editForm().purchaseDate" (ngModelChange)="setEdit('purchaseDate', $event)" />
              </label>
              <label>Mortgage remaining ($)
                <input type="number" step="0.01" [ngModel]="editForm().mortgage" (ngModelChange)="setEdit('mortgage', $event)" placeholder="optional" />
              </label>
              <label class="check">
                <input type="checkbox" [checked]="editForm().include" (change)="editInclude.set($any($event.target).checked)" />
                Include in net worth
              </label>
              <div class="edit-buttons">
                <button (click)="saveEdit(p)" [disabled]="busy() || !editForm().address.trim()">Save</button>
                <button class="cancel" (click)="editFormId.set(null)">Cancel</button>
              </div>
            </div>
          }

          @if (p.expenses && p.expenses.length) {
            <table class="ledger">
              <thead>
                <tr>
                  <th>Date</th><th>Category</th><th>Description</th>
                  <th class="right">Amount</th><th></th>
                </tr>
              </thead>
              <tbody>
                @for (e of p.expenses; track e.id) {
                  <tr>
                    <td class="nowrap">{{ e.date }}</td>
                    <td class="muted">{{ e.category || '—' }}</td>
                    <td>{{ e.description }}</td>
                    <td class="right num">{{ money(e.amount) }}</td>
                    <td class="right">
                      <button class="icon-btn" title="Edit expense" (click)="startEditExpense(p, e)">✎</button>
                      <button class="icon-btn danger" title="Delete expense" (click)="removeExpense(e)">✕</button>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          } @else {
            <p class="muted small">No improvements recorded yet.</p>
          }

          <div class="entry-form">
            <h4>{{ editingExpenseId() ? 'Edit expense' : '+ Improvement / upgrade' }}</h4>
            <label>Date
              <input type="date" [ngModel]="expenseForm(p.id).date" (ngModelChange)="setExpense(p.id, 'date', $event)" />
            </label>
            <label>Category
              <input type="text" list="re-categories" [ngModel]="expenseForm(p.id).category"
                     (ngModelChange)="setExpense(p.id, 'category', $event)" placeholder="roof, HVAC…" />
            </label>
            <label class="wide">Description
              <input type="text" [ngModel]="expenseForm(p.id).description"
                     (ngModelChange)="setExpense(p.id, 'description', $event)" placeholder="Full roof replacement…" />
            </label>
            <label>Amount ($)
              <input type="number" step="0.01" [ngModel]="expenseForm(p.id).amount"
                     (ngModelChange)="setExpense(p.id, 'amount', $event)" placeholder="0.00" />
            </label>
            @if (editingExpenseId()) {
              <button (click)="saveExpense(p)" [disabled]="busy()">Save changes</button>
              <button class="cancel" (click)="cancelExpenseEdit()">Cancel</button>
            } @else {
              <button (click)="addExpense(p)" [disabled]="busy()">Add</button>
            }
          </div>
        </section>
      }

      <datalist id="re-categories">
        @for (c of expenseCategories; track c) { <option [value]="c"></option> }
      </datalist>
      <datalist id="re-countries">
        @for (c of countries; track c) { <option [value]="c"></option> }
      </datalist>

      <section class="table-card">
        <h3>Add a property</h3>
        <div class="add-grid">
          <label>Nickname <span class="muted small">(optional)</span>
            <input type="text" [ngModel]="addForm().nickname" (ngModelChange)="setAdd('nickname', $event)" placeholder="Lake house…" />
          </label>
          <label class="wide">Address *
            <input type="text" [ngModel]="addForm().address" (ngModelChange)="setAdd('address', $event)" placeholder="Street address, anywhere in the world" />
          </label>
          <label>City <input type="text" [ngModel]="addForm().city" (ngModelChange)="setAdd('city', $event)" /></label>
          <label>State / Province / Region
            <input type="text" [ngModel]="addForm().state" (ngModelChange)="setAdd('state', $event)" placeholder="optional" />
          </label>
          <label>ZIP / Postal code
            <input type="text" [ngModel]="addForm().zip" (ngModelChange)="setAdd('zip', $event)" placeholder="optional" />
          </label>
          <label>Country
            <input type="text" list="re-countries" [ngModel]="addForm().country" (ngModelChange)="setAdd('country', $event)" placeholder="USA" />
          </label>
          <label>Type
            <select [ngModel]="addForm().type" (ngModelChange)="setAdd('type', $event)">
              <option value="PRIMARY">Primary residence</option>
              <option value="INVESTMENT">Investment</option>
              <option value="LAND">Land / vacant lot</option>
            </select>
          </label>
          <label>Estimated value ($)
            <input type="number" step="0.01" [ngModel]="addForm().estValue" (ngModelChange)="setAdd('estValue', $event)" placeholder="optional" />
          </label>
          <label>Purchase price ($)
            <input type="number" step="0.01" [ngModel]="addForm().purchasePrice" (ngModelChange)="setAdd('purchasePrice', $event)" placeholder="optional" />
          </label>
          <label>Purchase date
            <input type="date" [ngModel]="addForm().purchaseDate" (ngModelChange)="setAdd('purchaseDate', $event)" />
          </label>
          <label>Mortgage remaining ($)
            <input type="number" step="0.01" [ngModel]="addForm().mortgage" (ngModelChange)="setAdd('mortgage', $event)" placeholder="optional" />
          </label>
          <label class="check">
            <input type="checkbox" [checked]="addForm().include" (change)="addInclude.set($any($event.target).checked)" />
            Include in net worth
          </label>
        </div>
        <div class="add-actions">
          <button (click)="add()" [disabled]="busy() || !addForm().address.trim()">Add property</button>
        </div>
      </section>
    </main>
  `,
  styles: `
    :host { display: block; padding: 1rem 1.5rem 3rem; }
    h1 { font-size: 1.3rem; margin: 0 0 0.3rem; }
    h3 { font-size: 0.95rem; margin: 0 0 0.6rem; }
    h4 { font-size: 0.8rem; margin: 0 0 0.4rem; color: var(--muted); text-transform: uppercase; letter-spacing: 0.03em; }
    .note { font-size: 0.85rem; margin: 0 0 1rem; max-width: 48rem; }
    .block { display: block; }
    .table-card {
      background: var(--surface); border-radius: 12px; padding: 0.75rem 1.25rem 1rem;
      box-shadow: 0 2px 12px rgb(0 0 0 / 0.06); margin-bottom: 1.25rem;
    }
    .networth-card { border: 1px solid rgb(var(--accent-rgb) / 0.35); }
    .nw-toggle { display: flex; gap: 0.6rem; align-items: start; cursor: pointer; font-size: 0.95rem; padding: 0.3rem 0; }
    .nw-toggle input { margin-top: 0.25rem; }
    .stats { display: flex; gap: 2.5rem; flex-wrap: wrap; padding: 0.5rem 0; }
    .stat { display: flex; flex-direction: column; gap: 0.15rem; }
    .stat-label { font-size: 0.72rem; text-transform: uppercase; color: var(--muted); }
    .stat-value { font-size: 1rem; font-weight: 700; font-variant-numeric: tabular-nums; }
    .stat-value.big { font-size: 1.3rem; }
    .prop-head {
      display: flex; justify-content: space-between; align-items: start; gap: 1rem;
      padding: 0.35rem 0 0.5rem;
    }
    .prop-head h2 { font-size: 1.05rem; margin: 0 0 0.15rem; display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; }
    .type-badge {
      display: inline-block; padding: 0.08rem 0.55rem; border-radius: 999px;
      font-size: 0.62rem; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase;
      color: #1e40af; background: #dbeafe;
    }
    .type-badge.investment { color: #92400e; background: #fef3c7; }
    .type-badge.land { color: #166534; background: #dcfce7; }
    .location { margin-bottom: 0.3rem; }
    .prop-stats { display: flex; gap: 1.1rem; flex-wrap: wrap; align-items: baseline; }
    .prop-actions { display: flex; align-items: center; gap: 0.6rem; white-space: nowrap; }
    .include-toggle {
      display: flex; align-items: center; gap: 0.3rem; font-size: 0.75rem;
      color: var(--muted); cursor: pointer;
    }
    .faint { opacity: 0.7; }
    table { width: 100%; border-collapse: collapse; }
    th, td { text-align: left; padding: 0.45rem 0.4rem; border-bottom: 1px solid var(--border); font-size: 0.88rem; }
    th { color: var(--muted); font-size: 0.7rem; text-transform: uppercase; }
    .right { text-align: right; }
    .num { font-variant-numeric: tabular-nums; }
    .muted { color: var(--muted); }
    .small { font-size: 0.78rem; }
    .error { color: var(--danger); }
    .nowrap { white-space: nowrap; }
    .entry-form, .edit-form, .add-grid {
      display: flex; gap: 0.5rem; flex-wrap: wrap; align-items: end;
      padding: 0.6rem 0.75rem 0.75rem; border: 1px solid var(--border); border-radius: 10px;
      margin-top: 0.6rem;
    }
    .edit-form { border-color: rgb(var(--accent-rgb) / 0.4); }
    .entry-form label, .edit-form label, .add-grid label {
      display: flex; flex-direction: column; gap: 0.2rem; font-size: 0.72rem; color: var(--muted);
    }
    .entry-form input, .entry-form select,
    .edit-form input, .edit-form select,
    .add-grid input, .add-grid select {
      padding: 0.35rem 0.5rem; border: 1px solid var(--border); border-radius: 8px;
      font-size: 0.85rem; background: var(--bg);
    }
    .entry-form input[type="number"], .edit-form input[type="number"], .add-grid input[type="number"] { width: 7rem; }
    .entry-form input[type="text"], .edit-form input[type="text"], .add-grid input[type="text"] { width: 10rem; }
    .entry-form label.wide input, .edit-form label.wide input, .add-grid label.wide input { width: 16rem; }
    .entry-form label.check, .edit-form label.check, .add-grid label.check {
      flex-direction: row; align-items: center; gap: 0.35rem; font-size: 0.8rem; padding-bottom: 0.4rem;
    }
    .entry-form button, .edit-form button, .add-actions button {
      padding: 0.4rem 0.9rem; border: none; border-radius: 8px; background: var(--accent);
      color: var(--on-accent); font-size: 0.85rem; cursor: pointer;
    }
    .entry-form button.cancel, .edit-form button.cancel {
      background: none; border: 1px solid var(--border); color: var(--muted);
    }
    .entry-form button:disabled, .edit-form button:disabled, .add-actions button:disabled {
      opacity: 0.5; cursor: default;
    }
    .edit-buttons { display: flex; gap: 0.5rem; }
    .add-actions { margin-top: 0.6rem; }
    .add-grid { border: none; padding: 0; margin-top: 0; }
    .add-grid label { font-size: 0.78rem; }
    .add-grid input, .add-grid select { padding: 0.45rem 0.6rem; font-size: 0.9rem; }
    .add-grid input[type="text"] { width: 12rem; }
    .add-grid label.wide input { width: 20rem; }
    .add-actions button { padding: 0.5rem 1.1rem; }
    .icon-btn {
      background: none; border: none; cursor: pointer; color: var(--muted);
      font-size: 0.9rem; padding: 0.1rem 0.35rem;
    }
    .icon-btn:hover { color: var(--accent); }
    .icon-btn.danger:hover { color: var(--danger); }
  `,
})
export class RealEstateComponent {
  private readonly api = inject(ApiService);
  private readonly notifications = inject(NotificationService);

  readonly properties = signal<RealEstateProperty[]>([]);
  readonly settings = signal<RealEstateSettings | null>(null);
  readonly loadError = signal<string | null>(null);
  readonly saveError = signal<string | null>(null);
  readonly busy = signal(false);
  readonly settingsBusy = signal(false);
  readonly includeBusyIds = signal<Set<number>>(new Set());

  readonly expenseCategories = [
    'Roof', 'HVAC', 'Kitchen', 'Bathroom', 'Flooring', 'Paint',
    'Electrical', 'Plumbing', 'Windows', 'Siding', 'Landscaping', 'Foundation',
    'Solar', 'Other',
  ];

  /** Country suggestions — the field is free text, these are just helpers.
   *  Full world list: all UN member states (+ Holy See & State of Palestine),
   *  plus common territories. USA first for convenience. */
  readonly countries = [
    'USA',
    'Afghanistan', 'Albania', 'Algeria', 'Andorra', 'Angola', 'Antigua and Barbuda',
    'Argentina', 'Armenia', 'Australia', 'Austria', 'Azerbaijan',
    'Bahamas', 'Bahrain', 'Bangladesh', 'Barbados', 'Belarus', 'Belgium', 'Belize',
    'Benin', 'Bhutan', 'Bolivia', 'Bosnia and Herzegovina', 'Botswana', 'Brazil',
    'Brunei', 'Bulgaria', 'Burkina Faso', 'Burundi',
    'Cabo Verde', 'Cambodia', 'Cameroon', 'Canada', 'Central African Republic',
    'Chad', 'Chile', 'China', 'Colombia', 'Comoros', 'Congo', 'Costa Rica',
    "Côte d'Ivoire", 'Croatia', 'Cuba', 'Cyprus', 'Czechia',
    'Denmark', 'Djibouti', 'Dominica', 'Dominican Republic',
    'Ecuador', 'Egypt', 'El Salvador', 'Equatorial Guinea', 'Eritrea', 'Estonia',
    'Eswatini', 'Ethiopia',
    'Fiji', 'Finland', 'France',
    'Gabon', 'Gambia', 'Georgia', 'Germany', 'Ghana', 'Greece', 'Grenada',
    'Guatemala', 'Guinea', 'Guyana',
    'Haiti', 'Honduras', 'Hungary',
    'Iceland', 'India', 'Indonesia', 'Iran', 'Iraq', 'Ireland', 'Israel', 'Italy',
    'Jamaica', 'Japan', 'Jordan',
    'Kazakhstan', 'Kenya', 'Kiribati', 'Kuwait', 'Kyrgyzstan',
    'Laos', 'Latvia', 'Lebanon', 'Lesotho', 'Liberia', 'Libya', 'Liechtenstein',
    'Lithuania', 'Luxembourg',
    'Madagascar', 'Malawi', 'Malaysia', 'Maldives', 'Mali', 'Malta',
    'Marshall Islands', 'Mauritania', 'Mauritius', 'Mexico', 'Micronesia',
    'Moldova', 'Monaco', 'Mongolia', 'Montenegro', 'Morocco', 'Mozambique',
    'Myanmar (Burma)',
    'Namibia', 'Nauru', 'Nepal', 'Netherlands', 'New Zealand', 'Nicaragua',
    'Niger', 'Nigeria', 'North Korea', 'North Macedonia', 'Norway',
    'Oman',
    'Pakistan', 'Palau', 'Palestine', 'Panama', 'Papua New Guinea', 'Paraguay',
    'Peru', 'Philippines', 'Poland', 'Portugal',
    'Qatar',
    'Romania', 'Russia', 'Rwanda',
    'Saint Kitts and Nevis', 'Saint Lucia', 'Saint Vincent and the Grenadines',
    'Samoa', 'San Marino', 'São Tomé and Príncipe', 'Saudi Arabia', 'Senegal',
    'Serbia', 'Seychelles', 'Sierra Leone', 'Singapore', 'Slovakia', 'Slovenia',
    'Solomon Islands', 'Somalia', 'South Africa', 'South Korea', 'South Sudan',
    'Spain', 'Sri Lanka', 'Sudan', 'Suriname', 'Sweden', 'Switzerland', 'Syria',
    'Taiwan', 'Tajikistan', 'Tanzania', 'Thailand', 'Timor-Leste', 'Togo',
    'Tonga', 'Trinidad and Tobago', 'Tunisia', 'Türkiye', 'Turkmenistan',
    'Tuvalu',
    'Uganda', 'Ukraine', 'United Arab Emirates', 'United Kingdom', 'Uruguay',
    'Uzbekistan',
    'Vanuatu', 'Vatican City', 'Venezuela', 'Vietnam',
    'Yemen',
    'Zambia', 'Zimbabwe',
    // Commonly needed territories & special administrative regions
    'Puerto Rico', 'Bermuda', 'Cayman Islands', 'British Virgin Islands',
    'Turks and Caicos Islands', 'Aruba', 'Curaçao', 'Gibraltar', 'Isle of Man',
    'Jersey', 'Guernsey', 'Hong Kong SAR China', 'Macau SAR China',
    'New Caledonia', 'French Polynesia',
  ];

  readonly totalValue = computed(() =>
    this.properties().reduce((s, p) => s + (p.estimatedValue ?? 0), 0));
  readonly totalImprovements = computed(() =>
    this.properties().reduce((s, p) => s + (p.totalImprovements ?? 0), 0));
  readonly totalMortgage = computed(() =>
    this.properties().reduce((s, p) => s + (p.mortgageRemaining ?? 0), 0));
  readonly totalEquity = computed(() =>
    this.properties().reduce((s, p) => s + (p.equity ?? 0), 0));
  readonly includedCount = computed(() =>
    this.properties().filter((p) => p.includeInNetWorth).length);

  // --- add-property form ---
  private static readonly EMPTY_PROPERTY: PropertyForm = {
    nickname: '', address: '', city: '', state: '', zip: '', country: 'USA', type: 'PRIMARY',
    estValue: '', purchasePrice: '', purchaseDate: '', mortgage: '', include: true,
  };

  readonly addForm = signal<PropertyForm>({ ...RealEstateComponent.EMPTY_PROPERTY });
  readonly addInclude = signal(true);

  // --- edit-property form ---
  readonly editFormId = signal<number | null>(null);
  readonly editForm = signal<PropertyForm>({ ...RealEstateComponent.EMPTY_PROPERTY });
  readonly editInclude = signal(true);

  // --- expense forms (per property; doubles as the edit-expense form) ---
  private static readonly EMPTY_EXPENSE: ExpenseForm = { date: '', category: '', description: '', amount: '' };
  readonly expenseForms = signal<Record<number, ExpenseForm>>({});
  readonly editingExpenseId = signal<number | null>(null);

  constructor() {
    this.load();
  }

  load(): void {
    forkJoin({
      properties: this.api.realEstate(),
      settings: this.api.realEstateSettings(),
    }).subscribe({
      next: ({ properties, settings }) => {
        this.properties.set(properties);
        this.settings.set(settings);
        this.loadError.set(null);
      },
      error: () => this.loadError.set('Could not load real estate — is the backend running?'),
    });
  }

  // --- net-worth master toggle ---

  toggleNetWorth(include: boolean): void {
    this.settingsBusy.set(true);
    this.api.updateRealEstateSettings(include).subscribe({
      next: (s) => {
        this.settings.set(s);
        this.settingsBusy.set(false);
        this.notifications.success(include
          ? 'Real estate equity now counts toward net worth'
          : 'Real estate removed from net worth');
      },
      error: () => {
        this.settingsBusy.set(false);
        this.saveError.set('Could not update the setting.');
      },
    });
  }

  // --- per-property include flag ---

  toggleInclude(p: RealEstateProperty, include: boolean): void {
    this.includeBusyIds.update((s) => new Set(s).add(p.id));
    this.api.setRealEstateInclude(p.id, include).subscribe({
      next: () => { this.load(); },
      error: () => {
        this.saveError.set('Could not update the property.');
        this.includeBusyIds.update((s) => { const n = new Set(s); n.delete(p.id); return n; });
      },
    });
  }

  // --- property CRUD ---

  setAdd(field: keyof PropertyForm, value: string): void {
    this.addForm.update((f) => ({ ...f, [field]: value }));
  }

  add(): void {
    const f = this.addForm();
    if (!f.address.trim()) return;
    this.busy.set(true);
    this.saveError.set(null);
    this.api.createRealEstate(this.toRequest(f, this.addInclude())).subscribe({
      next: () => {
        this.busy.set(false);
        this.addForm.set({ ...RealEstateComponent.EMPTY_PROPERTY });
        this.addInclude.set(true);
        this.load();
        this.notifications.success('Property added');
      },
      error: () => {
        this.busy.set(false);
        this.saveError.set('Could not add the property.');
      },
    });
  }

  startEdit(p: RealEstateProperty): void {
    this.editFormId.set(p.id);
    this.editForm.set({
      nickname: p.nickname ?? '',
      address: p.address,
      city: p.city ?? '',
      state: p.state ?? '',
      zip: p.zipCode ?? '',
      country: p.country ?? 'USA',
      type: p.propertyType,
      estValue: p.estimatedValue !== null ? String(p.estimatedValue) : '',
      purchasePrice: p.purchasePrice !== null ? String(p.purchasePrice) : '',
      purchaseDate: p.purchaseDate ?? '',
      mortgage: p.mortgageRemaining !== null ? String(p.mortgageRemaining) : '',
      include: p.includeInNetWorth,
    });
    this.editInclude.set(p.includeInNetWorth);
  }

  setEdit(field: keyof PropertyForm, value: string): void {
    this.editForm.update((f) => ({ ...f, [field]: value }));
  }

  saveEdit(p: RealEstateProperty): void {
    const f = this.editForm();
    if (!f.address.trim()) return;
    this.busy.set(true);
    this.saveError.set(null);
    this.api.updateRealEstate(p.id, this.toRequest(f, this.editInclude())).subscribe({
      next: () => {
        this.busy.set(false);
        this.editFormId.set(null);
        this.load();
        this.notifications.success('Property updated');
      },
      error: () => {
        this.busy.set(false);
        this.saveError.set('Could not update the property.');
      },
    });
  }

  async removeProperty(p: RealEstateProperty): Promise<void> {
    const ok = await this.notifications.confirm(
      `Remove ${(p.nickname || p.address)} and its entire improvement ledger? This cannot be undone.`,
      { confirmLabel: 'Remove', cancelLabel: 'Keep' });
    if (!ok) return;
    this.api.deleteRealEstate(p.id).subscribe({
      next: () => { this.load(); this.notifications.success('Property removed'); },
      error: () => this.notifications.error('Could not remove the property.'),
    });
  }

  // --- expense ledger ---

  expenseForm(id: number): ExpenseForm {
    return this.expenseForms()[id] ?? RealEstateComponent.EMPTY_EXPENSE;
  }

  setExpense(id: number, field: keyof ExpenseForm, value: string): void {
    this.expenseForms.update((all) => ({ ...all, [id]: { ...this.expenseForm(id), [field]: value } }));
  }

  addExpense(p: RealEstateProperty): void {
    const f = this.expenseForm(p.id);
    const amount = Number(f.amount);
    if (!f.description.trim() || Number.isNaN(amount) || amount <= 0) {
      this.saveError.set('Enter a description and a positive amount for the expense.');
      return;
    }
    this.busy.set(true);
    this.saveError.set(null);
    this.api.addRealEstateExpense(p.id, {
      description: f.description.trim(),
      category: f.category.trim() || null,
      expenseDate: f.date || null,
      amount,
    }).subscribe({
      next: () => {
        this.busy.set(false);
        this.expenseForms.update((all) => ({ ...all, [p.id]: { ...RealEstateComponent.EMPTY_EXPENSE } }));
        this.load();
      },
      error: () => {
        this.busy.set(false);
        this.saveError.set('Could not add the expense.');
      },
    });
  }

  startEditExpense(p: RealEstateProperty, e: RealEstateExpense): void {
    this.editingExpenseId.set(e.id);
    this.expenseForms.update((all) => ({
      ...all,
      [p.id]: {
        date: e.date ?? '',
        category: e.category ?? '',
        description: e.description,
        amount: String(e.amount),
      },
    }));
  }

  cancelExpenseEdit(): void {
    this.editingExpenseId.set(null);
  }

  saveExpense(p: RealEstateProperty): void {
    const expenseId = this.editingExpenseId();
    if (expenseId === null) return;
    const f = this.expenseForm(p.id);
    const amount = Number(f.amount);
    if (!f.description.trim() || Number.isNaN(amount) || amount <= 0) {
      this.saveError.set('Enter a description and a positive amount for the expense.');
      return;
    }
    this.busy.set(true);
    this.saveError.set(null);
    this.api.updateRealEstateExpense(expenseId, {
      description: f.description.trim(),
      category: f.category.trim() || null,
      expenseDate: f.date || null,
      amount,
    }).subscribe({
      next: () => {
        this.busy.set(false);
        this.editingExpenseId.set(null);
        this.expenseForms.update((all) => ({ ...all, [p.id]: { ...RealEstateComponent.EMPTY_EXPENSE } }));
        this.load();
      },
      error: () => {
        this.busy.set(false);
        this.saveError.set('Could not update the expense.');
      },
    });
  }

  async removeExpense(e: RealEstateExpense): Promise<void> {
    const ok = await this.notifications.confirm(
      `Delete this expense line ("${e.description}")?`,
      { confirmLabel: 'Delete', cancelLabel: 'Keep' });
    if (!ok) return;
    if (this.editingExpenseId() === e.id) this.editingExpenseId.set(null);
    this.api.deleteRealEstateExpense(e.id).subscribe({
      next: () => { this.load(); this.notifications.success('Expense deleted'); },
      error: () => this.notifications.error('Could not delete the expense.'),
    });
  }

  // --- helpers ---

  private toRequest(f: PropertyForm, include: boolean) {
    return {
      nickname: f.nickname.trim() || null,
      address: f.address.trim(),
      city: f.city.trim() || null,
      state: f.state.trim() || null,
      zipCode: f.zip.trim() || null,
      country: f.country.trim() || 'USA',
      propertyType: f.type,
      estimatedValue: f.estValue === '' ? null : Number(f.estValue),
      purchasePrice: f.purchasePrice === '' ? null : Number(f.purchasePrice),
      purchaseDate: f.purchaseDate || null,
      mortgageRemaining: f.mortgage === '' ? null : Number(f.mortgage),
      includeInNetWorth: include,
    };
  }

  typeLabel(propertyType: string): string {
    return propertyType === 'INVESTMENT' ? 'Investment'
      : propertyType === 'LAND' ? 'Land'
      : 'Primary residence';
  }

  locationLine(p: RealEstateProperty): string {
    const parts = [
      p.address, p.city, [p.state, p.zipCode].filter(Boolean).join(' '), p.country,
    ].filter(Boolean);
    return parts.join(' · ');
  }

  money(value: number | null | undefined): string {
    if (value === null || value === undefined) return '—';
    return value.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
}

interface PropertyForm {
  nickname: string;
  address: string;
  city: string;
  state: string;
  zip: string;
  country: string;
  type: string;
  estValue: string;
  purchasePrice: string;
  purchaseDate: string;
  mortgage: string;
  include: boolean;
}

interface ExpenseForm {
  date: string;
  category: string;
  description: string;
  amount: string;
}