# NetWorth 360

Full-stack net worth tracker: connect bank/credit/investment accounts via Plaid and
see assets, liabilities, and net worth over time. Multi-user: every person gets
their own login, with data fully isolated per account — other users can never see
anything in yours.

🚀 <a href="https://www.mynetworth360.com" target="_blank" rel="noopener noreferrer"><strong>Try it live: mynetworth360.com</strong></a>

<table>
  <tr>
    <td><img src="docs/screenshots/dashboard.png" alt="Net worth dashboard" width="100%"></td>
    <td><img src="docs/screenshots/dashboard-dark.png" alt="Dashboard in dark mode" width="100%"></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/allocation.png" alt="Investment allocation" width="100%"></td>
    <td><img src="docs/screenshots/login.png" alt="Sign in page" width="100%"></td>
  </tr>
</table>

<em>Screenshots show a demo account with fictional data.</em>

| Layer     | Tech                                            |
|-----------|--------------------------------------------------|
| Frontend  | Angular 22 (standalone, signals), Chart.js, Plaid Link |
| Backend   | Java 25, Spring Boot 4.2.0, Spring Security (JWT), Flyway |
| Database  | PostgreSQL 19                                    |
| Plaid     | Sandbox → Production via `plaid.base-url`        |
| License   | MIT — fork it, modify it, make it yours          |

## Project layout

```
backend/    Spring Boot REST API (port 8080)
frontend/   Angular SPA (port 4200, proxies /api → 8080)
```

## 0. Quick start (Windows)

### What to install BEFORE running (all free)

| # | What | Version | Download | Check it works |
|---|------|---------|----------|----------------|
| 1 | **JDK 25** — runs & compiles the backend | 25 | [adoptium.net](https://adoptium.net) → Temurin JDK 25, Windows x64 `.msi` (keep the default options) | open a NEW terminal: `java -version` |
| 2 | **Node.js** — builds the website | 22 or newer | [nodejs.org](https://nodejs.org) → LTS `.msi` (keep defaults) | new terminal: `node -v` |
| 3 | **PostgreSQL** — your private database | 16+ (19 tested) | [postgresql.org/download/windows](https://www.postgresql.org/download/windows/) → installer; remember the `postgres` password you set; keep the default port 5432 | the *postgresql\* service* is running (Services app) |
| 4 | *Plaid account — OPTIONAL, only to connect real bank accounts* | — | [dashboard.plaid.com](https://dashboard.plaid.com) (Sandbox is free and instant) | — |

Without #1–#3 the app cannot run; `start-app.bat` will tell you which one is
missing. Without #4 everything still works — you just track things manually.

### Setup — three steps

1. **Create the empty database** (once). In pgAdmin or psql run:
   ```sql
   CREATE DATABASE networth;
   ```
   The app creates all of its own tables automatically on first start.

2. **Run the secrets wizard** (once):
   ```powershell
   .\setup.ps1
   ```
   It asks for your PostgreSQL password and optionally your Plaid keys.
   Everything goes into gitignored files — no secret is ever committed.

3. **Double-click `start-app.bat`** (or run it in a terminal). It verifies the
   installs above, installs website dependencies on the first run, starts the
   backend and frontend, and opens your browser at http://localhost:4200.

The app runs in two console windows (backend + frontend) — keep them open
while using it; closing them stops it.

> If Windows blocks `setup.ps1`: run
> `powershell -ExecutionPolicy Bypass -File .\setup.ps1` instead.

### Secrets

`setup.ps1` asks for your database credentials and Plaid keys (both optional —
the app runs without Plaid) and writes them to `application-local.properties`
in the project root **and** `backend\`. That file is gitignored — secrets never
reach GitHub. Prefer doing it by hand? Copy `application-local.properties.example`
to `application-local.properties` in both locations and fill in the values.

### Environment variables (advanced)

Every overridable setting is listed in [`.env.example`](.env.example) with its
default. Three ways to supply values — pick one:

**A. A `.env` file (easiest with the launcher)**

```
copy .env.example .env      # then edit .env and fill in your values
```

`start-app.bat` loads `.env` automatically and passes everything to the
backend and frontend it starts. Lines look like `KEY=VALUE`; `#` starts a
comment. Note: a `.env` file is read **only** by the launcher — if you run the
backend by hand, use option B or C.

**B. Real Windows environment variables**

- Temporary, current terminal only:
  ```powershell
  $env:DB_PASSWORD = "your-password"
  ```
- Permanent, all future terminals (**open a new terminal afterwards** —
  existing ones don't see it):
  ```powershell
  setx DB_PASSWORD "your-password"
  ```
- Or the GUI: press Win → type "environment variables" → **Edit the system
  environment variables** → **Environment Variables…** → New (user variables).

**C. `application-local.properties`** — what `setup.ps1` writes; the simplest
place for local secrets.

**Which wins?** Command line > environment variables >
`application-local.properties` > committed defaults in `application.properties`.

### Single-jar mode (optional)

The Angular build can be baked into the backend jar so the whole app runs as
one process on one port. Easiest: double-click **`build-jar.bat`** (or run
`.\build-jar.bat 1.0.0` for a versioned artifact in the project root):

```powershell
.\build-jar.bat
java -jar backend\target\networth-backend-0.0.1-SNAPSHOT.jar
# → http://localhost:8080 (API + website together)
```

Manual equivalent, if you ever need it:

```powershell
cd frontend; npm run build; cd ..
Copy-Item frontend\dist\frontend\browser\* backend\src\main\resources\static\ -Recurse
cd backend; .\mvnw.cmd package -DskipTests
```

Deep links survive refreshes (SPA fallback), and `/api/**` remains the only
authenticated surface.

### Publish it (optional — three routes)

📖 **[DEPLOY-HOME.md](DEPLOY-HOME.md)** — host it on your own machine at home:
Windows service + router port-forward + Caddy for automatic HTTPS. Visitors
register their own accounts.

📖 **[DEPLOY-VPS.md](DEPLOY-VPS.md)** — the classic rented-server route: jar
as a systemd service behind nginx (or Caddy) with automatic TLS.

📖 **[DEPLOY.md](DEPLOY.md)** — zero-infrastructure route: a free Cloudflare
Tunnel from your own machine (no port-forwarding, no domain required for the
quick-tunnel demo mode), with an optional Access wall.

```powershell
.\start-tunnel.bat   # Cloudflare route, after the one-time DEPLOY.md setup
```

## 1. Prerequisites (details)

Covered by the table in section 0. Notes:

- `JAVA_HOME` is **not** required — the Maven wrapper finds `java` on your PATH
  (the Adoptium installer adds it automatically; open terminals *after* installing)
- Node 22+ ships npm; `start-app.bat` runs `npm install` for you on first run
- PostgreSQL just needs to be running with the `networth` database created

## 2. Database setup

Create the database once (psql):

```sql
CREATE DATABASE networth;
```

Schema/migrations are applied automatically by Flyway on first boot.

Credentials come from env vars `DB_USERNAME` / `DB_PASSWORD` (committed
defaults are the safe `postgres`/`postgres`). For local runs with real
credentials, put them in `backend/application-local.properties` (or the
project root) — it's gitignored and imported automatically. See
`.env.example` for the full list of variables.

## 3. Plaid credentials

📖 **Full guide: [PLAID.md](PLAID.md)** — developer account signup, sandbox
keys and test credentials, and the complete path to production keys
(approval requirements, switching environments, re-linking, webhooks).

Short version:

1. Sign up at <https://dashboard.plaid.com> → Team Settings → Keys (Sandbox):
   copy **Client ID** and **Secret**.
2. Easiest: re-run `.\setup.ps1` and paste them when prompted — they land in the
   gitignored `application-local.properties`. (Advanced alternative: `PLAID_CLIENT_ID`
   / `PLAID_SECRET` environment variables.)

3. Optional (webhooks in production): set `PLAID_WEBHOOK_TOKEN` to a long random
   string and register `https://<your-host>/api/plaid/webhook/<that-token>` in the
   Plaid dashboard. With no token configured the webhook endpoint refuses all
   calls (daily scheduler + manual sync keep working).

Plaid **sandbox test credentials** (used inside the Plaid Link popup):
- Username: `user_good` / Password: `pass_good` (or `user_bad`/`pass_bad` for errors)
- Select any institution → "Plaid Test Item / standard_bank"

## 4. Run the backend

```powershell
cd backend
.\mvnw.cmd spring-boot:run
```

Starts on http://localhost:8080. Flyway creates the schema on first run.

## 5. Run the frontend

```powershell
cd frontend
npm start        # ng serve with proxy.conf.json (/api → localhost:8080)
```

Open http://localhost:4200, register an account, click **+ Link accounts**.

## Manual imports (non-Plaid accounts)

Brokerage accounts that can't link via Plaid (e.g. HSBC) can be imported
from the **Import** page:

- **HSBC/Pershing exports**: upload the `Holdings.xlsx` (required) and
  `History.xlsx` (optional) — creates/updates the manual "HSBC Brokerage"
  account with holdings, price history, and dividend/trade activities.
  Re-imports are idempotent (keyed updates, no duplicates).
- **Prices & indices**: CSV or XLSX with columns `Symbol, Date, Price`
  (optional 4th column `Type`). Check "indices/benchmarks" to flag symbols
  for comparison — they appear in the **Benchmarks** section on the Holdings
  page and follow the date-range filter.

Manual accounts count toward net worth (assets = investment types) and show
on the dashboard like any other account.

Manual accounts also support:

- **Editable cash balance** — cash held in the account on top of positions
  (true value = positions + cash). Edit it on the Holdings page ("Cash
  balance" row) or via `PUT /api/accounts/{id}/cash-balance`. Cash flows into
  net worth, dashboard balances, and portfolio values.
- **Purchase/sale reference dates** per position, editable via the ✎ button
  on each Holdings row (`PUT /api/holdings/{id}/dates`).
- **Purchase lots** — multiple purchases per symbol (`holding_lot` table).
  Expand a symbol (▸) on the Holdings or Portfolios page to see each purchase
  (date, qty, price/share, cost basis), add more purchases, or delete single
  lots. The position's quantity and cost basis are aggregated from its lots;
  deleting the last lot removes the position. HSBC imports seed one lot per
  position, and split auto-adjustment scales lot quantities too.
  `POST /api/holdings/{id}/lots` · `DELETE /api/holdings/lots/{lotId}`.

## Real estate holdings

The **Real Estate** page (`/real-estate`) tracks properties manually — there
is no market feed for homes:

- **Properties**: address + city/state/ZIP, nickname, **Primary residence /
  Investment** type, estimated value, purchase price/date, and optional
  **mortgage remaining**. Many properties supported; edit or remove anytime
  (removal cascades the expense ledger).
- **Improvements ledger**: dated expense lines per property (category +
  description + amount — roof, HVAC, kitchen reno, …) with add/edit/delete.
  The per-property total is kept as documentary cost basis for tax records
  when the home is sold.
- **Net worth inclusion** (off by default): flip **Include real estate in
  net worth** on the page (app setting `net-worth.real-estate`) and each
  property additionally has its own *in net worth* checkbox. When both are
  on, dashboard assets/net worth (and the daily snapshot) gain the
  property's **equity** = estimated value − mortgage remaining. Properties
  without an estimated value contribute nothing.

API: `GET/POST /api/real-estate` · `PUT/DELETE /api/real-estate/{id}` ·
`PUT /api/real-estate/{id}/net-worth` · `POST /api/real-estate/{id}/expenses` ·
`PUT/DELETE /api/real-estate/expenses/{expenseId}` ·
`GET/PUT /api/real-estate/settings`.

Property types: **Primary residence**, **Investment**, or **Land / vacant lot**.

## Other assets

The **Other Assets** page (`/other-assets`) is a general manual ledger for
anything outside the account/investment/metals/real-estate trackers:
vehicles, collectibles, art, wine, watches, life-insurance cash value, loans
receivable, tax refunds, business interests, … Each entry has a name,
free-form category, estimated value, notes, and an *in net worth* checkbox
(default on — included estimated values sum straight into Dashboard assets
and daily snapshots, no master switch).

API: `GET/POST /api/other-assets` · `PUT/DELETE /api/other-assets/{id}` ·
`PUT /api/other-assets/{id}/net-worth`.

The Dashboard also shows an **Asset allocation** doughnut (cash & bank /
investments / precious metals / real-estate equity when included / included
other assets) computed live from the same sources.

## Tickerless positions (Plaid mutual funds), cash classification, stale prices

Plaid reports mutual/institutional funds **without tickers** — those positions
can't join the daily Yahoo refresh on their own. Fixes on the Investments page:

- **+ symbol** on any tickerless row (or ✎ in its purchase-history panel):
  type a ticker or fund name, saved via `PUT /api/holdings/{id}/symbol` —
  Yahoo-validated, flagged `symbol_manual` so Plaid syncs never overwrite it,
  and price history backfills from the earliest lot (or 1 year) immediately.
  The symbol then joins the daily 8:30 PM refresh and the Tracking page
  automatically. (Manual-portfolio positions keep the lenient rename.)
- **Cash classification** is tri-state per security (`is_cash`: undecided /
  cash / not-cash) via `PUT /api/holdings/{id}/cash` (null = undecided).
  Undecided positions with cash-like names ("U S Dollar", "money market",
  "cash sweep", "settlement fund", …) count as cash automatically and surface
  in a **review banner** on the Investments page — confirm or reject them in
  bulk; either choice is explicit and the banner stops asking. The manual
  per-position toggle lives in the row's expand panel ("Mark as cash"),
  not on every row. Cash is excluded from symbol allocation and folds into
  the Cash wedge on both charts.
- **est.** badge: positions whose price is older than 7 days (typical for
  unmapped funds stuck on Plaid's last-reported estimate) show a stale marker
  with the as-of date on hover.

## Deposits & withdrawals (cash-flow ledger)

The Transactions page tracks money moving in and out of accounts:

- **Manual accounts**: an inline form records deposits/withdrawals (date,
  type, amount, description). Rows are editable/deletable (✎ / ✕) and marked
  `manual`. `POST/PUT/DELETE /api/transactions…` — manual accounts only.
- **Plaid accounts**: rows are auto-classified by conservative name patterns
  (deposit, ACH credit, wire in/out, transfer in/out, contribution,
  withdrawal, distribution…) and can be manually marked ↓/↑ (or ↺ back to
  automatic) via `PUT /api/transactions/{id}/type` — the override survives
  re-syncs. Plaid rows themselves stay sync-owned (read-only).
- **Type filter chips** (All / ↓ Deposits / ↑ Withdrawals) plus a per-account
  **cash-flow summary** (total in · total out · net contributed) from
  `GET /api/transactions/summary`.
- Sign convention matches Plaid: positive amount = money out; deposits store
  negative. Flows are a documentation/analysis ledger — they never adjust
  account balances (v1 scope).

## Performance vs contributions (Dietz / TWR / IRR)

The Investments page has a **Performance vs contributions** card (own date range,
default trailing year) computed by `GET /api/performance/money-weighted`:

- **Modified Dietz** — contribution-weighted return: `(end − start − flows) /
  (start + Σ weighted flows)`. Answers "did the portfolio grow, or did I just
  fund it?" (see also the Growth ex-contributions stat).
- **Time-weighted (TWR)** — how the *positions* grew, contribution timing
  aside. Computed on the reconstructed position series (cash isn't in it, so
  boundary-netting flows would double-count — true cash-aware TWR waits for
  cash-inclusive daily valuations).
- **Money-weighted (IRR)** — the rate at which dated cash flows (start value,
  deposits, withdrawals, end value) net to zero; solved by bisection. Your
  personal return.

Valuations are reconstructed daily from purchase lots × forward-filled price
history (constant current quantity for positions without lots). **Sales aren't
tracked yet** — quantities never decrease (buy-and-hold assumption). Deeper
flow coverage: Import page → **Import Plaid history** (`POST
/api/plaid/import-history`, paged /transactions/get, idempotent, up to 120
months; institution-dependent depth).

### Growth chart (`/investments/growth`)

The **Growth chart** page (Investments ▸ Growth chart) is the home for all
performance analysis — the Investments overview stays simple (summary + day
change + allocation). Range presets: 1D 1W 1M 3M 6M YTD 1Y 5Y All (ranges
capped at 30 years), plus manual dates and the portfolio chips (All /
per-account — chips scope the chart and the returns tiles; the returns table
always breaks every portfolio down).

It plots the daily valuation series (`GET /api/performance/daily`) and the
Dietz / TWR / IRR returns (`GET /api/performance/money-weighted`) for the
same range. **Trading days only** (Robinhood-style): Saturdays/Sundays are
always skipped — crypto weekend moves fold into Monday via forward-fill — and
weekdays appear only where a held security actually has a price, so holidays
and pre-entry days never show. Return windows anchor to the first/last day
with data, never an empty zero.

- **Solid line** — portfolio value every day (reconstructed as for the
  money-weighted report)
- **Dashed line** — value *without contributions* (value − cumulative net
  contributions from the range start): the actual profit/loss
- **Green/red bars** — each day's change (right axis), financial-histogram
  style; hover for exact figures
- Summary tiles: start/end value, deposits in, withdrawals out, and P&L both
  with and without contributions
- **Returns card**: Modified Dietz, TWR, IRR + cash-flow count, and the
  per-portfolio table (start / end / net contributions / Dietz / TWR / IRR);
  with a portfolio chip selected, the tiles show that portfolio

### Metals & crypto growth/breakdown pages

`/metals/growth`, `/metals/breakdown`, `/crypto/growth`, `/crypto/breakdown`
(Metals ▾ / Crypto ▾ nav dropdowns) reuse the same growth-chart and
breakdown components — the asset is inferred from the URL. Data comes from
`GET /api/performance/asset-daily?asset=metals|crypto[&symbol=…]`:

- **Metals**: quantity rebuilt from the purchase/sale ledger (g normalized to
  oz), priced from the daily metal refresh. No ledger purchases → no series
  (nothing held = nothing to chart).
- **Crypto**: current holdings quantity for watchlist coins (constant-qty
  reconstruction), priced from the same history table.
- Same trading-day rule (weekends skipped, data-driven weekdays), symbol
  chips (All / GC=F / SI=F / BTC-USD / …), and date presets.

## Daily breakdown (`/investments/breakdown`, `/breakdown` redirects)

The numbers-only sibling of the growth chart: every day's value, daily
change, deposits/withdrawals, and contribution-adjusted value as a plain
table (newest-first toggle, 250 rows at a time with Show more). Same range
presets and portfolio chips as the growth chart; data from
`GET /api/performance/daily`.

## Ledger (generic Plaid-free checkbook)

The **Ledger** page (`/ledger`) is a standalone checkbook for anyone who
never touches Plaid — or for tracking anything at all:

- **Books**: name, kind (Checking / Savings / Cash / … free text), opening
  balance + date, notes. Create as many as you like; removal cascades entries.
- **Register**: dated income/expense entries (description, category with
  suggestions, Money-in/Money-out toggle) with a **running balance** column.
  Entries are stored signed (income +, expense −); balance = opening + Σ.
- **Net worth**: each book has an *in net worth* checkbox (default on) —
  included books' balances flow into Dashboard assets and daily snapshots.

API: `GET/POST /api/ledger/books` · `PUT/DELETE /api/ledger/books/{id}` ·
`PUT /api/ledger/books/{id}/net-worth` · `POST /api/ledger/books/{id}/entries` ·
`PUT/DELETE /api/ledger/entries/{entryId}`.

## Profile, 2FA & Plaid unlink

**Profile page** (`/profile`, click your email in the top bar): first/last
name, email (changing it re-issues the session token), password change
(current-password confirmed), and **TOTP two-factor authentication** —
QR enrollment (scan with any authenticator app, manual key fallback),
code-confirmed activation, password-confirmed disable. With 2FA on, login
returns a short-lived pending token (`typ=2fa`, 5 min) that the auth filter
rejects for API access; the code is verified at `POST /api/auth/2fa/login`. The 2FA screen offers
**"Trust this browser for 30 days"** (on by default): verification then
issues a login-only trust JWT (30-day expiry) that the browser stores and
replays at login to skip the code step. Trust is per-browser, is rejected
for API access, and is invalidated whenever 2FA is re-enrolled or disabled.
API: `GET/PUT /api/profile` · `PUT /api/profile/password` ·
`POST /api/profile/2fa/setup|enable|disable`.

**Forgotten password** (no email provider needed): the login screen's
**Forgot password?** flow uses the authenticator app as the identity proof —
email → TOTP code + new password → auto sign-in (`POST
/api/auth/reset-password/request|confirm`). Only available when 2FA is
enabled; a reset **invalidates the 30-day device trust** and **kills every
existing session**: each password change/reset rotates a random `token_epoch`
embedded in session JWTs (`pe` claim), and the auth filter rejects mismatched
epochs — no timing windows. Changing your password from the Profile page
returns a fresh token so you stay signed in while other devices drop.

**Unlinking Plaid**: Tracking page → each connection has an `unlink ✕`
button (`DELETE /api/plaid/connections/{id}`) with a confirm dialog. It
removes the connection's accounts, transactions, positions and lots —
securities, price history, manual accounts and ledger books are kept.

**Plaid Sync page** (`/plaid`): per-connection control instead of one
big-bang sync. Each linked connection has its own `⟳ Sync` button
(`POST /api/plaid/connections/{id}/sync` — transactions + balances +
holdings for that item only, in its own transaction so a broken item
can't poison the rest). The page also lists your failed Plaid responses
from the payload log (`GET /api/plaid/failed-logs`, scoped to your
connections) with a **Retry failed items** button
(`POST /api/plaid/retry-failed`) that re-runs the full sync for every
affected connection — the same processing a webhook notification would
trigger — so transient failures get another chance without touching
anything else.

**Users**: anyone can self-register (`POST /api/auth/register` → login
page → "New here? Create an account"). There is no admin role yet —
user management (admin-created users, roles) is a planned follow-up.

### Server-side password reset (no 2FA, no email)

For self-hosted lockouts where the operator owns the machine but has no 2FA
enrolled (and no email provider), a CLI mode is built into the backend — it
reuses the app's own BCrypt hashing and token-epoch rotation:

```powershell
cd backend
.\mvnw.cmd spring-boot:run "-Dspring-boot.run.arguments=--spring.main.web-application-type=none --reset.password=user@example.com --reset.new-password=NewPass123"
```

Optional `--reset.disable-2fa` also wipes the authenticator enrollment. The
command prints a confirmation and exits (no web server starts, so it can run
alongside a live instance). Trust boundary = machine/DB access; never
exposed over HTTP.

## UI shell & theming

The app shell is a **fixed left sidebar** (the `app-topbar` component — pages
kept their include, so nothing per-page changed). Sidebar footer controls,
all persisted per browser via `ThemeService` (`<html>` data attributes):

- **Layout templates** (compare live): `▤` Classic (240px labeled) · `▯` Rail
  (64px icon-only, sections open as flyouts) · `◧` Collapsible (toggle «/»)
- **Theme**: 🌙/☀️ light/dark (`html[data-theme]`)
- **Palette**: 💵/🧧 greenback ↔ red envelope (`html[data-palette]`) —
  greenback: aged-paper neutrals + engraved banknote green accent +
  treasury-seal red; red envelope (Asian prosperity): warm ivory +
  hongbao vermilion (`#c8102e`), dark mode is lacquer-and-candlelight
  maroon. All accent tints flow from `--accent`/`--accent-rgb` and the
  Chart.js lines/donut slice via `ThemeService.accentColor()`. Palette and
  light/dark are independent; --gain/--loss stay governed by the W/A
  convention rules so the convention toggle works under either palette
- **Color convention**: `W`/`A` — Western (green = up) vs Asian (red = up).
  Swaps the global `--gain`/`--loss` tokens used by every `.positive` /
  `.negative` rule and the growth-chart bars (canvas reads ThemeService)
- **Mobile** (<900px): sidebar becomes an on-demand drawer (☰ burger +
  backdrop); nav sections are accordions that auto-open for the active page

### Help & FAQ (`/faq`)

In-app guide (sidebar ❓ Help & FAQ): accordion sections covering every page
and feature — basics & net-worth formula, the daily 8:30 PM scheduler, each
page's purpose, tickerless-fund symbol assignment, deposits/withdrawals,
metals/crypto/real-estate/other-assets/ledger, Plaid unlinking, imports,
profile/2FA/forgotten-password flows, and a glossary of Dietz / TWR / IRR
with the known approximations.

## URL note

The Investments section lives under `/investments…` (renamed from
`/holdings…`, which still redirects). API paths remain `/api/holdings…`.

## API overview

| Method | Path                        | Description                          |
|--------|-----------------------------|--------------------------------------|
| POST   | /api/auth/register          | Create user, returns JWT             |
| POST   | /api/auth/login             | Login, returns JWT                   |
| GET    | /api/accounts               | Linked accounts with balances        |
| PUT    | /api/accounts/{id}/cash-balance | Set/clear a manual account's cash |
| GET    | /api/transactions?accountId=| Recent transactions for an account   |
| POST   | /api/plaid/link-token       | Link token for the Plaid Link widget |
| POST   | /api/plaid/exchange         | Exchange public token + initial sync |
| POST   | /api/plaid/sync             | Manual re-sync                       |
| POST   | /api/plaid/connections/{id}/sync | Sync ONE connection (own txn)  |
| GET    | /api/plaid/failed-logs      | My failed Plaid payload-log entries |
| POST   | /api/plaid/retry-failed     | Re-sync connections with failures   |
| POST   | /api/plaid/webhook          | Plaid webhook receiver (async sync)  |
| GET    | /api/net-worth              | Assets / liabilities / net worth     |
| GET    | /api/net-worth/history      | Daily snapshot history for the chart |
| POST   | /api/import/hsbc            | Import HSBC holdings (+history) files |
| POST   | /api/import/prices          | Import Symbol,Date,Price file (indices) |
| GET    | /api/benchmarks             | Index/benchmark latest prices + day change |
| GET    | /api/benchmarks/performance | Index performance over a date range |
| GET    | /api/sync-logs              | Raw Plaid payload audit log |
| POST   | /api/plaid/sync-investments | Investments-only sync (banks untouched) |
| PUT    | /api/holdings/{id}/dates    | Set/clear purchase & sale reference dates |
| GET    | /api/real-estate            | Real estate properties + expense ledgers |
| POST   | /api/real-estate            | Add a property                             |
| GET/PUT| /api/real-estate/settings   | Net-worth inclusion toggle + equity counted |
| POST   | /api/real-estate/{id}/expenses | Add an improvement expense line        |

## Notes / TODO for production

- Verify Plaid webhook JWTs (see `/webhook/authentication` in Plaid docs).
- Set a strong `JWT_SECRET` env var; change DB credentials.
- Going live: switch `plaid.base-url` to `https://production.plaid.com`
  (requires Plaid production approval). `plaid.products` lists the products
  verified as enabled on this account: transactions, investments, auth,
  liabilities, identity. In production each product must be approved in the
  Plaid dashboard before live links can use it; remove unapproved products
  from that list or Plaid will reject the link token. (Income verification
  is NOT enabled on this account — request it via the Plaid dashboard if
  ever needed.)
- Net worth classification: assets = depository/investment/broker;
  liabilities = credit/loan/student (see `NetWorthService`).

## Project status

Actively developed. The core product is complete and in daily use; the roadmap
below is optional polish, not missing foundations.

### What works today

- **Multi-user & privacy** — registration/login with JWT sessions, optional 2FA,
  and complete per-user data isolation.
- **Bank & brokerage linking (Plaid)** — connect depository, credit, investment,
  and crypto accounts; automatic daily sync plus on-demand sync with an
  idempotent payload-replay audit log.
- **Net worth dashboard** — assets, liabilities, and net worth over time with a
  rolling history chart; investment net worth broken out separately.
- **Investments** — holdings with live and stored prices, day change, cost basis,
  purchase lots, realized P&L (FIFO / LIFO / lot-targeted sales), dividends,
  and tax-lot bulk import.
- **Everything else you own** — precious-metals ledger, crypto watch, real
  estate with expense ledgers, a manual stock ledger, and other assets.
- **Market data** — quotes, a live snapshot page, and benchmark comparison.
- **Imports & transactions** — spreadsheet imports, a transaction ledger, and
  manual entry for anything not covered by a linked account.
- **A polished UI** — light/dark/matrix themes, multiple color palettes, and a
  responsive layout that works on phones (portrait and landscape).

### Roadmap (ideas, not promises)

- Plaid webhooks for near-real-time updates (the daily scheduler covers refreshes today).
- Optional access gate for self-hosters who want to keep registrations closed.
- More import formats and richer reporting.

Contributions and forks welcome — see the [License](#license).

## License

Released under the [MIT License](LICENSE) — you are free to fork, modify,
and distribute this project for any purpose, including commercially, as
long as the copyright notice is kept. See the [LICENSE](LICENSE) file for
details.
TESTLINK: <a href="https://github.com" target="_blank">target test</a>