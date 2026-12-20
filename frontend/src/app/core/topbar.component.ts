import { Component, HostListener, OnDestroy, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { filter } from 'rxjs';
import { AuthService } from './auth.service';
import { ThemeService } from './theme.service';

interface NavSubItem {
  label: string;
  icon: string;
  route: string;
}

/**
 * App shell: fixed left sidebar navigation (replaces the old top bar —
 * pages keep their <app-topbar /> include). Three switchable layout
 * templates (classic / rail / collapsible) for comparison, light/dark
 * theme, western/asian gain-loss convention, and an on-demand drawer on
 * mobile. All state lives in ThemeService and is mirrored to <html> data
 * attributes so CSS (and the body page offset) reacts automatically.
 */
@Component({
  selector: 'app-topbar',
  imports: [CommonModule, RouterLink, RouterLinkActive],
  template: `
    @if (auth.isLoggedIn()) {
    <button type="button" class="nav-burger" (click)="toggleNav()"
            [attr.aria-label]="theme.navOpen() ? 'Close menu' : 'Open menu'">
      {{ theme.navOpen() ? '✕' : '☰' }}
    </button>
    @if (theme.navOpen()) {
      <div class="nav-backdrop" (click)="theme.closeNav()"></div>
    }

    <aside class="sidebar" [class.open]="theme.navOpen()">
      <div class="brand">
        <svg class="brand-logo" viewBox="0 0 32 32" width="22" height="22" aria-hidden="true">
          <rect width="32" height="32" rx="7" fill="#1e6b3a"/>
          <rect x="1.5" y="1.5" width="29" height="29" rx="5.5" fill="none" stroke="#c9a227" stroke-width="1" opacity="0.55"/>
          <polyline points="6.5,22 12.5,15.5 16.5,19 25,9.5" fill="none" stroke="#f3e9c8" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M19.5 9.5 H25 V15" fill="none" stroke="#f3e9c8" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        @if (showLabels()) {
          <span class="brand-name">NetWorth 360</span>
        }
        @if (theme.layout() === 'collapsible') {
          <button type="button" class="collapse-btn" (click)="theme.toggleCollapsed()"
                  [title]="theme.navCollapsed() ? 'Expand sidebar' : 'Collapse sidebar'">
            {{ theme.navCollapsed() ? '»' : '«' }}
          </button>
        }
      </div>

      <nav>
        <a routerLink="/dashboard" routerLinkActive="active" class="nav-item" title="Dashboard"
           (click)="theme.closeNav()">
          <span class="nav-icon">▦</span><span class="nav-label">Dashboard</span>
        </a>
        <a routerLink="/transactions" routerLinkActive="active" class="nav-item" title="Transactions"
           (click)="theme.closeNav()">
          <span class="nav-icon">⇄</span><span class="nav-label">Transactions</span>
        </a>

        <div class="nav-section" [class.open]="investmentsOpen()" [class.flyout]="railSection() === 'investments'">
          <button type="button" class="nav-item section-toggle" title="Investments"
                  (click)="toggleSection('investments', '/investments')">
            <span class="nav-icon">📈</span><span class="nav-label">Investments</span>
            @if (showLabels()) { <span class="section-caret">{{ investmentsOpen() ? '▾' : '▸' }}</span> }
          </button>
          <div class="sub-menu">
            @for (s of investmentSubs; track s.route) {
              <a [routerLink]="s.route" routerLinkActive="active" class="nav-sub" (click)="theme.closeNav()">
                <span class="nav-icon sm">{{ s.icon }}</span><span class="nav-label">{{ s.label }}</span>
              </a>
            }
          </div>
        </div>

        <div class="nav-section" [class.open]="metalsOpen()" [class.flyout]="railSection() === 'metals'">
          <button type="button" class="nav-item section-toggle" title="Metals"
                  (click)="toggleSection('metals', '/metals')">
            <span class="nav-icon">🥇</span><span class="nav-label">Metals</span>
            @if (showLabels()) { <span class="section-caret">{{ metalsOpen() ? '▾' : '▸' }}</span> }
          </button>
          <div class="sub-menu">
            @for (s of metalSubs; track s.route) {
              <a [routerLink]="s.route" routerLinkActive="active" class="nav-sub" (click)="theme.closeNav()">
                <span class="nav-icon sm">{{ s.icon }}</span><span class="nav-label">{{ s.label }}</span>
              </a>
            }
          </div>
        </div>

        <div class="nav-section" [class.open]="cryptoOpen()" [class.flyout]="railSection() === 'crypto'">
          <button type="button" class="nav-item section-toggle" title="Crypto"
                  (click)="toggleSection('crypto', '/crypto')">
            <span class="nav-icon">🪙</span><span class="nav-label">Crypto</span>
            @if (showLabels()) { <span class="section-caret">{{ cryptoOpen() ? '▾' : '▸' }}</span> }
          </button>
          <div class="sub-menu">
            @for (s of cryptoSubs; track s.route) {
              <a [routerLink]="s.route" routerLinkActive="active" class="nav-sub" (click)="theme.closeNav()">
                <span class="nav-icon sm">{{ s.icon }}</span><span class="nav-label">{{ s.label }}</span>
              </a>
            }
          </div>
        </div>

        <a routerLink="/real-estate" routerLinkActive="active" class="nav-item" title="Real Estate" (click)="theme.closeNav()">
          <span class="nav-icon">🏠</span><span class="nav-label">Real Estate</span>
        </a>
        <a routerLink="/other-assets" routerLinkActive="active" class="nav-item" title="Other Assets" (click)="theme.closeNav()">
          <span class="nav-icon">📦</span><span class="nav-label">Other Assets</span>
        </a>
        <a routerLink="/ledger" routerLinkActive="active" class="nav-item" title="Ledger" (click)="theme.closeNav()">
          <span class="nav-icon">📒</span><span class="nav-label">Ledger</span>
        </a>
        <a routerLink="/sales-history" routerLinkActive="active" class="nav-item" title="Sales" (click)="theme.closeNav()">
          <span class="nav-icon">🧾</span><span class="nav-label">Sales</span>
        </a>
        <a routerLink="/portfolios" routerLinkActive="active" class="nav-item" title="Portfolios" (click)="theme.closeNav()">
          <span class="nav-icon">💼</span><span class="nav-label">Portfolios</span>
        </a>
        <a routerLink="/tracking" routerLinkActive="active" class="nav-item" title="Tracking" (click)="theme.closeNav()">
          <span class="nav-icon">🎯</span><span class="nav-label">Tracking</span>
        </a>
        <a routerLink="/stock-ledger" routerLinkActive="active" class="nav-item" title="Stock Ledger" (click)="theme.closeNav()">
          <span class="nav-icon">📇</span><span class="nav-label">Stock Ledger</span>
        </a>
        <a routerLink="/plaid" routerLinkActive="active" class="nav-item" title="Plaid Sync" (click)="theme.closeNav()">
          <span class="nav-icon">🔗</span><span class="nav-label">Plaid Sync</span>
        </a>
        <a routerLink="/sync-logs" routerLinkActive="active" class="nav-item" title="Sync Logs" (click)="theme.closeNav()">
          <span class="nav-icon">🗂</span><span class="nav-label">Sync Logs</span>
        </a>
        <a routerLink="/import" routerLinkActive="active" class="nav-item" title="Import" (click)="theme.closeNav()">
          <span class="nav-icon">📥</span><span class="nav-label">Import</span>
        </a>
        <a routerLink="/faq" routerLinkActive="active" class="nav-item" title="Help & FAQ" (click)="theme.closeNav()">
          <span class="nav-icon">❓</span><span class="nav-label">Help &amp; FAQ</span>
        </a>
        <a routerLink="/about" routerLinkActive="active" class="nav-item" title="About" (click)="theme.closeNav()">
          <span class="nav-icon">ℹ️</span><span class="nav-label">About</span>
        </a>
      </nav>

      <div class="sidebar-footer">
        <div class="ctrl-row" title="Theme, palette, and gain/loss convention">
          <button type="button" class="ctrl" (click)="theme.toggleTheme()"
                  [title]="themeTitle()">
            {{ themeIcon() }}
          </button>
          <button type="button" class="ctrl" (click)="theme.togglePalette()"
                  [title]="paletteTitle()">
            {{ paletteIcon() }}
          </button>
          <button type="button" class="ctrl" (click)="theme.toggleColors()"
                  [title]="theme.colorMode() === 'west'
                    ? 'Colors: Western (green = up). Click for Asian (red = up)'
                    : 'Colors: Asian (red = up). Click for Western (green = up)'">
            {{ theme.colorMode() === 'west' ? 'W' : 'A' }}
          </button>
        </div>
        <div class="layout-picker" title="Sidebar layout template">
          <button type="button" class="ctrl" [class.on]="theme.layout() === 'classic'"
                  (click)="theme.setLayout('classic')" title="Classic — labeled sidebar">▤</button>
          <button type="button" class="ctrl" [class.on]="theme.layout() === 'rail'"
                  (click)="theme.setLayout('rail')" title="Rail — icon-only sidebar">▯</button>
          <button type="button" class="ctrl" [class.on]="theme.layout() === 'collapsible'"
                  (click)="theme.setLayout('collapsible')" title="Collapsible — toggleable sidebar">◧</button>
        </div>
        @if (auth.isLoggedIn()) {
          <div class="user-row">
            <a routerLink="/profile" class="user-email" title="Profile">
              <span class="nav-icon sm">👤</span>
              @if (showLabels()) { <span class="nav-label">{{ auth.email() }}</span> }
            </a>
            <button type="button" class="signout" (click)="auth.logout()" title="Sign out">⏻</button>
          </div>
        }
      </div>
    </aside>
    }
  `,
  styles: `
    :host { display: contents; }

    .sidebar {
      position: fixed; top: 0; left: 0; bottom: 0; z-index: 80;
      width: 240px; display: flex; flex-direction: column;
      background: var(--nav-bg); border-right: 1px solid var(--border);
      transition: width 0.15s ease, transform 0.2s ease;
    }
    /* NOTE: the rail / collapsible-collapsed width rules live in the GLOBAL
       stylesheet — Angular scopes component styles, so an html[data-layout=…]
       selector here would compile to html[…][_ngcontent-…] .sidebar[…], which
       never matches (<html> has no scope attribute). Global CSS matches. */

    .brand {
      display: flex; align-items: center; gap: 0.55rem;
      padding: 0.9rem 1rem 0.7rem; border-bottom: 1px solid var(--border);
    }
    .brand-logo { flex-shrink: 0; }
    .brand-name { font-weight: 700; font-size: 1rem; white-space: nowrap; }
    .collapse-btn {
      margin-left: auto; background: none; border: none; color: var(--muted);
      cursor: pointer; font-size: 0.95rem; padding: 0.15rem 0.35rem; border-radius: 6px;
    }
    .collapse-btn:hover { color: var(--accent); background: var(--nav-hover); }

    nav { flex: 1; overflow-y: auto; overflow-x: hidden; padding: 0.5rem 0.5rem 1rem; }

    .nav-item, .nav-sub {
      display: flex; align-items: center; gap: 0.6rem; width: 100%;
      padding: 0.5rem 0.6rem; margin: 0.1rem 0; border: none; border-radius: 8px;
      background: none; color: var(--muted); text-decoration: none;
      font-size: 0.9rem; font-weight: 600; cursor: pointer; text-align: left;
      white-space: nowrap;
    }
    .nav-item:hover, .nav-sub:hover { color: var(--accent); background: var(--nav-hover); }
    .nav-item.active, .nav-sub.active { color: var(--accent); background: var(--nav-hover); }
    .nav-icon { width: 1.35rem; text-align: center; flex-shrink: 0; font-size: 1rem; }
    .nav-icon.sm { font-size: 0.85rem; }
    .section-caret { margin-left: auto; font-size: 0.7rem; }

    .nav-section { position: relative; }
    .sub-menu { display: none; padding-left: 0.9rem; }
    .nav-section.open .sub-menu { display: block; }
    .nav-sub { font-size: 0.82rem; font-weight: 500; padding: 0.38rem 0.6rem; }

    /* Rail / collapsed layout rules (icon-only width, hidden labels, flyout
       submenus, stacked footer) live in the GLOBAL stylesheet — see the note
       on .sidebar above. Component-scoped html[…] selectors never match. */

    /* Footer: two neat rows of equal-width buttons + the user row —
       identical alignment in every layout template */
    .sidebar-footer {
      border-top: 1px solid var(--border); padding: 0.6rem 0.7rem;
      display: flex; flex-direction: column; gap: 0.4rem;
    }
    .ctrl-row { display: flex; gap: 0.35rem; }
    .ctrl-row .ctrl { flex: 1; }
    .layout-picker { display: flex; gap: 0.35rem; }
    .layout-picker .ctrl { flex: 1; }
    .ctrl {
      background: none; border: 1px solid var(--border); border-radius: 8px;
      color: var(--muted); cursor: pointer; font-size: 0.85rem; font-weight: 700;
      height: 2rem; padding: 0 0.3rem; text-align: center;
      display: inline-flex; align-items: center; justify-content: center;
    }
    .ctrl:hover { border-color: var(--accent); color: var(--accent); }
    .ctrl.on { border-color: var(--accent); color: var(--accent); background: var(--nav-hover); }

    .user-row {
      display: flex; align-items: center; gap: 0.4rem;
    }

    .user-email {
      display: flex; align-items: center; gap: 0.45rem; flex: 1; min-width: 0;
      color: var(--muted); text-decoration: none; font-size: 0.82rem; font-weight: 600;
      padding: 0.3rem 0.4rem; border-radius: 8px;
    }
    .user-email:hover { color: var(--accent); background: var(--nav-hover); }
    .user-email .nav-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .signout {
      background: none; border: 1px solid var(--border); border-radius: 8px;
      color: var(--muted); cursor: pointer; font-size: 0.9rem; padding: 0.3rem 0.5rem;
    }
    .signout:hover { border-color: var(--danger); color: var(--danger); }

    /* Mobile: off-canvas drawer */
    .nav-burger {
      display: none; position: fixed; top: 0.6rem; left: 0.7rem; z-index: 95;
      background: var(--surface); border: 1px solid var(--border); border-radius: 10px;
      color: var(--text); font-size: 1.15rem; padding: 0.4rem 0.7rem; cursor: pointer;
      box-shadow: 0 2px 10px rgb(0 0 0 / 0.1);
    }
    .nav-backdrop { display: none; }
    /* Keep in sync with styles.scss mobile block + MOBILE_NAV_MQ below:
       narrow viewports AND coarse-pointer devices up to 1023px (landscape
       phones report 900+ px width and used to get the desktop rail). */
    @media (max-width: 899px), (pointer: coarse) and (max-width: 1023px) {
      .nav-burger { display: block; }
      .sidebar { transform: translateX(-100%); width: 264px; }
      .sidebar.open { transform: translateX(0); box-shadow: 0 10px 40px rgb(0 0 0 / 0.3); }
      .sidebar .nav-label { display: inline; }
      .nav-backdrop {
        display: block; position: fixed; inset: 0; z-index: 75;
        background: rgb(0 0 0 / 0.35);
      }
    }
  `,
})
export class AppTopbarComponent implements OnDestroy {
  protected readonly auth = inject(AuthService);
  protected readonly theme = inject(ThemeService);
  private readonly router = inject(Router);

  readonly investmentSubs: NavSubItem[] = [
    { label: 'Overview', icon: '▤', route: '/investments' },
    { label: 'Live Snapshot', icon: '📡', route: '/investments/live-snapshot' },
    { label: 'Allocation', icon: '◔', route: '/investments/allocation' },
    { label: 'Growth chart', icon: '📈', route: '/investments/growth' },
    { label: 'Daily breakdown', icon: '📋', route: '/investments/breakdown' },
    { label: 'Daily check list', icon: '✓', route: '/investments/daily-check' },
    { label: 'Dividend income', icon: '💰', route: '/investments/dividends' },
    { label: 'Unrealized gain / loss', icon: '↗', route: '/investments/unrealized' },
    { label: 'Realized gain / loss', icon: '✔', route: '/investments/realized' },
    { label: 'Options positions', icon: '⇶', route: '/investments/options' },
    { label: 'Symbol history', icon: '📉', route: '/investments/symbol-history' },
  ];
  readonly metalSubs: NavSubItem[] = [
    { label: 'Overview', icon: '🥇', route: '/metals' },
    { label: 'Growth chart', icon: '📈', route: '/metals/growth' },
    { label: 'Daily breakdown', icon: '📋', route: '/metals/breakdown' },
  ];
  readonly cryptoSubs: NavSubItem[] = [
    { label: 'Overview', icon: '🪙', route: '/crypto' },
    { label: 'Growth chart', icon: '📈', route: '/crypto/growth' },
    { label: 'Daily breakdown', icon: '📋', route: '/crypto/breakdown' },
  ];

  readonly investmentsOpen = signal(false);
  readonly metalsOpen = signal(false);
  readonly cryptoOpen = signal(false);
  /** Rail/collapsed layouts open one section as a flyout. */
  readonly railSection = signal<string | null>(null);

  /**
   * Mobile-nav media query: narrow viewports AND coarse-pointer (touch)
   * devices up to tablet width. The coarse-pointer clause is what fixes
   * landscape phones — a phone held sideways reports 900+ px of CSS width,
   * which used to hand it the desktop icon-only rail (broken-looking menu
   * with flyout submenus on a touch screen). Touchscreen laptops keep the
   * desktop layout: their primary pointer is fine.
   * Keep in sync with the mobile blocks in styles.scss and this component.
   */
  private static readonly MOBILE_NAV_MQ =
    '(max-width: 899px), (pointer: coarse) and (max-width: 1023px)';

  /**
   * Mobile devices always get the full labeled drawer regardless of the
   * stored desktop layout: the rail width/label/hide rules and the flyout
   * submenus are desktop-only CSS, so honoring a saved 'rail' or collapsed
   * preference on a phone rendered a broken icon-only menu with sections
   * that never opened.
   */
  readonly isMobile = signal(
    typeof window !== 'undefined' && window.matchMedia(AppTopbarComponent.MOBILE_NAV_MQ).matches);

  @HostListener('window:resize')
  onWindowResize(): void {
    this.isMobile.set(window.matchMedia(AppTopbarComponent.MOBILE_NAV_MQ).matches);
  }

  constructor() {
    // Keep the body page offset in sync with the active layout template.
    // Logged-out visitors on public pages get NO sidebar (the template gates
    // it on isLoggedIn), so the body must not reserve offset for a menu that
    // isn't rendered — hence the 0px branch here.
    effect(() => {
      const layout = this.theme.layout();
      const collapsed = this.theme.navCollapsed();
      let offset = '240px';
      if (layout === 'rail') offset = '64px';
      else if (layout === 'collapsible' && collapsed) offset = '64px';
      if (!this.auth.isLoggedIn()) offset = '0px';
      document.documentElement.style.setProperty('--nav-offset', offset);
    });

    const sync = (url: string) => {
      this.investmentsOpen.set(url.startsWith('/investments'));
      this.metalsOpen.set(url.startsWith('/metals'));
      this.cryptoOpen.set(url.startsWith('/crypto'));
      this.theme.closeNav();
    };
    sync(this.router.url);
    this.router.events
      .pipe(filter((e) => e instanceof NavigationEnd))
      .forEach((e) => sync((e as NavigationEnd).urlAfterRedirects));
  }

  /** Theme cycle: light -> dark -> matrix. Icon shows the NEXT theme. */
  themeIcon(): string {
    const t = this.theme.theme();
    return t === 'light' ? '🌙' : t === 'dark' ? '🕶️' : '☀️';
  }

  themeTitle(): string {
    const t = this.theme.theme();
    const next = t === 'light' ? 'dark' : t === 'dark' ? 'matrix' : 'light';
    return `Switch to ${next} theme`;
  }

  /** Palette cycle: greenback -> red envelope -> navy. */
  paletteIcon(): string {
    return this.theme.palette() === 'greenback' ? '💵'
      : this.theme.palette() === 'red' ? '🧧' : '⚓';
  }

  paletteTitle(): string {
    const p = this.theme.palette();
    const next = p === 'greenback' ? 'red envelope (Asian prosperity)'
      : p === 'red' ? 'navy (admiral blue)' : 'greenback (US dollar)';
    const names: Record<string, string> = {
      greenback: 'greenback (US dollar)',
      red: 'red envelope (Asian prosperity)',
      navy: 'navy (admiral blue)',
    };
    return `Palette: ${names[p]}. Click for ${next}`;
  }

  /** Burger toggle: open the mobile drawer, or close it when already open. */
  toggleNav(): void {
    if (this.theme.navOpen()) this.theme.closeNav();
    else this.theme.openNav();
  }

  /** Labels visible? (hidden in rail and in collapsed-collapsible mode —
   *  never on phones, where the drawer is always the full labeled menu) */
  showLabels(): boolean {
    if (this.isMobile()) return true;
    const layout = this.theme.layout();
    if (layout === 'rail') return false;
    if (layout === 'collapsible') return !this.theme.navCollapsed();
    return true;
  }

  /**
   * Section toggle: inline accordion in labeled layouts; flyout in rail /
   * collapsed. Navigates to the section overview when the section is closed
   * (or when already on it).
   */
  toggleSection(section: 'investments' | 'metals' | 'crypto', overviewRoute: string): void {
    if (!this.showLabels()) {
      // flyout mode
      this.railSection.set(this.railSection() === section ? null : section);
      return;
    }
    const open = section === 'investments' ? this.investmentsOpen()
      : section === 'metals' ? this.metalsOpen() : this.cryptoOpen();
    if (open) {
      if (section === 'investments') this.investmentsOpen.set(false);
      else if (section === 'metals') this.metalsOpen.set(false);
      else this.cryptoOpen.set(false);
    } else {
      if (section === 'investments') this.investmentsOpen.set(true);
      else if (section === 'metals') this.metalsOpen.set(true);
      else this.cryptoOpen.set(true);
      if (!this.router.url.startsWith(overviewRoute)) {
        this.router.navigate([overviewRoute]);
      }
    }
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    // Click outside the sidebar closes the rail flyout
    const target = event.target as HTMLElement | null;
    if (!target?.closest('.nav-section') && this.railSection() !== null) {
      this.railSection.set(null);
    }
  }

  ngOnDestroy(): void {
    // No sidebar on the login page — remove the body offset so it centers
    document.documentElement.style.removeProperty('--nav-offset');
  }
}