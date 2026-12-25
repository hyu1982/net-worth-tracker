# Plaid Setup Guide — from zero to production

Plaid is what lets the app connect to real bank and brokerage accounts. It is
**entirely optional**: everything else (manual accounts, holdings, metals,
crypto, imports, ledger) works without it.

There are two Plaid environments, and they are completely separate worlds:

| | Sandbox | Production |
|---|---|---|
| What it connects to | Fake test institutions with fake data | **Real banks, real money accounts** |
| Approval needed | None — instant | Plaid reviews your app (days–weeks) |
| Keys | Sandbox Client ID + Secret | Production Client ID + Secret |
| API address | `https://sandbox.plaid.com` | `https://production.plaid.com` |

An item (connection) created in sandbox **does not exist** in production and
vice-versa — when you switch environments you must link every account again.

---

## Part 1 — Developer account & sandbox (10 minutes, free)

### 1. Create the account

1. Go to <https://dashboard.plaid.com> → **Sign up**
2. Choose **"Developer"** / build-and-test track (not the sales form)
3. Verify your email. You land in the dashboard with a default **Test team**.

### 2. Find your sandbox keys

1. In the dashboard, open **Team Settings** (gear icon, or the team name at the
   top) → **Keys**
2. Make sure the environment selector shows **Sandbox / Keys**
3. Copy the **Client ID** and the **Secret** (the secret starts with characters
   and is shown once per reveal — treat it like a password)

### 3. Enable the products this app uses

Still in **Team Settings**, open **Products** and make sure these are enabled
for your team (they're all free in sandbox):

- **Transactions**
- **Investments**
- **Auth**
- **Liabilities**
- **Identity**

These match the app's `plaid.products` setting. (If a product you need is
missing, the Link popup will fail when connecting that account type.)

### 4. Give the keys to the app

From the project root:

```powershell
.\setup.ps1
```

Paste the Client ID and Secret when prompted. They're written to
`application-local.properties` (gitignored — never committed). Restart the
backend if it's running.

### 5. Connect a test account

Click **+ Link accounts** in the app. In the Plaid popup:

- Search for or pick **"Plaid Test Item"** (or any "standard_bank" test
  institution)
- Username: `user_good` — Password: `pass_good`
  (use `user_bad` / `pass_bad` to see how errors behave)

You'll get a fully populated fake bank account with transactions. For test
investment data, pick a test institution offering investments and use the
test credentials listed in the dashboard under **Test Oauth Inconsistencies /
Test credentials** for that product.

### Sandbox quirks to know

- Sandbox randomly throws `ITEM_LOGIN_REQUIRED` on some items — it's a
  simulation of real-world session expiry, not a bug in the app. Re-link or
  just retry the sync.
- Sandbox data resets occasionally; that's normal.

---

## Part 2 — Going to production (the real thing)

⚠️ Production means real credentials for real financial accounts. Plaid is
read-only (it cannot move money), but the bar for approval is real.

### 1. What Plaid requires before approving you

From the dashboard (**Team Settings → Production** / "Get production access"),
you'll be asked for:

- **A real, working application** — a URL people can visit describing your app
  (for this project: your GitHub repo README or a simple page works)
- **Privacy policy** — required, publicly reachable. Must say what data you
  collect (account balances, transactions), that it's stored locally/on your
  infrastructure, and how users contact you
- **Terms of use** — also expected for anything beyond pure personal use
- **Use-case description** — what the app does with the data and why
- **Business verification** — Plaid verifies you/your organization

Review typically takes several business days to a few weeks. Pure hobby
projects do get approved when the privacy policy and use case are clear —
but expect questions.

### 2. Request each product for production

In **Team Settings → Products**, each product (Transactions, Investments,
Auth, Liabilities, Identity) has a separate **production request**. Request
only what the app actually uses. Approvals can come at different times.

### 3. Switch the app to production

Once approved, get the **production Secret** (Team Settings → Keys → switch
the environment selector to **Production**). Then:

1. Re-run the wizard with the production values:
   ```powershell
   .\setup.ps1
   ```
   (Client ID is usually the same string across environments; the Secret and
   the base URL are what change.)
2. Point the app at the production API — in `application-local.properties`:
   ```properties
   plaid.base-url=https://production.plaid.com
   ```
   (or set `PLAID_BASE_URL` if you use environment variables)
3. **Re-link every account.** Sandbox connections don't exist in production —
   unlink the old test items (Tracking page → ✕) and link your real accounts
   fresh.

Mismatched environment is the #1 error: a sandbox key against
`production.plaid.com` (or vice-versa) returns an "invalid credentials"-style
error immediately. If linking suddenly fails after a switch, check that the
key and the base URL are from the **same** environment.

### 4. (Optional but recommended) Webhooks

Webhooks make Plaid push you "new transactions available" notices instead of
waiting for the daily sync. This app gates webhooks with a URL secret:

1. Generate a long random token, e.g. re-run the generator:
   ```powershell
   powershell -NoProfile -Command "$b=[byte[]]::new(32);[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b);-join ($b | ForEach-Object { $_.ToString('x2') })"
   ```
2. Put it in `application-local.properties`:
   ```properties
   plaid.webhook-token=<the token>
   ```
3. In the Plaid dashboard (**Team Settings → Webhooks**), set the webhook URL
   to:
   ```
   https://<your-host>/api/plaid/webhook/<the token>
   ```
4. Restart the backend. With no token configured, the endpoint refuses all
   calls — that's intentional.

Note: webhooks require your server to be reachable from the internet over
HTTPS. If it isn't (e.g. localhost only), skip webhooks — the nightly evening
sync covers freshness fine.

### 5. Cost awareness

Plaid's free tier covers a modest number of linked accounts (the dashboard
shows your usage and current pricing). A personal tracker with a handful of
accounts typically stays within free limits — but check **Team Settings →
Usage/Pricing** before linking many institutions.

---

## Quick reference

| Task | Where |
|---|---|
| Sandbox keys | Dashboard → Team Settings → Keys (Sandbox) |
| Production secret | Dashboard → Team Settings → Keys (Production) |
| Product approvals | Dashboard → Team Settings → Products |
| Production access request | Dashboard → Team Settings → Production |
| Webhook URL | Dashboard → Team Settings → Webhooks |
| App-side config | `application-local.properties` (gitignored) via `setup.ps1` |
| Test login (sandbox) | `user_good` / `pass_good` |