import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { AppTopbarComponent } from '../../core/topbar.component';

/**
 * Help & FAQ — a plain-language guide to every page and feature of the
 * tracker. Native <details> accordions, no JS needed.
 */
@Component({
  selector: 'app-faq',
  imports: [AppTopbarComponent, CommonModule],
  template: `
    <app-topbar />

    <main>
      <h1>Help &amp; FAQ</h1>
      <p class="muted note">
        Everything this tracker does, page by page. Click a section to expand it.
        Your data stays on your machine — nothing is sent anywhere except the
        market-data and Plaid APIs you connect.
      </p>

      <details class="faq-card" open>
        <summary>🏠 The basics — what is this app?</summary>
        <div class="faq-body">
          <p class="q">What does it track?</p>
          <p class="a">
            Your entire net worth: bank and brokerage accounts (via Plaid), manual
            accounts, precious metals, crypto, real estate, other assets, and
            Plaid-free checkbook ledgers — plus the daily history of how it all grew.
          </p>
          <p class="q">Do other users see my data?</p>
          <p class="a">
            No. <strong>Every user gets their own login, and each account is fully
            isolated.</strong> Your accounts, holdings, metals, ledger books, and
            settings are stored per account and visible only to you. Another user
            signing into the same installation starts with an empty tracker — they
            can never see, edit, or delete anything in yours.
          </p>
          <p class="q">How is net worth calculated?</p>
          <p class="a">
            <strong>Net worth = assets − liabilities.</strong> Assets are the balances
            of your depository/investment/broker accounts (including editable cash
            balances on manual accounts), your precious metals at current value,
            and — when enabled — real estate equity (per-property toggle + master
            switch), included Other Assets, and included Ledger books. Liabilities
            are credit, loan, and student accounts. The dashboard also shows an
            <strong>investment net worth</strong> — net worth excluding precious
            metals and crypto-exchange accounts. Snapshots are recorded
            <strong>automatically every weekday night</strong> (right after the
            evening sync passes, once balances and prices are fresh) and again whenever
            the dashboard loads — the history chart builds a point per trading
            day with no visits required.
          </p>
          <p class="q">How does data stay fresh?</p>
          <p class="a">
            A built-in scheduler runs every weekday after the US market close:
            Robinhood syncs at 4:05 PM ET — right after the bell, because its feed
            switches to extended-hours prices instead of the 4:00 PM close —
            everything else syncs at 5:00 PM ET, with 7:00 PM and 9:00 PM retries
            for any connection that hasn't gotten same-day data yet. The passes
            sync your Plaid investments, refresh Yahoo prices, dividends, and
            splits for tracked symbols, and finish by recording the night's
            net-worth snapshots (total and investment). When Yahoo hasn't posted a same-day
            bar yet, an official <strong>Finnhub close fills the gap</strong> (when
            you've saved an API key on the Tracking page) — guarded against stale
            or junk quotes, so a missing Yahoo bar never leaves you a day behind.
            You can also sync manually from the Plaid Sync page at any time. The
            jobs only run while the backend is running — if the app was off at
            sync time, use the manual buttons there.
          </p>
          <p class="q">Where do I change how things look?</p>
          <p class="a">
            The sidebar footer: ☀️/🌙/🕶️ cycling light, dark &amp; matrix themes,
            💵/🧧/⚓ cycling the greenback,
            red-envelope, and navy palettes, W/A Western vs Asian gain/loss colors
            (red = up in Asia), and
            ▤▯◧ three sidebar layouts (Classic / Rail / Collapsible). All choices are
            remembered per browser — and on a first visit the app follows your OS
            light/dark preference. On phones the sidebar becomes a ☰ drawer.
          </p>
          <p class="q">Is there a faster way around than the sidebar?</p>
          <p class="a">
            Press <strong>Ctrl+K</strong> (⌘K on Mac) anywhere in the app to open the
            quick-jump palette — type a few letters, arrow to a page, Enter. Every
            page also sets its own browser tab title, so open tabs stay readable.
          </p>
          <p class="q">What happens when something breaks?</p>
          <p class="a">
            You'll never stare at a dead screen: unexpected client errors land on a
            friendly error page (403 / 404 / 500 / 503 each have their own), and the
            same page appears if the API rejects a request. Unexpected backend errors
            are written to a rotating log file (logs/networth-backend.log) with the
            page, action, and user that triggered them — so you can always see what
            happened afterwards. A slim accent-colored bar along the top shows
            whenever something is loading.
          </p>
        </div>
      </details>

      <details class="faq-card">
        <summary>▦ Dashboard</summary>
        <div class="faq-body">
          <p>
            Your home base: net worth, assets, and liabilities cards; the net-worth
            <strong>history chart</strong> (one point per day); an <strong>allocation
            donut</strong> (cash &amp; bank, investments, precious metals, real-estate
            equity, other assets); and the full <strong>account list</strong> grouped
            by type. Click any account to jump to its transactions or holdings.
          </p>
          <p class="q">What are the buttons up top?</p>
          <p class="a">
            <strong>+ Link accounts</strong> opens Plaid Link to connect a new
            institution. <strong>Sync (all)</strong> re-syncs everything.
            <strong>Sync investments</strong> refreshes only investment/HSA balances
            and holdings (banks untouched).
          </p>
          <p class="q">Investments or Total — which history am I looking at?</p>
          <p class="a">
            The history chart opens on <strong>investment net worth</strong> (the
            Investments | Total pill toggle switches between the two series).
            Investment net worth tracks your portfolios without the metals and
            crypto noise; Total is the everything number. Both are snapshotted
            automatically each weekday night.
          </p>
          <p class="q">Can I rename or re-categorize accounts?</p>
          <p class="a">
            Yes — ✏️ renames, and the dropdowns set the display group and the
            investment type (401K, IRA, Brokerage, …). Names are cosmetic; syncing
            never overwrites them.
          </p>
          <p class="q">First time here?</p>
          <p class="a">
            A dismissible <strong>getting-started card</strong> appears at the top of
            the dashboard while you have no accounts yet, walking you through the
            four first steps (connect, import, holdings, tracking). Dismiss it and
            it stays gone.
          </p>
        </div>
      </details>

      <details class="faq-card">
        <summary>⇄ Transactions</summary>
        <div class="faq-body">
          <p>
            Every transaction across your accounts, plus a <strong>deposits &amp;
            withdrawals ledger</strong>. Filter by account, search, and use the
            type chips (All / ↓ Deposits / ↑ Withdrawals). The cash-flow strip shows
            total in / out / net contributed.
          </p>
          <p class="q">Are deposits &amp; withdrawals detected automatically?</p>
          <p class="a">
            For Plaid accounts, yes — rows are auto-classified by name patterns
            (ACH credit, wire, deposit, distribution, …). Mark any row ↓/↑ manually
            to override; ↺ returns it to automatic. Overrides survive re-syncs.
          </p>
          <p class="q">How do I record a deposit on a manual account?</p>
          <p class="a">
            Select the manual account in the dropdown — a form appears (date, type,
            amount, description). These rows are editable/deletable and feed the
            cash-flow totals and the contribution-aware performance numbers.
          </p>
        </div>
      </details>

      <details class="faq-card">
        <summary>📈 Investments (dropdown)</summary>
        <div class="faq-body">
          <p><strong>Overview</strong> — positions grouped by account with expandable
            purchase lots (▸): add/edit/delete lots, see cost basis. Sortable columns
            including Day change and Day P&amp;L, total gain/loss, and pending trades
            settling from recent activity. The range toolbar measures any window —
            or press the 📅 <strong>Single day</strong> chip (or type the same date
            into From and To) to see that one day's performance versus the previous
            trading day, per account and per position.</p>
          <p><strong>Live Snapshot</strong> — stored (last-close) values side by side
            with live market quotes: a Previous | Live | Difference top panel, stored
            vs live price columns, Δ per share and Δ per position, and per-account
            deltas. It never auto-fetches — you pull quotes with <strong>Refresh
            all</strong> or a per-account refresh. Quotes come from Finnhub (add your
            API key on the Tracking page) with Yahoo as automatic fallback; F/Y source
            badges show where each price came from. Crypto-exchange accounts and cash
            are excluded.</p>
          <p class="q">A Plaid fund shows no ticker (mutual funds often don't). Now what?</p>
          <p class="a">
            Click <strong>+ symbol</strong> on the row, type a ticker or the fund name,
            and it's validated on Yahoo, backfilled with price history, and joined to
            the daily refresh. Your manual choice is never overwritten by syncs.
            Positions whose price is older than a week show an amber <strong>est.</strong>
            badge so you know the valuation is an estimate.
          </p>
          <p class="q">What is the "cash" chip on a position?</p>
          <p class="a">
            Marks a position as cash (Plaid cash sweeps like "U S Dollar" are detected
            automatically). Cash is excluded from symbol allocation and counted in the
            cash bucket instead.
          </p>
          <p><strong>Allocation</strong> — every symbol as its own slice with percentages,
            scoped per portfolio via chips; cash gets its own wedge; cash-equivalent ETFs
            (SGOV, BIL…) are badged.</p>
          <p><strong>Growth chart</strong> — the daily value of your portfolios over any
            range, with and without contributions, plus Dietz / TWR / IRR returns per
            portfolio. See the glossary below for what those mean.</p>
          <p><strong>Daily breakdown</strong> — the same series as a plain table:
            every day's value, change, and change %.</p>
          <p><strong>Daily check list</strong> — a watchlist of indices/symbols (Yahoo
            name search) that feeds the nightly market-data refresh, each with its last
            close, as-of date and day change.</p>
          <p><strong>Symbol history</strong> — the read-only chart of stored daily
            closes for everything the app tracks: held positions, flagged tickers
            and benchmark indices. Pick a preset window (1D / 1W / 1M / 3M / 6M /
            YTD / 1Y / 5Y / All) or a custom date range and see open, close, change,
            high and low for any symbol. It never triggers a new fetch — it charts
            exactly what the nightly job has stored.</p>
          <p><strong>Dividend income</strong> — estimated dividends for a date range,
            totaled by account and by account type, with per-payment detail.</p>
          <p><strong>Unrealized / Realized gain-loss</strong> — open-position P&amp;L;
            realized P&amp;L is computed from tracked sales (metals, options and
            stocks), grouped by account category with FIFO/LIFO/LOT method badges.</p>
          <p><strong>Options positions</strong> — a BUY/SELL ledger for calls &amp; puts
            (strike, expiry, premium), average-cost realized/unrealized per contract,
            with live pricing from Yahoo option chains.</p>
        </div>
      </details>

      <details class="faq-card">
        <summary>🥇 Metals &nbsp;·&nbsp; 🪙 Crypto</summary>
        <div class="faq-body">
          <p>
            <strong>Metals</strong> — a line-item ledger for gold &amp; silver: buys and
            sells in troy ounces or grams, average-cost basis, realized/unrealized P&amp;L,
            and a live-price snapshot button. Their current value <strong>counts toward
            net worth</strong>. Each has its own Growth chart and Daily
            breakdown pages (quantities come from your ledger, so sales reduce the series).
          </p>
          <p>
            <strong>Crypto</strong> — its own corner of the app: a synced <strong>Crypto
            total</strong> card, a per-coin table with shares, value and an allocation
            doughnut, plus a Yahoo price watchlist (BTC-USD, ETH-USD, …). Crypto-exchange
            accounts (like a Robinhood Crypto account) are kept <strong>out of the
            investments figures entirely</strong> — they count toward net worth as assets
            but never inflate your investment totals; crypto inside brokerage accounts
            stays under Investments. Also has Growth chart and Daily breakdown pages.
          </p>
        </div>
      </details>

      <details class="faq-card">
        <summary>🏠 Real Estate &nbsp;·&nbsp; 📦 Other Assets &nbsp;·&nbsp; 📒 Ledger</summary>
        <div class="faq-body">
          <p>
            <strong>Real Estate</strong> — any number of properties anywhere in the
            world: address, city/state/postal, country (defaults to USA), type
            (Primary residence / Investment / Land), estimated value, purchase price,
            and optional mortgage. Each property keeps an <strong>improvements
            ledger</strong> (roof, HVAC, kitchen…) — your documented cost basis for
            tax records when you sell. Net-worth inclusion is opt-in: a master switch
            plus a per-property checkbox; what counts is the property's
            <strong>equity</strong> (value − mortgage).
          </p>
          <p>
            <strong>Other Assets</strong> — the general manual ledger for anything
            else: vehicles, collectibles, art, wine, watches, life-insurance cash
            value, loans receivable, tax refunds, business interests. Estimated
            value + notes; included items flow straight into net worth.
          </p>
          <p>
            <strong>Ledger</strong> — a Plaid-free checkbook. Create books (Checking,
            Cash wallet, Side hustle…), set an opening balance, and record income &amp;
            expenses with a running balance. Included books' balances count toward
            net worth.
          </p>
        </div>
      </details>

      <details class="faq-card">
        <summary>🧾 Sales &nbsp;·&nbsp; 💼 Portfolios &nbsp;·&nbsp; 🎯 Tracking &nbsp;·&nbsp; 🗂 Sync Logs &nbsp;·&nbsp; 📥 Import</summary>
        <div class="faq-body">
          <p><strong>Sales</strong> — the combined sale ledger for metals, options and
            <strong>stocks</strong>: FIFO, LIFO, or lot-targeted sales (partial allowed),
            with realized P&amp;L. Deleting a sale releases its lot allocations. Stocks
            also get a dedicated <strong>Stock Ledger</strong> page (📇) — a manual
            purchase/sale journal with average cost, Yahoo-validated symbols, and
            realized/unrealized figures.</p>
          <p><strong>Portfolios</strong> — manage manual portfolios: create them, add
            positions and purchase lots, and see hidden portfolios (badge) when needed.</p>
          <p><strong>Tracking</strong> — the control room: per-Plaid-connection daily
            sync checkboxes, the market-data toggle, your optional <strong>Finnhub
            API key</strong> for faster live quotes, account show/hide (hidden = out
            of dashboard &amp; totals, data kept), symbol tracking flags, and
            <strong>unlink</strong> for disconnecting a Plaid connection (removes its
            accounts/transactions/positions; keeps securities, price history, and all
            manual data). It also hosts <strong>data retention</strong> — and every
            kind is opt-in: Plaid-synced transactions are only discarded when you
            turn on “Discard old data automatically” and pick a window, while sync
            payload logs are <strong>kept forever by default</strong> (stored
            payloads power offline replay) with a separate “keep the last N days”
            setting where 0 means keep everything. “Run cleanup now” applies either
            immediately. Manual entries, holdings, lots, prices and net-worth
            history are never touched by retention.</p>
          <p><strong>Plaid Sync</strong> — the 🔗 page is the sync control room: sync
            any connection on demand, rename connections (✎ — nicknames show up
            everywhere instead of the raw institution name), inspect the raw payload
            log (72-hour window) with click-to-expand JSON, and <strong>replay</strong>
            stored payloads — per row or all at once — which re-applies them offline
            with zero Plaid calls. A live “Retry failed” action re-pulls what errored.</p>
          <p><strong>Sync Logs</strong> — the raw Plaid payload audit trail for
            debugging syncs, filterable by date range and connection.</p>
          <p><strong>Import</strong> — four importers: <strong>Fidelity tax-lot
            CSVs</strong> (bulk purchase lots with true cost basis, deduplicated and
            price-backfilled), HSBC/Pershing brokerage exports (holdings + history),
            generic price files (Symbol, Date, Price — great for indices), and
            <strong>Plaid transaction history</strong> deep-import (up to 120 months)
            which feeds the contribution-aware performance numbers.</p>
          <p class="q">Import order: sync Plaid first, then import purchase history</p>
          <p class="a">
            Sync your Plaid connections first and let the institution return its stock
            holdings <strong>before</strong> importing your purchase history (tax lots).
            When Plaid's positions are already in place, imported lots merge into them
            (matched by symbol) and the invested-value / cash figures line up. Importing
            into an account whose Plaid holdings haven't come back yet can leave
            positions and cash looking off until the next sync — that's the classic way
            to end up confused about what the Investments page is showing.
          </p>
        </div>
      </details>

      <details class="faq-card">
        <summary>👤 Profile, security &amp; forgotten passwords</summary>
        <div class="faq-body">
          <p class="q">What can I do on the Profile page?</p>
          <p class="a">
            Edit first/last name and email (changing email re-issues your session),
            change your password, and manage <strong>two-factor authentication</strong>:
            scan the QR with any authenticator app, confirm a code, done. Logins then
            need password + code — unless you check <strong>"Trust this browser for
            30 days"</strong>, after which that browser skips the code for a month.
          </p>
          <p class="q">I forgot my password and have 2FA on.</p>
          <p class="a">
            Login → <strong>Forgot password?</strong> → your email → the code from your
            authenticator app → new password. Your authenticator app <em>is</em> the
            identity proof, so no email provider is needed. A reset also kills all
            existing sessions and the 30-day browser trust.
          </p>
          <p class="q">What if I have no 2FA and forget the password?</p>
          <p class="a">
            Run the built-in server-side reset (documented in the README): it uses the
            app's own hashing and session-invalidation, so it's safe and complete.
          </p>
          <p class="q">What happens if I walk away and my session expires?</p>
          <p class="a">
            Nothing bad — the next click or background call detects the expired
            session and takes you to the login page automatically. Your
            “trust this browser” preference survives, so a trusted machine still
            skips the 2FA code when you sign back in. Changing your password (or a
            forgotten-password reset) instantly invalidates every session everywhere.
          </p>
          <p class="q">Is my data safe?</p>
          <p class="a">
            Everything lives in your local PostgreSQL database, and each account's
            data is isolated per user — every query is scoped to the signed-in
            user, so other users can never see anything in yours. Auth is JWT-based;
            2FA-pending and trust tokens can never access the API directly. Plaid
            credentials stay server-side.
          </p>
        </div>
      </details>

      <details class="faq-card">
        <summary>📖 Glossary — the performance numbers</summary>
        <div class="faq-body">
          <p class="q">Modified Dietz</p>
          <p class="a">
            A contribution-weighted return: it scales each deposit/withdrawal by how
            long it was invested. Answers "did the portfolio grow, or did I just fund
            it?" — see the <em>Growth ex-contributions</em> tile too.
          </p>
          <p class="q">Time-weighted return (TWR)</p>
          <p class="a">
            How the <em>positions</em> performed, ignoring when you added money — the
            number you can compare against an index like the S&amp;P 500.
          </p>
          <p class="q">Money-weighted return (IRR)</p>
          <p class="a">
            Your personal return: the rate at which your dated cash flows (start value,
            deposits, withdrawals, end value) break even. If you invested right before
            a dip, IRR shows that pain; TWR wouldn't.
          </p>
          <p class="q">What are the known approximations?</p>
          <p class="a">
            Valuations are reconstructed from purchase lots × daily prices; sales are
            tracked for realized P&amp;L but growth charts still value gross lots (sold
            shares aren't excluded yet), Plaid positions without lots
            use current quantity, and charts show <strong>trading days only</strong>
            (weekends/holidays skipped — crypto weekend moves fold into Monday).
            Flow depth depends on your imported transaction history.
          </p>
        </div>
      </details>

      <details class="faq-card">
        <summary>🛠 How this website is built — tech stack &amp; architecture</summary>
        <div class="faq-body">
          <p class="q">Frontend</p>
          <p class="a">
            <strong>Angular 22</strong> with standalone components, signals for state,
            and inline templates — no UI framework; every component, chart and theme
            is hand-built. <strong>Chart.js</strong> powers the charts; the design system
            is hand-written SCSS on CSS custom properties (light/dark/matrix themes,
            color palettes, western/asian gain-loss conventions) and adapts from a
            desktop sidebar to an on-demand mobile drawer.
          </p>
          <p class="q">Backend &amp; data</p>
          <p class="a">
            <strong>Java 25 + Spring Boot</strong> serving a REST API, with
            <strong>Spring Data JPA / Hibernate</strong> over <strong>PostgreSQL</strong>.
            The schema evolves through <strong>Flyway</strong> migrations (40+ versions),
            and sync phases commit independently so a partially-failed sync never leaves
            half-written state. Synced payloads are stored so any sync can be replayed
            offline — idempotently, without touching Plaid.
          </p>
          <p class="q">Auth &amp; multi-tenancy</p>
          <p class="a">
            <strong>JWT (HS256)</strong> sessions with <strong>TOTP two-factor</strong>
            and device-trust tokens. Every user's data is isolated at the database level
            — all queries are scoped to the signed-in user, verified by dedicated
            two-user isolation tests.
          </p>
          <p class="q">Market data &amp; integrations</p>
          <p class="a">
            <strong>Plaid</strong> connects real bank/brokerage accounts (scheduled daily
            syncs on weekdays), <strong>Yahoo Finance</strong> supplies historical prices,
            and an optional <strong>Finnhub</strong> key provides faster live quotes with
            automatic fallback to Yahoo — and doubles as a <strong>same-day close
            source</strong> when Yahoo hasn't settled the day's bar at the 8:30 PM
            refresh (timestamp- and sanity-guarded, never persisted for crypto).
            Brokerage tax-lot CSV imports (e.g. Fidelity) bring in true cost basis.
          </p>
          <p class="q">The financial engine</p>
          <p class="a">
            Purchase lots are inventory and sales are events: <strong>FIFO, LIFO and
            lot-targeted</strong> matching with per-lot remaining quantities and realized
            P&amp;L. Performance numbers include time-weighted return,
            <strong>Modified Dietz</strong> and money-weighted <strong>IRR</strong> from
            dated cash flows.
          </p>
          <p class="q">Deployment</p>
          <p class="a">
            Fully self-hosted: the Angular build is baked into a single
            <strong>Spring Boot fat JAR</strong> (one process serves the API and the SPA
            with fallback routing), backed by PostgreSQL. Public HTTPS is reached through
            a <strong>Cloudflare Tunnel</strong> — no open ports on the host — and the
            app + tunnel run as managed Windows services; the same jar also deploys to a
            plain VPS behind Caddy.
          </p>
          <p class="q">Quality practice</p>
          <p class="a">
            UI changes are verified in real headless browsers (Puppeteer driving
            Edge/Chrome, including mobile-device emulation), layout/contrast audits run
            across themes, and data-level changes are rehearsed on restored copies of the
            database with timestamped backups before touching anything live.
          </p>
        </div>
      </details>
    </main>
  `,
  styles: `
    :host { display: block; padding: 1rem 1.5rem 3rem; }
    h1 { font-size: 1.3rem; margin: 0 0 0.3rem; }
    .note { font-size: 0.85rem; margin: 0 0 1.25rem; max-width: 52rem; }
    .faq-card {
      background: var(--surface); border-radius: 12px; margin-bottom: 0.75rem;
      box-shadow: 0 2px 12px rgb(0 0 0 / 0.06); overflow: hidden;
    }
    summary {
      padding: 0.85rem 1.25rem; cursor: pointer; font-weight: 700; font-size: 0.95rem;
      list-style: none; display: flex; align-items: center; gap: 0.5rem;
      color: var(--text);
    }
    summary::-webkit-details-marker { display: none; }
    summary::before { content: '▸'; color: var(--muted); font-size: 0.8rem; transition: transform 0.15s ease; }
    details[open] summary::before { transform: rotate(90deg); }
    summary:hover { color: var(--accent); }
    .faq-body { padding: 0 1.25rem 1rem 2.1rem; font-size: 0.9rem; line-height: 1.55; }
    .faq-body p { margin: 0 0 0.7rem; }
    .q { font-weight: 700; color: var(--accent); margin-bottom: 0.2rem !important; }
    .a { color: var(--text); }
  `,
})
export class FaqComponent {}