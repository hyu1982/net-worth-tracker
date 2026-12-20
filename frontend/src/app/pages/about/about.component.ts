import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { AppTopbarComponent } from '../../core/topbar.component';
import { AuthService } from '../../core/auth.service';

/**
 * About — purpose of the app and the disclaimer. Intentionally plain-spoken:
 * personal-use tool, no warranty, you assume all risk (especially for Plaid).
 */
@Component({
  selector: 'app-about',
  imports: [AppTopbarComponent, CommonModule, RouterLink],
  template: `
    <app-topbar />

    <main>
      <h1>About</h1>
      <p class="muted note">NetWorth 360 — what it is, and what it isn't.</p>

      <section class="about-card">
        <h2>🎯 What this is</h2>
        <p>
          NetWorth 360 is a <strong>personal finance tracking tool</strong>, built for
          people who want to keep their finances in one shared, local place — a household
          account picture that isn't controlled by any bank's website. Bank and brokerage
          sites always seem to be missing something: one shows investments but not the house,
          another shows the mortgage but not the metals, and none of them stitch it all into
          a complete net worth picture. This does — accounts, investments, metals, crypto,
          real estate, and net worth over time, in one place, on your own machine.
        </p>
        <p>
          <strong>Every user gets their own login, and their data is theirs alone.</strong>
          Accounts, holdings, metals, ledger books, settings — everything is stored per
          account and completely invisible to other users. Two people can use the same
          installation without ever seeing each other's numbers.
        </p>
        <p>
          Recent highlights: an on-demand <strong>Live Snapshot</strong> that compares
          stored closing values against live market quotes (Finnhub-first, with Yahoo
          as fallback), <strong>FIFO / LIFO / lot-targeted sales</strong> feeding a
          realized gain-loss page, a manual <strong>stock ledger</strong>, tax-lot
          imports with true cost basis, and crypto tracked on its own page — kept
          separate from investment figures, while precious metals count toward net
          worth.
        </p>
        <p>
          It is also, first and foremost, <strong>a demonstration of what is possible</strong>
          to build: a self-hosted net worth tracker that connects to real accounts, pulls
          live market data, and keeps a complete history. That is it. It exists to show what
          can be built if you decide to build your own — nothing more, nothing less.
        </p>
      </section>

      <section class="about-card warn">
        <h2>⚠️ No responsibility accepted</h2>
        <p>
          This software is provided <strong>"as is", without warranty of any kind</strong>.
          The author takes <strong>no responsibility</strong> for anything that goes wrong —
          broken features, lost or corrupted data, inaccurate numbers, sync failures, or
          any other damage or loss, however caused. Use it at your own discretion.
          Unexpected errors are written to a local log so you can see what happened —
          but a log is not a promise.
        </p>
        <p>
          Nothing in this app is financial, investment, tax, or legal advice. The numbers
          it shows are only as good as the data entered or synced into it — always verify
          anything important against your actual institutions.
        </p>
      </section>

      <section class="about-card warn">
        <h2>🔐 Connecting Plaid is at your own risk</h2>
        <p>
          If you connect your own bank or brokerage accounts through Plaid,
          <strong>you assume that risk yourself</strong>. You are linking real financial
          accounts to this system, on your own infrastructure, with your own credentials —
          and if your internal systems are compromised as a result, that is on you, not the
          author. Review Plaid's terms and your institution's policies, and weigh carefully
          what you link and how this software is exposed.
        </p>
      </section>

      <section class="about-card">
        <h2>🏠 Your data</h2>
        <p>
          Your data lives on your own machine and your own database. Each account's
          data is isolated at the database level — every query is scoped to the
          signed-in user, so other users can never see, edit, or delete anything in
          your account. It is sent nowhere except the external services you explicitly
          connect — Plaid for account syncing, Yahoo Finance for prices, and — only
          if you add your own API key — Finnhub for faster live quotes. No
          analytics, no telemetry, no third parties of the author's making.
        </p>
        <p>
          You're also in control of how much of it is kept: an optional
          <strong>data retention policy</strong> can automatically discard old synced
          transactions and sync logs after a window you choose, so the database never
          grows without bound — while your manual entries, holdings, and history are
          never touched.
        </p>
      </section>

      <section class="about-card">
        <h2>📬 Inquiries</h2>
        <p>
          Questions, bug reports, or feedback? Contact
          <a class="mail-link" [href]="contactHref">{{ contactEmail }}</a>
        </p>
      </section>

      @if (!auth.isLoggedIn()) {
        <p class="muted footer-note">
          <a routerLink="/login" class="signin-link">Sign in to open your dashboard →</a>
        </p>
      }

      <p class="muted footer-note">
        Built as a personal project and a proof of concept. If it helps you build your own
        tracker — that's exactly the point.
      </p>
    </main>
  `,
  styles: [`
    :host { display: block; padding: 1rem 1.5rem 3rem; }
    h1 { margin-bottom: 0.25rem; }
    .note { font-size: 0.9rem; margin: 0 0 1.5rem; }
    .about-card {
      background: var(--surface); border: 1px solid var(--border);
      border-radius: 12px; padding: 1.25rem 1.5rem; margin-bottom: 1rem;
    }
    .about-card.warn { border-left: 4px solid var(--loss); }
    .about-card h2 { margin: 0 0 0.6rem; font-size: 1.05rem; }
    .about-card p { margin: 0 0 0.7rem; font-size: 0.92rem; line-height: 1.6; }
    .about-card p:last-child { margin-bottom: 0; }
    .mail-link {
      background: none; border: none; padding: 0; cursor: pointer;
      color: var(--accent); font: inherit; font-weight: 700; text-decoration: underline;
    }
    .signin-link { color: var(--accent); font-weight: 700; text-decoration: none; }
    .signin-link:hover { text-decoration: underline; }
    .mail-link:hover { filter: brightness(1.15); }
    .footer-note { font-size: 0.85rem; margin-top: 1.5rem; }
  `],
})
export class AboutComponent {
  protected readonly auth = inject(AuthService);

  /**
   * Contact address assembled at runtime from fragments — the contiguous
   * string is never a literal in the static HTML or the JS bundle, so
   * source-scrapers regexing for the @ pattern find nothing. Angular then
   * renders it into the DOM as a real, clickable mailto link (user request
   * 2026-12-20: show the actual address). Note the tradeoff: JS-rendering
   * harvesters CAN see what is displayed; plain source scrapers cannot.
   */
  private readonly _user = 'mynetworth360';
  private readonly _domain = 'gmail';
  readonly contactEmail = this._user + '@' + this._domain + '.' + 'com';
  readonly contactHref = 'mailto:' + this.contactEmail;
}