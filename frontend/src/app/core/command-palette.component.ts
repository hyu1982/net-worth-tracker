import { Component, ElementRef, HostListener, computed, effect, inject, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';

interface Cmd {
  path: string;
  label: string;
  icon: string;
}

/**
 * Ctrl+K (or ⌘K) command palette — fuzzy-ish jump-to-page over every route.
 * Arrow keys + Enter to navigate, Esc to close. Rendered at app root so it
 * works from any page.
 */
@Component({
  selector: 'app-command-palette',
  template: `
    @if (open()) {
      <div class="cp-backdrop" (click)="close()">
        <div class="cp-panel" (click)="$event.stopPropagation()">
          <input #cpInput class="cp-input" type="text" placeholder="Jump to page…"
                 autocomplete="off" spellcheck="false"
                 [value]="query()" (input)="query.set($any($event.target).value)"
                 (keydown)="onKeydown($event)" />
          <div class="cp-list">
            @for (c of results(); track c.path; let i = $index) {
              <button type="button" class="cp-item" [class.sel]="i === selected()"
                      (click)="go(c)" (mouseenter)="selected.set(i)">
                <span class="cp-icon">{{ c.icon }}</span>
                <span class="cp-label">{{ c.label }}</span>
                <span class="cp-path">{{ c.path }}</span>
              </button>
            } @empty {
              <p class="cp-empty">No matching pages</p>
            }
          </div>
          <p class="cp-hint">↑↓ navigate · Enter open · Esc close · Ctrl+K toggle</p>
        </div>
      </div>
    }
  `,
  styles: `
    .cp-backdrop {
      position: fixed; inset: 0; z-index: 4000;
      background: rgb(0 0 0 / 0.45);
      display: flex; justify-content: center; align-items: flex-start;
      padding-top: 14vh;
    }
    .cp-panel {
      width: min(30rem, 92vw); background: var(--surface);
      border: 1px solid var(--border); border-radius: 12px;
      box-shadow: 0 12px 40px rgb(0 0 0 / 0.3); overflow: hidden;
    }
    .cp-input {
      width: 100%; box-sizing: border-box; padding: 0.8rem 1rem;
      border: none; border-bottom: 1px solid var(--border);
      background: none; color: var(--text, inherit);
      font-size: 1rem; outline: none;
    }
    .cp-list { max-height: 46vh; overflow-y: auto; padding: 0.4rem; }
    .cp-item {
      display: flex; align-items: center; gap: 0.6rem; width: 100%;
      padding: 0.5rem 0.6rem; border: none; border-radius: 8px;
      background: none; color: inherit; cursor: pointer; text-align: left;
      font-size: 0.92rem;
    }
    .cp-item.sel { background: var(--nav-hover, rgb(var(--accent-rgb) / 0.12)); }
    .cp-icon { width: 1.4rem; text-align: center; }
    .cp-label { font-weight: 600; }
    .cp-path { margin-left: auto; color: var(--muted); font-size: 0.75rem; }
    .cp-empty { color: var(--muted); text-align: center; padding: 1rem; font-size: 0.9rem; }
    .cp-hint {
      margin: 0; padding: 0.5rem 1rem; border-top: 1px solid var(--border);
      color: var(--muted); font-size: 0.72rem;
    }
  `,
})
export class CommandPaletteComponent {
  private readonly router = inject(Router);

  private static readonly COMMANDS: Cmd[] = [
    { path: '/dashboard', label: 'Dashboard', icon: '▦' },
    { path: '/transactions', label: 'Transactions', icon: '⇄' },
    { path: '/investments', label: 'Investments — Overview', icon: '📈' },
    { path: '/investments/live-snapshot', label: 'Investments — Live Snapshot', icon: '📡' },
    { path: '/investments/allocation', label: 'Investments — Allocation', icon: '🧭' },
    { path: '/investments/growth', label: 'Investments — Growth', icon: '📊' },
    { path: '/investments/breakdown', label: 'Investments — Daily breakdown', icon: '🗓' },
    { path: '/investments/daily-check', label: 'Investments — Daily check list', icon: '✅' },
    { path: '/investments/dividends', label: 'Investments — Dividend income', icon: '💰' },
    { path: '/investments/unrealized', label: 'Investments — Unrealized', icon: '🌱' },
    { path: '/investments/realized', label: 'Investments — Realized', icon: '💸' },
    { path: '/investments/options', label: 'Investments — Options', icon: '🎛' },
    { path: '/metals/growth', label: 'Metals — Growth', icon: '🥇' },
    { path: '/metals/breakdown', label: 'Metals — Breakdown', icon: '⚖️' },
    { path: '/crypto/growth', label: 'Crypto — Growth', icon: '🪙' },
    { path: '/crypto/breakdown', label: 'Crypto — Breakdown', icon: '🧊' },
    { path: '/real-estate', label: 'Real Estate', icon: '🏠' },
    { path: '/other-assets', label: 'Other Assets', icon: '📦' },
    { path: '/ledger', label: 'Ledger', icon: '📒' },
    { path: '/sales-history', label: 'Sales', icon: '🧾' },
    { path: '/portfolios', label: 'Portfolios', icon: '💼' },
    { path: '/tracking', label: 'Tracking', icon: '🎯' },
    { path: '/stock-ledger', label: 'Stock Ledger', icon: '📇' },
    { path: '/plaid', label: 'Plaid Sync', icon: '🔗' },
    { path: '/sync-logs', label: 'Sync Logs', icon: '🗂' },
    { path: '/import', label: 'Import', icon: '📥' },
    { path: '/faq', label: 'Help & FAQ', icon: '❓' },
    { path: '/about', label: 'About', icon: 'ℹ️' },
    { path: '/profile', label: 'Profile', icon: '👤' },
  ];

  readonly open = signal(false);
  readonly query = signal('');
  readonly selected = signal(0);

  private readonly inputRef = viewChild<ElementRef<HTMLInputElement>>('cpInput');

  readonly results = computed(() => {
    const q = this.query().trim().toLowerCase();
    const all = CommandPaletteComponent.COMMANDS;
    const matched = q
      ? all.filter((c) => c.label.toLowerCase().includes(q) || c.path.toLowerCase().includes(q))
      : all;
    return matched.slice(0, 12);
  });

  constructor() {
    // Focus the input whenever the palette opens.
    effect(() => {
      if (this.open()) {
        queueMicrotask(() => this.inputRef()?.nativeElement.focus());
      }
    });
  }

  @HostListener('document:keydown.control.k', ['$event'])
  @HostListener('document:keydown.meta.k', ['$event'])
  onCtrlK(event: Event): void {
    event.preventDefault();
    if (this.open()) this.close();
    else this.show();
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.open()) this.close();
  }

  show(): void {
    this.query.set('');
    this.selected.set(0);
    this.open.set(true);
  }

  close(): void {
    this.open.set(false);
  }

  onKeydown(event: KeyboardEvent): void {
    const count = this.results().length;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      this.selected.update((s) => (count ? (s + 1) % count : 0));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      this.selected.update((s) => (count ? (s - 1 + count) % count : 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const cmd = this.results()[this.selected()];
      if (cmd) this.go(cmd);
    }
  }

  go(cmd: Cmd): void {
    this.close();
    this.router.navigate([cmd.path]);
  }
}