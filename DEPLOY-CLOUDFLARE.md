# Deploy — Cloudflare Tunnel option (no port forwarding, no Caddy, no certs)

An alternative to `DEPLOY-HOME.md` for publishing NetWorth 360 from your own
machine. Instead of opening ports on your router and running a reverse proxy
(Caddy) with Let's Encrypt certificates, you run a small Cloudflare agent
(`cloudflared`) that makes an **outbound-only** connection to Cloudflare.
Visitors connect to Cloudflare's edge; Cloudflare pushes the request down the
tunnel to your machine. Nothing is exposed to the internet.

```
Browser ──HTTPS──▶ Cloudflare edge ──tunnel (outbound QUIC from your box)──▶ cloudflared ──▶ app on 127.0.0.1:8040
            (Universal SSL,                (no inbound ports,                  (localhost only)
             auto-renewed,                  no firewall rules needed)
             TLS 1.2+ floor)
```

**What you get over the Caddy approach:**

- No router port forwarding, no firewall rules, no exposed attack surface
- No certificate lifecycle — Cloudflare manages the public cert (Universal
  SSL, auto-renewed) and the origin cert is valid for 15 years
- The app binds to `127.0.0.1` only; the tunnel is the only door
- Free tier is plenty (tunnels + Universal SSL cost nothing)

**What you need:**

- Your machine (stays on, plugged into power, not sleeping) — this guide uses
  Windows + WinSW for services; macOS/Linux notes at the bottom
- A **domain whose DNS is hosted on Cloudflare** (free plan works; move or
  add the zone at https://dash.cloudflare.com)
- Java 25 and PostgreSQL on (or reachable from) the host — same as
  `DEPLOY-HOME.md` steps 1
- `cloudflared.exe` — portable single file from
  https://github.com/cloudflare/cloudflared/releases
- **WinSW** (Windows service wrapper) — https://github.com/winsw/winsw/releases

---

## Step 1 — Build the jar and set up the app

Same as `DEPLOY-HOME.md` step 1: run **`build-jar.bat <version>`**, copy the
jar to the host as **`C:\networth\app.jar`**, install Java 25, and create the
PostgreSQL role/database (the SQL in `DEPLOY-HOME.md`).

Create **`C:\networth\application-local.properties`**:

```properties
spring.datasource.username=networth
spring.datasource.password=<the postgres password you set on the host>
server.port=8040
server.address=127.0.0.1
# REQUIRED — your public origin(s), or logins get 403 on the public URL:
app.cors.allowed-origins=https://yourdomain.com,https://www.yourdomain.com
# Generate a FRESH 96-char secret on the host (PowerShell):
#   $b=[byte[]]::new(48); [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); -join ($b | ForEach-Object { $_.ToString('x2') })
app.jwt.secret=<generated secret>
# Optional (bank syncing):
plaid.client-id=...
plaid.client-secret=...          # production secret if:
plaid.base-url=https://production.plaid.com
```

Test-run it before wiring anything up:

```bat
java -jar C:\networth\app.jar --server.port=8040 --server.address=127.0.0.1
```

`http://localhost:8040` should load the app, and the startup log should show
Flyway migrating cleanly (on a fresh database it runs every migration,
including the latest ones). Stop it (Ctrl+C) before continuing.

## Step 2 — Create the tunnel

Recommended: **dashboard-managed** tunnel (no CLI login needed):

1. https://one.dash.cloudflare.com → **Networks → Tunnels → Create a tunnel**
2. Choose **Cloudflared**, name it (e.g. `networth360`), Windows installer
3. Copy the command token shown, or just note the **Tunnel ID** (a UUID) —
   you'll download the credentials JSON next

Then on the host, run once (replace `<TOKEN>` with the token from the
dashboard — `cloudflared.exe` is portable, keep it in `C:\networth`):

```bat
C:\networth\cloudflared.exe service install <TOKEN>
```

> **Prefer manual control instead of `service install`?** Skip it — you'll
> run cloudflared from a config file in step 5. Either way you need the
> **credentials JSON**: dashboard → your tunnel → **... → Download
> connector** (or the token route above places it automatically). It lives at
> `C:\Users\<you>\.cloudflared\<TUNNEL_ID>.json`. **Treat it like a
> password** — possession of the file = control of the tunnel.

**Moving an existing tunnel to a new machine?** Don't create a new one —
download the credentials JSON from the dashboard, copy it to the new machine,
and reuse the same tunnel + DNS. (This is exactly how the .29 → .15
production cutover was done.)

## Step 3 — Point DNS at the tunnel

Cloudflare dashboard → your zone → **DNS → Records**:

| Type | Name | Content | Proxy |
|---|---|---|---|
| CNAME | `@` (or the tunnel's public hostname you configured) | `<TUNNEL_ID>.cfargotunnel.com` | Proxied (orange cloud) |
| CNAME | `www` | `<TUNNEL_ID>.cfargotunnel.com` | Proxied |

The dashboard's tunnel "Public hostname" wizard usually creates these for
you. If a hostname already exists as another record type, **edit** it to
become a proxied CNAME to `<TUNNEL_ID>.cfargotunnel.com` — don't create
duplicates.

## Step 4 — Install the app as a service

Same as `DEPLOY-HOME.md` step 2: rename `WinSW-x64.exe` to
`C:\networth\networth-service.exe`, create `networth-service.xml` beside it,
and from an elevated prompt:

```bat
cd C:\networth
networth-service.exe install
networth-service.exe start
```

The service XML from `DEPLOY-HOME.md` works as-is (it already passes
`--server.address=127.0.0.1` and the `--spring.config.additional-location`).
Point `<executable>` at your full Java 25 path.

## Step 5 — Configure cloudflared

Create **`C:\networth\cloudflared.yml`**:

```yaml
tunnel: <TUNNEL_ID>
credentials-file: C:\Users\<you>\.cloudflared\<TUNNEL_ID>.json

ingress:
  - hostname: yourdomain.com
    service: http://localhost:8040
  - hostname: www.yourdomain.com
    service: http://localhost:8040
  # Required catch-all:
  - service: http_status:404
```

The hostnames must match the DNS records from step 3, and the port must match
`server.port`. Test-run:

```bat
C:\networth\cloudflared.exe --config C:\networth\cloudflared.yml tunnel run <TUNNEL_NAME>
```

> **`--config` is a GLOBAL flag — it must come BEFORE the subcommand**
> (`--config <file> tunnel run <name>`, never `tunnel run --config ...`).

**Expected good output:** pre-checks PASS, then `Registered tunnel
connection` four times (one per Cloudflare edge). Leave it running and check
`https://yourdomain.com` — it should load.

### The cert.pem gotcha (most common failure)

If you see:

```
ERR Cannot determine default origin certificate path. No file cert.pem in
[~/.cloudflared ~/.cloudflare-warp ~/cloudflare-warp]
```

cloudflared looks for `cert.pem` **only in default user-profile locations** —
not next to the credentials file. Fix:

1. In the Cloudflare dashboard, open your tunnel → **... → Download
   connector** (or regenerate) to obtain the bundle, or copy `cert.pem` from
   wherever the tunnel was originally created;
2. Place it at **`C:\Users\<the user running cloudflared>\.cloudflared\cert.pem`**.

Alternative: set `TUNNEL_ORIGIN_CERT=C:\networth\cloudflared\cert.pem` as an
environment variable (system environment, so services see it too).

This certificate does **not** expire for 15 years; you never renew it.

## Step 6 — Install the tunnel as a service

Stop the console test run (Ctrl+C) first — two connectors on one tunnel is
fine *for redundancy*, but for a single-host setup you want exactly one, and
on a migration you must not have the old machine's connector still running
(see "Cutover" below).

Rename a second copy of `WinSW-x64.exe` to `C:\networth\cloudflared-service.exe`
and create `C:\networth\cloudflared-service.xml`:

```xml
<service>
  <id>cloudflared</id>
  <name>Cloudflare Tunnel</name>
  <description>Cloudflare tunnel for the NetWorth 360 public hostname</description>
  <executable>C:\networth\cloudflared.exe</executable>
  <arguments>--config C:\networth\cloudflared.yml tunnel run <TUNNEL_NAME></arguments>
  <onfailure action="restart" delay="10 sec"/>
  <logpath>C:\networth\logs</logpath>
  <log mode="roll-by-size">
    <sizeThreshold>10240</sizeThreshold>
    <keepFiles>5</keepFiles>
  </log>
</service>
```

From an elevated prompt:

```bat
cd C:\networth
cloudflared-service.exe install
cloudflared-service.exe start
sc query cloudflared
```

`STATE : 4 RUNNING` and the site loading = done. Both services now survive
reboots and restart themselves on failure. Logs roll in `C:\networth\logs`.

## Step 7 — Harden (one-time, in the dashboard)

- **SSL/TLS → Edge Certificates → Minimum TLS** → **1.2**
  (TLS 1.0/1.1 handshakes get refused; every browser since ~2014 is fine)
- **SSL/TLS → Edge Certificates → Always Use HTTPS** → on
  (http:// visitors get bounced to https://)
- Leave **TLS 1.3** enabled (default)

Verify from anywhere:

```bat
curl -s --tlsv1.1 --tls-max 1.1 https://yourdomain.com   ; rem should FAIL
curl -s --tlsv1.2 --tls-max 1.2 https://yourdomain.com   ; rem should work
```

---

## Cutover — moving the public site to a new machine

Cloudflare load-balances across **all** connected connectors of a tunnel. If
two machines run the same tunnel, traffic splits between them — some requests
hit the new box, some the old one. The safe order:

1. Get the new machine fully up (app + tunnel service), and confirm its
   connector shows in the dashboard (Networks → Tunnels → your tunnel).
2. Confirm the public site works (it will alternate between machines —
   that's the split; any 530s mean the new machine's app or ingress is
   misconfigured, fix before continuing).
3. **Then** stop the old machine's connector (`cloudflared-service.exe stop`
   or kill the process). Now 100% of traffic goes to the new machine.
4. Check for leftover autostart on the old machine (Task Scheduler,
   `HKCU/HKLM ...\CurrentVersion\Run`, `cloudflared service uninstall`) so
   it can't reconnect after a reboot.

## Maintenance facts

- **Nothing expires.** Public cert: Cloudflare-managed, auto-renewed.
  Origin cert: 15 years. App: plain HTTP on loopback.
- **Reboots:** both WinSW services auto-start. No cron, no renewal jobs.
- **Logs:** `C:\networth\logs` (WinSW rolls them). Tunnel health: dashboard
  → Networks → Tunnels shows connector status per machine.
- **Rotate secrets** (tunnel creds, JWT, Plaid) only by regenerating in the
  dashboard / config and restarting the relevant service.
- **Deleting the tunnel** breaks the site instantly (DNS CNAMEs point at it) —
  don't delete it, even when reconfiguring.

## macOS / Linux (brief)

Everything above maps directly: `cloudflared` is a single static binary
(`brew install cloudflared` / release tarball). Run it as a service with the
built-in commands instead of WinSW:

```sh
sudo cloudflared service install <TOKEN>        # token-managed, or:
sudo cloudflared --config /etc/cloudflared/config.yml tunnel run <NAME>
# then wrap in systemd, e.g. /etc/systemd/system/cloudflared.service
```

The config YAML, the cert.pem default-location rule (`~/.cloudflared/`), the
`--config`-before-subcommand rule, and the cutover ordering all apply
unchanged.

---

*Written from the December 2026 production migration of mynetworth360.com
from a dev box to the home media server (Caddy removed, tunnel-only
architecture, TLS 1.2 floor).*