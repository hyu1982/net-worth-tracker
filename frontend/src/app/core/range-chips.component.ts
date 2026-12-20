import { Component, output, signal } from '@angular/core';

/**
 * Robinhood-style date-range preset chips: 1D 1W 1M 3M 6M YTD 1Y 5Y All.
 * Emits {from, to} ISO dates when a chip is picked.
 */
@Component({
  selector: 'app-range-chips',
  template: `
    <div class="chips">
      @for (p of presets; track p.label) {
        <button type="button" class="chip" [class.active]="selected() === p.label"
                (click)="pick(p)">{{ p.label }}</button>
      }
    </div>
  `,
  styles: `
    .chips { display: flex; gap: 0.35rem; flex-wrap: wrap; }
    .chip {
      padding: 0.3rem 0.7rem; border: 1px solid var(--border); border-radius: 999px;
      background: var(--surface); color: var(--muted); font-size: 0.78rem; cursor: pointer;
    }
    .chip:hover { border-color: var(--accent); color: var(--accent); }
    .chip.active { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
  `,
})
export class RangeChipsComponent {
  readonly range = output<{ from: string; to: string }>();
  readonly selected = signal<string | null>(null);

  readonly presets: { label: string; from: () => string }[] = [
    { label: '1D', from: () => this.daysAgo(1) },
    { label: '1W', from: () => this.daysAgo(7) },
    { label: '1M', from: () => this.monthsAgo(1) },
    { label: '3M', from: () => this.monthsAgo(3) },
    { label: '6M', from: () => this.monthsAgo(6) },
    { label: 'YTD', from: () => this.ytd() },
    { label: '1Y', from: () => this.monthsAgo(12) },
    { label: '5Y', from: () => this.monthsAgo(60) },
    { label: 'All', from: () => '2000-01-01' },
  ];

  pick(preset: { label: string; from: () => string }): void {
    this.selected.set(preset.label);
    this.range.emit({ from: preset.from(), to: this.today() });
  }

  /** Clear the highlighted chip (pages call this when the range is cleared manually). */
  clear(): void {
    this.selected.set(null);
  }

  private daysAgo(n: number): string {
    const d = new Date();
    d.setDate(d.getDate() - n);
    return this.iso(d);
  }

  private monthsAgo(n: number): string {
    const d = new Date();
    d.setMonth(d.getMonth() - n);
    return this.iso(d);
  }

  private ytd(): string {
    return `${new Date().getFullYear()}-01-01`;
  }

  private today(): string {
    return this.iso(new Date());
  }

  private iso(d: Date): string {
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${m}-${day}`;
  }
}