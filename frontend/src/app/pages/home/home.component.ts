import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth.service';

/**
 * Public landing page (root URL, no auth required). Introduces what the
 * tracker can do and links to sign in. Self-contained — no sidebar, since
 * visitors are not logged in.
 */
@Component({
  selector: 'app-home',
  imports: [RouterLink],
  template: `
    <div class="home-page">
      <header class="hero">
        <svg class="hero-logo" viewBox="0 0 32 32" width="64" height="64" aria-hidden="true">
          <rect width="32" height="32" rx="7" fill="#1e6b3a"/>
          <rect x="1.5" y="1.5" width="29" height="29" rx="5.5" fill="none" stroke="#c9a227" stroke-width="1" opacity="0.55"/>
          <polyline points="6.5,22 12.5,15.5 16.5,19 25,9.5" fill="none" stroke="#f3e9c8" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M19.5 9.5 H25 V15" fill="none" stroke="#f3e9c8" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        <h1>NetWorth 360</h1>
        <p class="tagline">
          The full picture of your money — bank accounts, investments, metals, crypto,
          real estate and more — in one place, on your own machine.
        </p>
      </header>

      <section class="features">
        <div class="feature">
          <span class="icon">▦</span>
          <h3>Dashboard</h3>
          <p>Assets minus liabilities at a glance, with history charts and an up-to-date net worth snapshot.</p>
        </div>
        <div class="feature">
          <span class="icon">⇄</span>
          <h3>Bank syncing</h3>
          <p>Connect real accounts through Plaid with automatic daily syncs — or track everything manually.</p>
        </div>
        <div class="feature">
          <span class="icon">📈</span>
          <h3>Investments</h3>
          <p>Positions with cost basis from imported tax lots, sortable holdings with day P&amp;L, allocation, dividends, FIFO/LIFO sales and realized P&amp;L — with live market prices.</p>
        </div>
        <div class="feature">
          <span class="icon">⚡</span>
          <h3>Live Snapshot</h3>
          <p>Compare stored closing values against live market quotes on demand — Finnhub-first, Yahoo fallback, per-account refresh.</p>
        </div>
        <div class="feature">
          <span class="icon">📊</span>
          <h3>Growth &amp; performance</h3>
          <p>Time-weighted return, money-weighted Dietz and IRR, per-portfolio tables and daily breakdowns.</p>
        </div>
        <div class="feature">
          <span class="icon">🥇</span>
          <h3>Metals &amp; crypto</h3>
          <p>Precious metals that count toward net worth, and crypto on its own page — separate totals, allocation and growth charts.</p>
        </div>
        <div class="feature">
          <span class="icon">🏠</span>
          <h3>Everything else</h3>
          <p>Real estate equity, other assets, a double-entry ledger, and deposits/withdrawals — all countable toward net worth.</p>
        </div>
        <div class="feature">
          <span class="icon">📥</span>
          <h3>Imports</h3>
          <p>Brought brokerage exports, price files and years of Plaid transaction history when you want deeper data.</p>
        </div>
        <div class="feature">
          <span class="icon">🔒</span>
          <h3>Private by design</h3>
          <p>Every user gets their own login with data isolated per account. It all lives on your own machine — JWT auth, two-factor, no telemetry.</p>
        </div>
        <div class="feature">
          <span class="icon">⏰</span>
          <h3>Automated &amp; self-managing</h3>
          <p>Scheduled daily syncs and price refreshes, plus optional data retention that keeps the database from growing forever.</p>
        </div>
        <div class="feature">
          <span class="icon">📅</span>
          <h3>Any day, any window</h3>
          <p>Measure your portfolios over any date range — or press a single day and see exactly what it did versus the previous trading day, per account and per position, with crypto kept separate.</p>
        </div>
        <div class="feature">
          <span class="icon">📉</span>
          <h3>Every symbol, charted</h3>
          <p>Stored daily closes for everything you hold or watch — holdings, flagged tickers and indices — charted from 1D to all-time. The nightly after-close refresh (5:00 PM ET weekdays — 4:05 PM for Robinhood) settles same-day closes automatically, with a Finnhub fallback when Yahoo lags.</p>
        </div>
      </section>

      <section class="cta">
        @if (auth.isLoggedIn()) {
          <h2>You're signed in</h2>
          <p class="muted">Pick up where you left off.</p>
          <a class="btn primary" routerLink="/dashboard">Open your dashboard →</a>
        } @else {
          <h2>See it in action</h2>
          <p class="muted">Sign in — or create an account — to explore the demo.</p>
          <a class="btn primary" routerLink="/login">Sign in to begin →</a>
        }
      </section>

      <footer class="foot">
        <p class="foot-links">
          <a routerLink="/about">About this project — what it is &amp; isn't →</a>
        </p>
        <p>
          <strong>NetWorth 360</strong> · mynetworth360.com — a personal project and demonstration
          of what a self-hosted net worth tracker can be — provided as-is, with no responsibility
          accepted for anything that happens when you use it. Your data stays local; the only
          outside services are the ones you connect yourself.
        </p>
      </footer>
    </div>
  `,
  styles: [`
    .home-page {
      max-width: 64rem; margin: 0 auto; padding: 3rem 1.5rem 2rem;
      color: var(--text, inherit);
    }
    .hero { text-align: center; margin-bottom: 2.5rem; }
    .hero-logo { margin-bottom: 0.75rem; }
    .hero h1 { margin: 0 0 0.5rem; font-size: 2rem; }
    .tagline {
      color: var(--muted); font-size: 1.05rem; line-height: 1.6;
      max-width: 40rem; margin: 0 auto;
    }
    .features {
      display: grid; grid-template-columns: repeat(3, 1fr);
      gap: 1rem; margin-bottom: 2.5rem;
    }
    @media (max-width: 700px) { .features { grid-template-columns: 1fr; } }
    .feature {
      background: var(--surface); border: 1px solid var(--border);
      border-radius: 12px; padding: 1.1rem 1.2rem;
    }
    .feature .icon { font-size: 1.4rem; display: block; margin-bottom: 0.4rem; }
    .feature h3 { margin: 0 0 0.35rem; font-size: 1rem; }
    .feature p { margin: 0; color: var(--muted); font-size: 0.85rem; line-height: 1.55; }
    .cta {
      text-align: center; background: var(--surface); border: 1px solid var(--border);
      border-radius: 12px; padding: 2rem 1.5rem; margin-bottom: 2rem;
    }
    .cta h2 { margin: 0 0 0.3rem; }
    .cta .muted { color: var(--muted); margin: 0 0 1.2rem; font-size: 0.92rem; }
    .btn {
      display: inline-block; padding: 0.65rem 1.6rem; border-radius: 8px;
      font-weight: 700; text-decoration: none; font-size: 0.95rem;
    }
    .btn.primary { background: var(--accent); color: var(--on-accent); }
    .btn.primary:hover { filter: brightness(1.1); }
    .foot { text-align: center; }
    .foot p {
      color: var(--muted); font-size: 0.78rem; line-height: 1.6;
      max-width: 44rem; margin: 0 auto;
    }
    .foot-links { margin-bottom: 0.6rem; }
    .foot-links a {
      color: var(--accent); font-weight: 700; font-size: 0.85rem;
      text-decoration: none;
    }
    .foot-links a:hover { text-decoration: underline; }
  `],
})
export class HomeComponent {
  protected readonly auth = inject(AuthService);
}