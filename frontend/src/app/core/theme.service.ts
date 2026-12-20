import { Injectable, signal } from '@angular/core';

/**
 * App-wide appearance settings, persisted to localStorage and mirrored onto
 * <html> data attributes so plain CSS (and chart code via gainColor etc.)
 * can react without prop-drilling:
 *
 *  - theme:     light / dark            → html[data-theme]
 *  - colorMode: west (green = up) /     → html[data-colors="asia"]
 *               asia (red = up)
 *  - layout:    sidebar template —      → html[data-layout]
 *               classic (240px labeled) /
 *               rail (64px icons) /
 *               collapsible (toggle)
 *  - navOpen:   mobile drawer visibility
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private static readonly K_THEME = 'nwt_theme';
  private static readonly K_COLORS = 'nwt_colors';
  private static readonly K_LAYOUT = 'nwt_layout';
  private static readonly K_PALETTE = 'nwt_palette';

  /** Saved choice wins; on a first visit follow the OS dark-mode preference. */
  private static initialTheme(): 'light' | 'dark' | 'matrix' {
    const saved = localStorage.getItem(ThemeService.K_THEME);
    if (saved === 'light' || saved === 'dark' || saved === 'matrix') return saved;
    return globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  readonly theme = signal<'light' | 'dark' | 'matrix'>(ThemeService.initialTheme());
  readonly colorMode = signal<'west' | 'asia'>(
    (localStorage.getItem(ThemeService.K_COLORS) as 'west' | 'asia') ?? 'west');
  readonly layout = signal<'classic' | 'rail' | 'collapsible'>(
    (localStorage.getItem(ThemeService.K_LAYOUT) as 'classic' | 'rail' | 'collapsible') ?? 'classic');

  /** Color palettes: greenback (US dollar), red envelope (prosperity), navy (admiral). */
  readonly palette = signal<'greenback' | 'red' | 'navy'>(
    (['greenback', 'red', 'navy'] as const).includes(localStorage.getItem(ThemeService.K_PALETTE) as 'navy')
      ? (localStorage.getItem(ThemeService.K_PALETTE) as 'greenback' | 'red' | 'navy')
      : 'greenback');

  /** Mobile drawer open state. */
  readonly navOpen = signal(false);
  /** Collapsed state for the "collapsible" layout. */
  readonly navCollapsed = signal(false);

  constructor() {
    this.apply();
  }

  /** Cycle the themes: light -> dark -> matrix -> light. */
  toggleTheme(): void {
    const next = this.theme() === 'light' ? 'dark'
      : this.theme() === 'dark' ? 'matrix' : 'light';
    this.theme.set(next);
    this.apply();
  }

  toggleColors(): void {
    this.colorMode.set(this.colorMode() === 'west' ? 'asia' : 'west');
    this.apply();
  }

  /** Cycle the palettes: greenback -> red envelope -> navy -> greenback. */
  togglePalette(): void {
    const next = this.palette() === 'greenback' ? 'red'
      : this.palette() === 'red' ? 'navy' : 'greenback';
    this.palette.set(next);
    this.apply();
  }

  setLayout(layout: 'classic' | 'rail' | 'collapsible'): void {
    this.layout.set(layout);
    this.apply();
  }

  toggleCollapsed(): void {
    this.navCollapsed.set(!this.navCollapsed());
    this.apply();
  }

  openNav(): void { this.navOpen.set(true); }
  closeNav(): void { this.navOpen.set(false); }

  /** Accent for Chart.js — canvas can't read CSS vars. Matrix always glows. */
  accentColor(): string {
    if (this.theme() === 'matrix') return '#00ff41';
    const dark = this.theme() === 'dark';
    if (this.palette() === 'red') return dark ? '#ef6a6a' : '#c8102e';
    if (this.palette() === 'navy') return dark ? '#8a93e6' : '#000094';
    return dark ? '#58b87c' : '#1e6b3a';
  }

  /** Up/down colors for Chart.js (canvas can't read CSS variables). */
  gainColor(): string {
    if (this.theme() === 'matrix') return this.colorMode() === 'asia' ? '#ff5252' : '#00ff41';
    const dark = this.theme() === 'dark';
    if (this.colorMode() === 'asia') return dark ? '#f87171' : '#dc2626';
    return dark ? '#34d399' : '#16a34a';
  }

  lossColor(): string {
    if (this.theme() === 'matrix') return this.colorMode() === 'asia' ? '#00ff41' : '#ff5252';
    const dark = this.theme() === 'dark';
    if (this.colorMode() === 'asia') return dark ? '#34d399' : '#16a34a';
    return dark ? '#f87171' : '#dc2626';
  }

  private apply(): void {
    const el = document.documentElement;
    el.dataset['theme'] = this.theme();
    el.dataset['colors'] = this.colorMode();
    el.dataset['layout'] = this.layout();
    el.dataset['palette'] = this.palette();
    if (this.navCollapsed()) el.dataset['navCollapsed'] = 'true';
    else delete el.dataset['navCollapsed'];
    localStorage.setItem(ThemeService.K_THEME, this.theme());
    localStorage.setItem(ThemeService.K_COLORS, this.colorMode());
    localStorage.setItem(ThemeService.K_LAYOUT, this.layout());
    localStorage.setItem(ThemeService.K_PALETTE, this.palette());
  }
}