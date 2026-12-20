import { Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { forkJoin } from 'rxjs';
import { ApiService } from '../../core/api.service';
import { AppTopbarComponent } from '../../core/topbar.component';
import { AuthService } from '../../core/auth.service';
import { NotificationService } from '../../core/notification.service';
import { AccountView, TransactionSummary, TransactionView } from '../../core/models';

@Component({
  selector: 'app-transactions',
  imports: [AppTopbarComponent, CommonModule, FormsModule],
  template: `
    <app-topbar />

    <main>
      <div class="filters">
        <h1>Transactions</h1>
        <div class="controls">
          <select [ngModel]="accountFilter()" (ngModelChange)="onAccountChange($event)">
            <option [ngValue]="null">All accounts</option>
            @for (account of accounts(); track account.id) {
              <option [ngValue]="account.id">
                {{ account.officialName || account.name }}{{ account.mask ? ' ··' + account.mask : '' }}
              </option>
            }
          </select>
          <input
            type="search"
            placeholder="Search merchant, category…"
            [ngModel]="search()"
            (ngModelChange)="search.set($event)"
          />
        </div>
      </div>

      <div class="type-chips">
        <button class="chip" [class.active]="typeFilter() === 'ALL'" (click)="typeFilter.set('ALL')">All</button>
        <button class="chip" [class.active]="typeFilter() === 'DEPOSIT'" (click)="typeFilter.set('DEPOSIT')">↓ Deposits</button>
        <button class="chip" [class.active]="typeFilter() === 'WITHDRAWAL'" (click)="typeFilter.set('WITHDRAWAL')">↑ Withdrawals</button>
        @if (summary(); as s) {
          <span class="flow-summary muted">
            Cash flow: <strong class="in">{{ money(s.depositsIn) }}</strong> in ·
            <strong class="out">{{ money(s.withdrawalsOut) }}</strong> out ·
            net contributed <strong>{{ money(s.netContributed) }}</strong>
          </span>
        }
      </div>

      @if (loadError()) {
        <p class="error">{{ loadError() }}</p>
      }
      @if (saveError()) {
        <p class="error">{{ saveError() }}</p>
      }

      @if (selectedManualAccount(); as acct) {
        <section class="tx-card flow-form">
          <h3>{{ editingId() !== null ? 'Edit transaction' : '+ Record a deposit / withdrawal' }}</h3>
          <div class="form-row">
            <label>Date
              <input type="date" [ngModel]="formDate()" (ngModelChange)="formDate.set($event)" />
            </label>
            <label>Type
              <select [ngModel]="formType()" (ngModelChange)="formType.set($event)">
                <option value="DEPOSIT">Deposit</option>
                <option value="WITHDRAWAL">Withdrawal</option>
              </select>
            </label>
            <label>Amount ($)
              <input type="number" step="0.01" min="0.01" [ngModel]="formAmount()" (ngModelChange)="formAmount.set($event)" placeholder="0.00" />
            </label>
            <label class="wide">Description
              <input type="text" [ngModel]="formDesc()" (ngModelChange)="formDesc.set($event)"
                     placeholder="401k contribution, distribution for taxes…" (keyup.enter)="saveForm(acct)" />
            </label>
            @if (editingId() !== null) {
              <button (click)="saveForm(acct)" [disabled]="busy()">{{ busy() ? 'Saving…' : 'Save' }}</button>
              <button class="ghost" (click)="cancelEdit()">Cancel</button>
            } @else {
              <button (click)="saveForm(acct)" [disabled]="busy()">{{ busy() ? 'Adding…' : 'Add' }}</button>
            }
          </div>
        </section>
      }

      <section class="tx-card">
        @if (filtered().length === 0 && !loadError()) {
          <p class="muted">No transactions found.</p>
        }
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Merchant / Description</th>
              <th>Account</th>
              <th>Category</th>
              <th class="right">Amount</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            @for (txn of filtered(); track txn.id) {
              <tr [class.manual-row]="txn.manual">
                <td class="nowrap">{{ txn.date }}</td>
                <td>
                  {{ txn.description || txn.merchantName || txn.name }}
                  @if (txn.txnType === 'DEPOSIT') { <span class="badge dep">↓ deposit</span> }
                  @if (txn.txnType === 'WITHDRAWAL') { <span class="badge wd">↑ withdrawal</span> }
                  @if (txn.manual) { <span class="badge man">manual</span> }
                  @if (txn.pending) { <span class="badge">pending</span> }
                </td>
                <td class="muted">{{ txn.accountName }}</td>
                <td class="muted">{{ txn.category }}</td>
                <td class="right amount" [class.negative]="txn.amount > 0" [class.positive]="txn.amount < 0">
                  {{ money(txn.amount) }}
                </td>
                <td class="right nowrap">
                  @if (txn.manual) {
                    <button class="icon-btn" title="Edit" (click)="startEdit(txn)">✎</button>
                    <button class="icon-btn danger" title="Delete" (click)="remove(txn)">✕</button>
                  } @else {
                    <button class="icon-btn dep" title="Mark as deposit" (click)="setType(txn, 'DEPOSIT')">↓</button>
                    <button class="icon-btn wd" title="Mark as withdrawal" (click)="setType(txn, 'WITHDRAWAL')">↑</button>
                    @if (txn.txnTypeExplicit) {
                      <button class="icon-btn" title="Clear type (back to automatic)" (click)="setType(txn, null)">↺</button>
                    }
                  }
                </td>
              </tr>
            }
          </tbody>
        </table>
        <p class="muted count">{{ filtered().length }} shown</p>
      </section>
    </main>
  `,
  styles: `
    :host { display: block; padding: 1rem 1.5rem 3rem; }
    .filters { display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap; margin-bottom: 0.75rem; }
    h1 { font-size: 1.3rem; margin: 0; }
    h3 { font-size: 0.9rem; margin: 0 0 0.6rem; }
    .controls { display: flex; gap: 0.75rem; flex-wrap: wrap; }
    select, input {
      padding: 0.5rem 0.7rem; border: 1px solid var(--border); border-radius: 8px;
      font-size: 0.9rem; background: var(--surface);
    }
    .type-chips { display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 1rem; }
    .chip {
      padding: 0.3rem 0.75rem; border: 1px solid var(--border); border-radius: 999px;
      background: var(--surface); color: var(--muted); font-size: 0.8rem; cursor: pointer;
    }
    .chip:hover { border-color: var(--accent); color: var(--accent); }
    .chip.active { border-color: var(--accent); color: var(--accent); background: rgb(var(--accent-rgb) / 0.08); font-weight: 700; }
    .flow-summary { font-size: 0.82rem; margin-left: 0.5rem; }
    .flow-summary .in { color: #16a34a; }
    .flow-summary .out { color: var(--danger); }
    .tx-card {
      background: var(--surface); border-radius: 12px; padding: 0.5rem 1.25rem 1rem;
      box-shadow: 0 2px 12px rgb(0 0 0 / 0.06); margin-bottom: 1rem;
    }
    .flow-form { border: 1px solid rgb(var(--accent-rgb) / 0.35); padding: 0.75rem 1.25rem 1rem; }
    .form-row { display: flex; gap: 0.6rem; flex-wrap: wrap; align-items: end; }
    .form-row label { display: flex; flex-direction: column; gap: 0.2rem; font-size: 0.75rem; color: var(--muted); }
    .form-row input[type="number"] { width: 7rem; }
    .form-row label.wide input { width: 18rem; }
    .form-row button {
      padding: 0.5rem 1rem; border: none; border-radius: 8px; background: var(--accent);
      color: var(--on-accent); font-size: 0.85rem; cursor: pointer;
    }
    .form-row button:disabled { opacity: 0.5; cursor: default; }
    /* Phone: stack the record-form fields full-width inside the card instead
       of fixed-width inputs hanging out of position */
    @media (max-width: 899px) {
      .form-row label, .form-row label input, .form-row label select,
      .form-row label.wide input, .form-row input[type="number"],
      .form-row button { width: 100%; }
    }
    table { width: 100%; border-collapse: collapse; }
    th, td { text-align: left; padding: 0.55rem 0.4rem; border-bottom: 1px solid var(--border); font-size: 0.92rem; }
    th { color: var(--muted); font-size: 0.78rem; text-transform: uppercase; }
    tr.manual-row td { background: rgb(var(--accent-rgb) / 0.04); }
    .right { text-align: right; }
    .nowrap { white-space: nowrap; }
    .amount { font-variant-numeric: tabular-nums; font-weight: 600; }
    /* Plaid convention: positive = money out (debit), negative = money in */
    .amount.negative { color: var(--loss); }
    .amount.positive { color: var(--gain); }
    .muted { color: var(--muted); }
    .count { font-size: 0.8rem; margin: 0.6rem 0 0; }
    .error { color: var(--danger); }
    .badge {
      font-size: 0.7rem; background: #fef3c7; color: #92400e;
      border-radius: 999px; padding: 0.1rem 0.5rem; margin-left: 0.4rem;
    }
    .badge.dep { background: #dcfce7; color: #166534; }
    .badge.wd { background: #fee2e2; color: #991b1b; }
    .badge.man { background: #e0e7ff; color: #3730a3; }
    .icon-btn {
      background: none; border: none; cursor: pointer; color: var(--muted);
      font-size: 0.9rem; padding: 0.1rem 0.35rem;
    }
    .icon-btn:hover { color: var(--accent); }
    .icon-btn.dep:hover { color: #16a34a; }
    .icon-btn.wd:hover { color: var(--danger); }
    .icon-btn.danger:hover { color: var(--danger); }
    button.ghost {
      padding: 0.35rem 0.8rem; border: 1px solid var(--accent); border-radius: 8px;
      background: none; color: var(--accent); cursor: pointer; font-size: 0.85rem;
    }
  `,
})
export class TransactionsComponent {
  protected readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly notifications = inject(NotificationService);

  readonly transactions = signal<TransactionView[]>([]);
  readonly accounts = signal<AccountView[]>([]);
  readonly search = signal('');
  readonly loadError = signal<string | null>(null);
  readonly saveError = signal<string | null>(null);
  readonly busy = signal(false);
  readonly summary = signal<TransactionSummary | null>(null);
  readonly typeFilter = signal<'ALL' | 'DEPOSIT' | 'WITHDRAWAL'>('ALL');

  /** Selected account filter — must be a signal: the computed below depends on it. */
  readonly accountFilter = signal<number | null>(null);

  // --- manual deposit/withdrawal form ---
  readonly formDate = signal('');
  readonly formType = signal<'DEPOSIT' | 'WITHDRAWAL'>('DEPOSIT');
  readonly formAmount = signal<string | number>('');
  readonly formDesc = signal('');
  readonly editingId = signal<number | null>(null);

  /** The manually tracked account currently selected, if any — the form only makes sense there. */
  readonly selectedManualAccount = computed<AccountView | null>(() => {
    const id = this.accountFilter();
    if (id === null) return null;
    return this.accounts().find((a) => a.id === id && a.source === 'MANUAL') ?? null;
  });

  constructor() {
    const qp = this.route.snapshot.queryParamMap.get('accountId');
    this.accountFilter.set(qp ? Number(qp) : null);
  }

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loadError.set(null);
    const accountId = this.accountFilter();
    forkJoin({
      // accountsAll: the ledger includes hidden accounts' transactions, so the
      // filter dropdown must offer every account, not just visible ones
      accounts: this.api.accountsAll(),
      txns: this.api.transactions(accountId, 200),
      summary: this.api.transactionSummary(accountId),
    }).subscribe({
      next: ({ accounts, txns, summary }) => {
        this.accounts.set(accounts);
        this.transactions.set(txns);
        this.summary.set(summary);
      },
      error: () => this.loadError.set('Could not load transactions. Is the backend running?'),
    });
  }

  onAccountChange(value: number | null): void {
    this.accountFilter.set(value);
    this.cancelEdit();
    this.load();
  }

  filtered(): TransactionView[] {
    let list = this.transactions();
    const type = this.typeFilter();
    if (type !== 'ALL') list = list.filter((t) => t.txnType === type);
    const q = this.search().trim().toLowerCase();
    if (!q) return list;
    return list.filter((t) =>
      [t.name, t.merchantName, t.category, t.accountName, t.description]
        .filter(Boolean)
        .some((field) => (field as string).toLowerCase().includes(q)),
    );
  }

  // --- manual deposit/withdrawal CRUD ---

  saveForm(acct: AccountView): void {
    const amount = Number(this.formAmount());
    if (!this.formAmount() || Number.isNaN(amount) || amount <= 0) {
      this.saveError.set('Enter a positive amount.');
      return;
    }
    this.busy.set(true);
    this.saveError.set(null);
    const id = this.editingId();
    const call = id !== null
      ? this.api.updateTransaction(id, {
          txnType: this.formType(),
          amount,
          date: this.formDate() || null,
          description: this.formDesc().trim() || null,
        })
      : this.api.addTransaction({
          accountId: acct.id,
          txnType: this.formType(),
          amount,
          date: this.formDate() || null,
          description: this.formDesc().trim() || null,
        });
    call.subscribe({
      next: () => {
        this.busy.set(false);
        this.cancelEdit();
        this.load();
        this.notifications.success(id !== null ? 'Transaction updated' : 'Transaction recorded');
      },
      error: () => {
        this.busy.set(false);
        this.saveError.set('Could not save the transaction.');
      },
    });
  }

  startEdit(txn: TransactionView): void {
    this.editingId.set(txn.id);
    this.formDate.set(txn.date);
    this.formType.set(txn.txnType === 'WITHDRAWAL' ? 'WITHDRAWAL' : 'DEPOSIT');
    this.formAmount.set(Math.abs(txn.amount));
    this.formDesc.set(txn.description ?? '');
    this.saveError.set(null);
  }

  cancelEdit(): void {
    this.editingId.set(null);
    this.formDate.set('');
    this.formType.set('DEPOSIT');
    this.formAmount.set('');
    this.formDesc.set('');
  }

  async remove(txn: TransactionView): Promise<void> {
    const ok = await this.notifications.confirm(
      `Delete this ${txn.txnType === 'WITHDRAWAL' ? 'withdrawal' : 'deposit'} ("${txn.description || txn.name}")?`,
      { confirmLabel: 'Delete', cancelLabel: 'Keep' });
    if (!ok) return;
    if (this.editingId() === txn.id) this.cancelEdit();
    this.api.deleteTransaction(txn.id).subscribe({
      next: () => { this.load(); this.notifications.success('Transaction deleted'); },
      error: () => this.notifications.error('Could not delete the transaction.'),
    });
  }

  /** Mark/unmark a Plaid row's cash-flow type (manual rows are edited via the form). */
  setType(txn: TransactionView, type: 'DEPOSIT' | 'WITHDRAWAL' | null): void {
    this.api.setTransactionType(txn.id, type).subscribe({
      next: () => {
        this.load();
        this.notifications.success(type
          ? `Marked as ${type.toLowerCase()}`
          : 'Type cleared — back to automatic detection');
      },
      error: () => this.saveError.set('Could not update the transaction type.'),
    });
  }

  money(value: number): string {
    // Plaid: positive amount = money out of the account
    const signed = -value;
    return (signed < 0 ? '-' : '+') +
      Math.abs(signed).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
  }
}