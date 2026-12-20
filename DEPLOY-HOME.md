# Deploy — host it yourself at home

Run the app on your home machine and publish it at a public address. Other
people can register their own accounts (that's the demo design — registration
is open, protected by the honeypot, time-trap, and rate limiting).

**What you need:**

- Your PC (stays on, plugged into power, not sleeping)
- A **domain** — required for a trusted browser certificate (Let's Encrypt).
  ~$10/yr. Any registrar; point it at your home IP (see step 3)
- Router admin access (port forwarding)
- The single-jar build (website + API in one file — this guide runs it on
  port **8040**, because 8080 is taken on the host; change `server.port`
  in the config if you ever need a different one)

---

## Step 1 — Build the jar and copy it over

On your dev machine, run **`build-jar.bat 1.0.0`** (double-click or terminal)
— it builds the Angular frontend, bakes it into the backend jar, and leaves
`networth-1.0.0.jar` in the project root.

Copy that jar to the host machine as **`C:\networth\app.jar`** (the service
config in step 2 references that exact name).

On the host, create **`C:\networth\application-local.properties`** — this
file is the host's ENTIRE configuration:

```properties
spring.datasource.username=networth
spring.datasource.password=<the postgres password you set on the host>
server.port=8040
# REQUIRED — your public origin. Without it, logins get 403 on the public
# URL (the committed default only allows http://localhost:4200, and even
# same-origin POSTs carry an Origin header that Spring validates).
app.cors.allowed-origins=https://tracker.yourdomain.com
app.jwt.secret=<a FRESH 96-char random secret — generate on the host, see below>
# Optional (only if you want bank syncing on the host). NOTE: the client
# ID is the same in sandbox and production — only the SECRET differs:
#plaid.client-id=...
#plaid.client-secret=...          # sandbox secret, or production secret if:
#plaid.base-url=https://production.plaid.com
```

Generate the secret right on the host (PowerShell):

```powershell
$b=[byte[]]::new(48); [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); -join ($b | ForEach-Object { $_.ToString('x2') })
```

> The dev project's `setup.ps1` is NOT needed on the host — it's a wizard for
> the project folder (it would also leave a stray `backend\` directory). The
> file above is simpler and is exactly what the service reads.
>
> Multi-user note: the host's database starts EMPTY and stays on the host —
> every person (you included) registers their own account on it, and each
> account sees only its own data.

On the host machine, install **Java 25** if it isn't there already:
https://adoptium.net → Temurin JDK/JRE 25, Windows x64 `.msi`, keep the
default options (it puts `java` on PATH). Verify: `java -version`.

Also decide where PostgreSQL runs — on the host or anywhere else reachable;
then set `spring.datasource.*` accordingly in the host's
`application-local.properties`.

**Database setup on a Windows host** — in pgAdmin or psql **as the `postgres`
superuser**. Create the role and database so the app OWNS its database, and
grant it the public schema (PostgreSQL 15+ no longer lets ordinary users
create tables there by default — Flyway needs that):

```sql
-- 1. the app's role (skip if it already exists)
CREATE ROLE networth LOGIN PASSWORD 'a-strong-password';

-- 2. the database, owned by that role
CREATE DATABASE networth OWNER networth;

-- 3. INSIDE the networth database: let it create tables (PG 15+)
GRANT ALL ON SCHEMA public TO networth;
```

If the database already exists but was created by `postgres` — the usual
cause of *"cannot connect ... connect privilege"* startup errors — repair it
instead (run 1–2 while connected to the `postgres` database, 3 while
connected to `networth`):

```sql
ALTER DATABASE networth OWNER TO networth;
GRANT CONNECT ON DATABASE networth TO networth;
GRANT ALL ON SCHEMA public TO networth;
```

## Step 2 — Run it as a Windows service (survives reboots, auto-restarts)

Download **WinSW** (single exe, no install):
https://github.com/winsw/winsw/releases → `WinSW-x64.exe`
Rename to `C:\networth\networth-service.exe`, and create
`C:\networth\networth-service.xml`:

```xml
<service>
  <id>networth</id>
  <name>Net Worth Tracker</name>
  <description>Self-hosted net worth tracker</description>
  <executable>java</executable>
  <arguments>-jar C:\networth\app.jar --server.address=127.0.0.1 --spring.config.additional-location=file:C:\networth\application-local.properties</arguments>
  <onfailure action="restart" delay="10 sec"/>
  <logpath>C:\networth\logs</logpath>
  <log mode="roll-by-size">
    <sizeThreshold>10240</sizeThreshold>
    <keepFiles>5</keepFiles>
  </log>
</service>
```

Install & start (admin terminal):

```powershell
cd C:\networth
.\networth-service.exe install
.\networth-service.exe start
```

Test locally first: http://localhost:8040 should show the app.
(Manage later with `start` / `stop` / `restart` / `uninstall`.)

Note `--server.address=127.0.0.1`: Java then listens **only** on localhost,
so nothing can reach the app except Caddy — no firewall rule for Java needed
and no accidental direct access to port 8040 from the network.

> **Recommended hardening:** replace `<executable>java</executable>` with the
> full path to your Java 25 binary (find it with `where.exe java`, e.g.
> `C:\Program Files\Java\jdk-25.0.5.1\bin\java.exe`). Services resolve PATH
> differently than your terminal, so a bare `java` can silently pick up an
> old JRE and fail with `UnsupportedClassVersionError`. **Replace** the value —
> never add a second `<executable>` line; duplicates make WinSW keep using
> the first one.

> No-service option: just double-click a `java -jar app.jar ...` script —
> fine for occasional use, but the app dies on reboot/logout.

## Step 3 — Get a stable address for your home

**If your ISP gives you a static IP:** point your domain's **A record**
straight at it (e.g. `tracker.yourdomain.com → 203.0.113.42`). Done — skip
to step 4.

**If your IP changes (most homes):** use free dynamic DNS:

- **DuckDNS** (simplest): sign up at https://www.duckdns.org, get
  `yourname.duckdns.org`, create a token, and update it from your PC with a
  tiny scheduled task:
  ```powershell
  Invoke-WebRequest "https://www.duckdns.org/update?domains=yourname&token=YOUR_TOKEN&ip="
  ```
  (Task Scheduler → run every 5 minutes, or use the router's built-in DDNS
  client if it supports DuckDNS.)
- Your domain can then CNAME to the DuckDNS name, or just use the DuckDNS
  hostname directly for the certificate.

Or ask your ISP for a static IP (some charge a few dollars/month).

## Step 4 — Port-forward the router

In your router's admin page (usually `http://192.168.x.1`):

1. **Reserve a local IP** for your PC (DHCP reservation / static binding) —
   otherwise the forward breaks when the PC's local IP changes
2. Forward **TCP 80 → PC:80** and **TCP 443 → PC:443**
   (Do NOT forward 8040 or anything else — the proxy in step 5 is the only
   door.)

⚠️ Check your ISP: some residential plans block inbound 80/443. Test from
your phone on mobile data (step 6). If blocked, options: ask the ISP, use a
non-standard port (ugly URLs), or use the Cloudflare Tunnel route (DEPLOY.md)
which needs no inbound ports at all.

## Step 5 — HTTPS with Caddy (the easy TLS)

Download Caddy (free, no install):

1. Open https://github.com/caddyserver/caddy/releases/latest
2. Under **Assets**, download `caddy_<version>_windows_amd64.zip`
   (ARM laptop? use `..._windows_arm64.zip` — currently v2.11.x)
3. Extract `caddy.exe` from the zip into `C:\networth\`

Create `C:\networth\Caddyfile`:

```
tracker.yourdomain.com {
    reverse_proxy 127.0.0.1:8040
}
```

Optional but recommended — security headers. ⚠️ The CSP **must** allow
`cdn.plaid.com` for scripts and frames, or Plaid Link breaks with
*"failed to load plaid link script"*:

```
tracker.yourdomain.com {
    encode zstd br gzip deflate
    header {
        X-Frame-Options DENY
        X-Content-Type-Options nosniff
        Referrer-Policy strict-origin-when-cross-origin
        Content-Security-Policy "default-src 'self'; script-src 'self' https://cdn.plaid.com; img-src 'self' data:; connect-src 'self' https://*.plaid.com; frame-src 'self' https://cdn.plaid.com https://*.plaid.com; style-src 'self' 'unsafe-inline'"
    }
    reverse_proxy 127.0.0.1:8040
}
```

(`encode` lists are tried in order against the browser's `Accept-Encoding` —
zstd first for modern clients, br/gzip/deflate as fallbacks.)

**Do NOT add any `Cache-Control` / `Pragma` / `Expires` header directives to
the Caddyfile.** The app sets its own caching policy (`StaticCacheFilter`):
content-hashed bundles get `immutable, 1 year`, while `index.html` and the
SPA fallback get `no-cache` so every device picks up new deploys immediately.
A stale Caddyfile rule here once caused phones to keep serving an old cached
app (missing new features) for days after a deploy — and duplicated
security-header blocks (visible as `X-Frame-Options: DENY,DENY`) are a sign
the file has drifted from this template. Keep exactly ONE `header { … }`
block, with no cache directives.

Run it (test first, then as a service):

```powershell
cd C:\networth
.\caddy.exe run
```

Caddy **automatically obtains and renews the Let's Encrypt certificate** —
no certbot, no cron. First run takes a few seconds; watch for
"certificate obtained successfully".

**To make Caddy survive reboots**, wrap it in WinSW exactly like the app:
download a second `WinSW-x64.exe` → `C:\networth\caddy-service.exe`, and
create `C:\networth\caddy-service.xml`:

```xml
<service>
  <id>caddy</id>
  <name>Caddy Reverse Proxy</name>
  <executable>C:\networth\caddy.exe</executable>
  <arguments>run --config C:\networth\Caddyfile</arguments>
  <onfailure action="restart" delay="5 sec"/>
  <logpath>C:\networth\logs</logpath>
  <log mode="roll-by-size">
    <sizeThreshold>10240</sizeThreshold>
    <keepFiles>3</keepFiles>
  </log>
</service>
```

```powershell
cd C:\networth
.\caddy-service.exe install
.\caddy-service.exe start
```

The first Windows Firewall prompt is for **Caddy** — tick it (Private +
Public). Java needs no prompt at all (localhost-only, see step 2).

> **ISP blocks port 80?** Use the DNS challenge instead (no inbound needed
> for issuance): host your DNS at Cloudflare (free) and use:
> ```
> {
>     email you@example.com
>     dns cloudflare {CLOUDFLARE_API_TOKEN}
> }
> tracker.yourdomain.com {
>     reverse_proxy 127.0.0.1:8040
> }
> ```
> Certificates still auto-renew; only port 443 needs forwarding.

## Step 6 — Test from outside

On your phone, **off Wi-Fi** (mobile data): open
`https://tracker.yourdomain.com` → padlock shown → register → done.

## Updating the app

```powershell
# dev machine: rebuild (Step 1), then copy the new jar to C:\networth\app.jar
# on the host:
C:\networth\networth-service.exe restart
```

Flyway runs any new migrations automatically on boot.

---

## Security checklist (home exposure is different from a VPS)

- [ ] **Only ports 80/443 forwarded**, only to this PC. Never forward RDP
      (3389), never expose anything else on the machine
- [ ] Windows Firewall: allow `java.exe`/`caddy.exe` on **public** network
      profile only if needed — the proxy talks to Java over localhost, so
      in practice only Caddy needs inbound 80/443
- [ ] Fresh random `app.jwt.secret` in the server's properties file
- [ ] App defenses are on by default: rate limiting (5 registrations/IP/h,
      10 auth attempts/IP/15min), registration honeypot + time-trap, JWT
      auth everywhere, 2FA available per user
- [ ] Check your **ISP's terms** — some residential contracts prohibit
      servers; a personal tracker is low-volume but worth knowing
- [ ] **Hide your home IP (optional, free):** proxy your DNS record through
      Cloudflare (orange cloud). Visitors then hit Cloudflare's edge, and
      your home IP isn't in the DNS response. Caveat: determined attackers
      can still find old/pre-proxy IPs, so treat this as obfuscation, not
      a wall. (If you want a real wall: Cloudflare Tunnel + Access —
      DEPLOY.md — which also removes the need for port-forwarding entirely.)
- [ ] PC power settings: never sleep/hibernate; consider a UPS if you care
      about uptime
- [ ] Backups: your whole database is one PostgreSQL dump away —
      `pg_dump networth > backup.sql` on a schedule beats any fancy scheme

## Troubleshooting

| Symptom | Fix |
|---|---|
| Works on localhost, dead from outside | Port-forward wrong / ISP blocks 80/443 / Windows Firewall blocking Caddy |
| Caddy: "certificate obtained" never appears | DNS doesn't point here yet, or inbound 80 blocked (use DNS challenge) |
| Certificate warnings | Domain/CNAME not resolving to you yet — check with `nslookup tracker.yourdomain.com` |
| App down after reboot | Service not installed (step 2) or Java not on the service's PATH — use the full path to `java.exe` in the XML |
| `UnsupportedClassVersionError ... class file version 61.0 / 55.0` at startup | The host's Java is too old — this app requires **Java 25** (Boot's launcher alone needs 17+). Install Temurin 25 (adoptium.net) and point the service XML's `<executable>` at its full `java.exe` path, then restart the service |
| `permission denied to database` / connect-privilege error at startup | The DB is owned by `postgres` and the app role lacks CONNECT — run the repair block in step 1 (`ALTER DATABASE ... OWNER TO` + `GRANT CONNECT`) |
| `permission denied for schema public` on first boot | PostgreSQL 15+ blocks table creation for ordinary users — `GRANT ALL ON SCHEMA public TO networth;` inside the networth database |
| Login/register returns **403** on the public URL but works on localhost | `app.cors.allowed-origins` still holds the default `http://localhost:4200` — add your public origin to the host's properties and restart the service |
| Blank white page in one browser only | Stale cache from an earlier failed deploy — hard-refresh (Ctrl+Shift+R) or test incognito; if still blank, check F12 → Network for 404ing `.js` chunks |
| Theme/dark-mode/palette toggles do nothing on the public site (but work on localhost) | The production CSP blocked Angular's critical-CSS inline script, leaving `styles.css` stuck at `media="print"` so the theme rules never applied. Fixed by `optimization.styles.inlineCritical: false` in `frontend/angular.json` — **do not re-enable critical-CSS inlining** while the CSP has no `'unsafe-inline'` for scripts. Symptom check: F12 console shows "Executing inline script violates ... Content Security Policy" |
| Slow from outside | Normal — home upload speeds are the bottleneck; the app is light, pages will still feel fine |