import { Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../../core/api.service';
import { NotificationService } from '../../core/notification.service';
import { AppTopbarComponent } from '../../core/topbar.component';
import { LedgerBook, LedgerEntry } from '../../core/models';

/**
 * Generic Plaid-free ledger: user-created books (checking, cash wallet, side
 * hustle, …) with a running-balance register of income/expense entries.
 * Included books' balances count toward net worth.
 */
@Component({
  selector: 'app-ledger',
  imports: [AppTopbarComponent, CommonModule, FormsModule],
  template: `
    <app-topbar />

    <main>
      <h1>Ledger</h1>
      <p class="muted note">
        A simple checkbook that needs no Plaid — create a book for anything (checking account,
        cash wallet, side hustle…), record income and expenses, and watch the running balance.
        Books flagged <strong>in net worth</strong> contribute their balance to the Dashboard totals.
      </p>

      @if (loadError()) { <p class="error">{{ loadError() }}</p> }
      @if (saveError()) { <p class="error">{{ saveError() }}</p> }

      @if (books().length) {
        <section class="table-card summary">
          <div class="stats">
            <div class="stat">
              <span class="stat-label">Books</span>
              <span class="stat-value">{{ books().length }}</span>
            </div>
            <div class="stat">
              <span class="stat-label">Total balance</span>
              <span class="stat-value big">{{ money(totalBalance()) }}</span>
            </div>
            <div class="stat">
              <span class="stat-label">In net worth</span>
              <span class="stat-value big">{{ money(includedBalance()) }}</span>
            </div>
          </div>
        </section>
      }

      @for (b of books(); track b.id) {
        <section class="table-card book-card">
          <div class="book-head">
            <div>
              <h2>
                {{ b.name }}
                <span class="kind-badge">{{ b.kind }}</span>
              </h2>
              <div class="book-stats">
                <span class="muted small">balance <strong>{{ money(b.balance) }}</strong></span>
                <span class="muted small">opening <strong>{{ money(b.openingBalance) }}</strong>
                  @if (b.openingDate) { <span class="faint">({{ b.openingDate }})</span> }</span>
                <span class="muted small">{{ b.entries.length }} entries</span>
              </div>
              @if (b.notes) { <div class="muted small notes">{{ b.notes }}</div> }
            </div>
            <div class="book-actions">
              <label class="include-toggle" title="Count this book's balance in net worth">
                <input type="checkbox" [checked]="b.includeInNetWorth"
                       [disabled]="includeBusyIds().has(b.id)"
                       (change)="toggleInclude(b, $any($event.target).checked)" />
                in net worth
              </label>
              <button class="icon-btn" title="Edit book" (click)="startEditBook(b)">✎</button>
              <button class="icon-btn danger" title="Remove book and its entries" (click)="removeBook(b)">✕</button>
            </div>
          </div>

          @if (editBookId() === b.id) {
            <div class="edit-form">
              <h4>Book details</h4>
              <label>Name
                <input type="text" [ngModel]="editBookForm().name" (ngModelChange)="setEditBook('name', $event)" />
              </label>
              <label>Kind
                <input type="text" list="ledger-kinds" [ngModel]="editBookForm().kind" (ngModelChange)="setEditBook('kind', $event)" />
              </label>
              <label>Opening balance ($)
                <input type="number" step="0.01" [ngModel]="editBookForm().opening" (ngModelChange)="setEditBook('opening', $event)" placeholder="0.00" />
              </label>
              <label>Opening date
                <input type="date" [ngModel]="editBookForm().openingDate" (ngModelChange)="setEditBook('openingDate', $event)" />
              </label>
              <label class="wide">Notes
                <input type="text" [ngModel]="editBookForm().notes" (ngModelChange)="setEditBook('notes', $event)" placeholder="optional" />
              </label>
              <label class="check">
                <input type="checkbox" [checked]="editBookInclude()" (change)="editBookInclude.set($any($event.target).checked)" />
                Include in net worth
              </label>
              <div class="edit-buttons">
                <button (click)="saveEditBook(b)" [disabled]="busy() || !editBookForm().name.trim()">Save</button>
                <button class="cancel" (click)="editBookId.set(null)">Cancel</button>
              </div>
            </div>
          }

          @if (b.entries.length) {
            <table class="register">
              <thead>
                <tr>
                  <th>Date</th><th>Description</th><th>Category</th>
                  <th class="right">Amount</th><th class="right">Balance</th><th></th>
                </tr>
              </thead>
              <tbody>
                @for (e of runningEntries(b); track e.entry.id) {
                  <tr>
                    <td class="nowrap">{{ e.entry.date }}</td>
                    <td>{{ e.entry.description }}</td>
                    <td class="muted">{{ e.entry.category || '—' }}</td>
                    <td class="right num" [class.positive]="e.entry.amount >= 0" [class.negative]="e.entry.amount < 0">
                      {{ signedMoney(e.entry.amount) }}
                    </td>
                    <td class="right num strong">{{ money(e.balanceAfter) }}</td>
                    <td class="right">
                      <button class="icon-btn" title="Edit entry" (click)="startEditEntry(b, e.entry)">✎</button>
                      <button class="icon-btn danger" title="Delete entry" (click)="removeEntry(e.entry)">✕</button>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          } @else {
            <p class="muted small">No entries yet — record the first one below.</p>
          }

          <div class="entry-form">
            <h4>{{ editingEntryId() ? 'Edit entry' : '+ Entry' }}</h4>
            <label>Date
              <input type="date" [ngModel]="entryForm(b.id).date" (ngModelChange)="setEntry(b.id, 'date', $event)" />
            </label>
            <label class="wide">Description
              <input type="text" [ngModel]="entryForm(b.id).description"
                     (ngModelChange)="setEntry(b.id, 'description', $event)" placeholder="Groceries, paycheck…" />
            </label>
            <label>Category
              <input type="text" list="ledger-categories" [ngModel]="entryForm(b.id).category"
                     (ngModelChange)="setEntry(b.id, 'category', $event)" placeholder="optional" />
            </label>
            <label>Direction
              <select [ngModel]="entryForm(b.id).direction" (ngModelChange)="setEntry(b.id, 'direction', $event)">
                <option value="in">Money in (+)</option>
                <option value="out">Money out (−)</option>
              </select>
            </label>
            <label>Amount ($)
              <input type="number" step="0.01" min="0" [ngModel]="entryForm(b.id).amount"
                     (ngModelChange)="setEntry(b.id, 'amount', $event)" placeholder="0.00" />
            </label>
            @if (editingEntryId()) {
              <button (click)="saveEntry(b)" [disabled]="busy()">Save changes</button>
              <button class="cancel" (click)="cancelEntryEdit()">Cancel</button>
            } @else {
              <button (click)="addEntry(b)" [disabled]="busy()">Add</button>
            }
          </div>
        </section>
      }

      <datalist id="ledger-kinds">
        @for (k of kinds; track k) { <option [value]="k"></option> }
      </datalist>
      <datalist id="ledger-categories">
        @for (c of categories; track c) { <option [value]="c"></option> }
      </datalist>

      <section class="table-card">
        <h3>Add a book</h3>
        <div class="add-grid">
          <label>Name *
            <input type="text" [ngModel]="addForm().name" (ngModelChange)="setAdd('name', $event)" placeholder="Checking, Cash wallet…" />
          </label>
          <label>Kind
            <input type="text" list="ledger-kinds" [ngModel]="addForm().kind" (ngModelChange)="setAdd('kind', $event)" placeholder="Checking" />
          </label>
          <label>Opening balance ($)
            <input type="number" step="0.01" [ngModel]="addForm().opening" (ngModelChange)="setAdd('opening', $event)" placeholder="0.00" />
          </label>
          <label>Opening date
            <input type="date" [ngModel]="addForm().openingDate" (ngModelChange)="setAdd('openingDate', $event)" />
          </label>
          <label class="wide">Notes
            <input type="text" [ngModel]="addForm().notes" (ngModelChange)="setAdd('notes', $event)" placeholder="optional" />
          </label>
          <label class="check">
            <input type="checkbox" [checked]="addInclude()" (change)="addInclude.set($any($event.target).checked)" />
            Include in net worth
          </label>
        </div>
        <div class="add-actions">
          <button (click)="addBook()" [disabled]="busy() || !addForm().name.trim()">Add book</button>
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
    .table-card {
      background: var(--surface); border-radius: 12px; padding: 0.75rem 1.25rem 1rem;
      box-shadow: 0 2px 12px rgb(0 0 0 / 0.06); margin-bottom: 1.25rem;
    }
    .stats { display: flex; gap: 2.5rem; flex-wrap: wrap; padding: 0.5rem 0; }
    .stat { display: flex; flex-direction: column; gap: 0.15rem; }
    .stat-label { font-size: 0.72rem; text-transform: uppercase; color: var(--muted); }
    .stat-value { font-size: 1rem; font-weight: 700; font-variant-numeric: tabular-nums; }
    .stat-value.big { font-size: 1.3rem; }
    .book-head {
      display: flex; justify-content: space-between; align-items: start; gap: 1rem;
      padding: 0.35rem 0 0.5rem;
    }
    .book-head h2 { font-size: 1.05rem; margin: 0 0 0.2rem; display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; }
    .kind-badge {
      display: inline-block; padding: 0.08rem 0.55rem; border-radius: 999px;
      font-size: 0.62rem; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase;
      color: #1e40af; background: #dbeafe;
    }
    .book-stats { display: flex; gap: 1.1rem; flex-wrap: wrap; align-items: baseline; }
    .notes { margin-top: 0.2rem; }
    .book-actions { display: flex; align-items: center; gap: 0.6rem; white-space: nowrap; }
    .include-toggle { display: flex; align-items: center; gap: 0.3rem; font-size: 0.75rem; color: var(--muted); cursor: pointer; }
    .faint { opacity: 0.7; }
    table { width: 100%; border-collapse: collapse; }
    th, td { text-align: left; padding: 0.45rem 0.4rem; border-bottom: 1px solid var(--border); font-size: 0.88rem; }
    th { color: var(--muted); font-size: 0.7rem; text-transform: uppercase; }
    .right { text-align: right; }
    .num { font-variant-numeric: tabular-nums; }
    .strong { font-weight: 700; }
    .positive { color: var(--gain); }
    .negative { color: var(--loss); }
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
    .entry-form label.wide input, .edit-form label.wide input, .add-grid label.wide input { width: 15rem; }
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
    .add-grid input { padding: 0.45rem 0.6rem; font-size: 0.9rem; }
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
export class LedgerComponent {
  private readonly api = inject(ApiService);
  private readonly notifications = inject(NotificationService);

  readonly books = signal<LedgerBook[]>([]);
  readonly loadError = signal<string | null>(null);
  readonly saveError = signal<string | null>(null);
  readonly busy = signal(false);
  readonly includeBusyIds = signal<Set<number>>(new Set());

  readonly kinds = ['Checking', 'Savings', 'Cash', 'Credit', 'Side hustle', 'Other'];
  readonly categories = [
    'Salary', 'Groceries', 'Rent / Mortgage', 'Utilities', 'Dining', 'Gas',
    'Insurance', 'Medical', 'Entertainment', 'Subscriptions', 'Transfer',
    'Savings', 'Refund', 'Other',
  ];

  readonly totalBalance = computed(() => this.books().reduce((s, b) => s + (b.balance ?? 0), 0));
  readonly includedBalance = computed(() =>
    this.books().reduce((s, b) => s + (b.includeInNetWorth ? (b.balance ?? 0) : 0), 0));

  // --- add-book form ---
  private static readonly EMPTY_BOOK: BookForm = {
    name: '', kind: '', opening: '', openingDate: '', notes: '',
  };
  readonly addForm = signal<BookForm>({ ...LedgerComponent.EMPTY_BOOK });
  readonly addInclude = signal(true);

  // --- edit-book form ---
  readonly editBookId = signal<number | null>(null);
  readonly editBookForm = signal<BookForm>({ ...LedgerComponent.EMPTY_BOOK });
  readonly editBookInclude = signal(true);

  // --- entry forms (per book; doubles as the edit-entry form) ---
  private static readonly EMPTY_ENTRY: EntryForm = { date: '', description: '', category: '', amount: '', direction: 'out' };
  readonly entryForms = signal<Record<number, EntryForm>>({});
  readonly editingEntryId = signal<number | null>(null);

  constructor() {
    this.load();
  }

  load(): void {
    this.api.ledgerBooks().subscribe({
      next: (list) => { this.books.set(list); this.loadError.set(null); },
      error: () => this.loadError.set('Could not load ledger — is the backend running?'),
    });
  }

  /** Entries with running balance computed oldest→newest, displayed newest-first. */
  runningEntries(b: LedgerBook): { entry: LedgerEntry; balanceAfter: number }[] {
    const ascending = [...b.entries].sort((x, y) =>
      x.date === y.date ? x.id - y.id : x.date.localeCompare(y.date));
    let run = b.openingBalance ?? 0;
    const withBalance = ascending.map((entry) => {
      run += entry.amount;
      return { entry, balanceAfter: run };
    });
    return withBalance.reverse();
  }

  // --- net-worth include toggle ---

  toggleInclude(b: LedgerBook, include: boolean): void {
    this.includeBusyIds.update((s) => new Set(s).add(b.id));
    this.api.setLedgerBookInclude(b.id, include).subscribe({
      next: () => { this.load(); },
      error: () => {
        this.saveError.set('Could not update the book.');
        this.includeBusyIds.update((s) => { const n = new Set(s); n.delete(b.id); return n; });
      },
    });
  }

  // --- book CRUD ---

  setAdd(field: keyof BookForm, value: string): void {
    this.addForm.update((f) => ({ ...f, [field]: value }));
  }

  addBook(): void {
    const f = this.addForm();
    if (!f.name.trim()) return;
    this.busy.set(true);
    this.saveError.set(null);
    this.api.createLedgerBook(this.toBookRequest(f, this.addInclude())).subscribe({
      next: () => {
        this.busy.set(false);
        this.addForm.set({ ...LedgerComponent.EMPTY_BOOK });
        this.addInclude.set(true);
        this.load();
        this.notifications.success('Book created');
      },
      error: () => {
        this.busy.set(false);
        this.saveError.set('Could not create the book.');
      },
    });
  }

  startEditBook(b: LedgerBook): void {
    this.editBookId.set(b.id);
    this.editBookForm.set({
      name: b.name,
      kind: b.kind ?? '',
      opening: String(b.openingBalance ?? 0),
      openingDate: b.openingDate ?? '',
      notes: b.notes ?? '',
    });
    this.editBookInclude.set(b.includeInNetWorth);
  }

  setEditBook(field: keyof BookForm, value: string): void {
    this.editBookForm.update((f) => ({ ...f, [field]: value }));
  }

  saveEditBook(b: LedgerBook): void {
    const f = this.editBookForm();
    if (!f.name.trim()) return;
    this.busy.set(true);
    this.saveError.set(null);
    this.api.updateLedgerBook(b.id, this.toBookRequest(f, this.editBookInclude())).subscribe({
      next: () => {
        this.busy.set(false);
        this.editBookId.set(null);
        this.load();
        this.notifications.success('Book updated');
      },
      error: () => {
        this.busy.set(false);
        this.saveError.set('Could not update the book.');
      },
    });
  }

  async removeBook(b: LedgerBook): Promise<void> {
    const ok = await this.notifications.confirm(
      `Remove "${b.name}" and its ${b.entries.length} entr${b.entries.length === 1 ? 'y' : 'ies'}? This cannot be undone.`,
      { confirmLabel: 'Remove', cancelLabel: 'Keep' });
    if (!ok) return;
    if (this.editBookId() === b.id) this.editBookId.set(null);
    this.api.deleteLedgerBook(b.id).subscribe({
      next: () => { this.load(); this.notifications.success('Book removed'); },
      error: () => this.notifications.error('Could not remove the book.'),
    });
  }

  // --- entry CRUD ---

  entryForm(id: number): EntryForm {
    return this.entryForms()[id] ?? LedgerComponent.EMPTY_ENTRY;
  }

  setEntry(id: number, field: keyof EntryForm, value: string): void {
    this.entryForms.update((all) => ({ ...all, [id]: { ...this.entryForm(id), [field]: value } }));
  }

  addEntry(b: LedgerBook): void {
    const f = this.entryForm(b.id);
    const amount = Number(f.amount);
    if (!f.description.trim() || !f.amount || Number.isNaN(amount) || amount <= 0) {
      this.saveError.set('Enter a description and a positive amount.');
      return;
    }
    const signed = f.direction === 'in' ? amount : -amount;
    this.submitEntry(b, {
      description: f.description.trim(),
      category: f.category.trim() || null,
      entryDate: f.date || null,
      amount: signed,
    });
  }

  startEditEntry(b: LedgerBook, e: LedgerEntry): void {
    this.editingEntryId.set(e.id);
    this.entryForms.update((all) => ({
      ...all,
      [b.id]: {
        date: e.date ?? '',
        description: e.description,
        category: e.category ?? '',
        amount: String(Math.abs(e.amount)),
        direction: e.amount >= 0 ? 'in' : 'out',
      },
    }));
  }

  cancelEntryEdit(): void {
    this.editingEntryId.set(null);
  }

  saveEntry(b: LedgerBook): void {
    const entryId = this.editingEntryId();
    if (entryId === null) return;
    const f = this.entryForm(b.id);
    const amount = Number(f.amount);
    if (!f.description.trim() || !f.amount || Number.isNaN(amount) || amount <= 0) {
      this.saveError.set('Enter a description and a positive amount.');
      return;
    }
    const signed = f.direction === 'in' ? amount : -amount;
    this.submitEntry(b, {
      description: f.description.trim(),
      category: f.category.trim() || null,
      entryDate: f.date || null,
      amount: signed,
    }, entryId);
  }

  private submitEntry(b: LedgerBook, body: {
    description: string; category: string | null; entryDate: string | null; amount: number;
  }, entryId?: number): void {
    this.busy.set(true);
    this.saveError.set(null);
    const call = entryId != null
      ? this.api.updateLedgerEntry(entryId, body)
      : this.api.addLedgerEntry(b.id, body);
    call.subscribe({
      next: () => {
        this.busy.set(false);
        this.editingEntryId.set(null);
        this.entryForms.update((all) => ({ ...all, [b.id]: { ...LedgerComponent.EMPTY_ENTRY } }));
        this.load();
      },
      error: () => {
        this.busy.set(false);
        this.saveError.set('Could not save the entry.');
      },
    });
  }

  async removeEntry(e: LedgerEntry): Promise<void> {
    const ok = await this.notifications.confirm(
      `Delete this entry ("${e.description}")?`,
      { confirmLabel: 'Delete', cancelLabel: 'Keep' });
    if (!ok) return;
    if (this.editingEntryId() === e.id) this.editingEntryId.set(null);
    this.api.deleteLedgerEntry(e.id).subscribe({
      next: () => { this.load(); this.notifications.success('Entry deleted'); },
      error: () => this.notifications.error('Could not delete the entry.'),
    });
  }

  // --- helpers ---

  private toBookRequest(f: BookForm, include: boolean) {
    return {
      name: f.name.trim(),
      kind: f.kind.trim() || null,
      openingBalance: f.opening === '' ? 0 : Number(f.opening),
      openingDate: f.openingDate || null,
      notes: f.notes.trim() || null,
      includeInNetWorth: include,
    };
  }

  money(value: number | null | undefined): string {
    if (value === null || value === undefined) return '—';
    return value.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
  }

  signedMoney(value: number | null | undefined): string {
    if (value === null || value === undefined) return '—';
    return (value >= 0 ? '+' : '−') +
      Math.abs(value).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
  }
}

interface BookForm {
  name: string;
  kind: string;
  opening: string;
  openingDate: string;
  notes: string;
}

interface EntryForm {
  date: string;
  description: string;
  category: string;
  amount: string;
  direction: string;
}