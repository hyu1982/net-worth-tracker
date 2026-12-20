# Deploy — self-hosted on your own server (VPS)

The classic route: rent a small server, run the app as a service behind
nginx (or Caddy) with a real TLS certificate. Full control, no third-party
tunnel in the path.

**Why this app is easy to host:** in *single-jar mode* the backend serves
the compiled Angular frontend **and** the API on one port (8080). The
reverse proxy only needs to forward traffic and terminate TLS.

---

## What you need

- **A VPS** — 1–2 GB RAM is plenty (Java + PostgreSQL + proxy):
  Hetzner (~€4/mo), DigitalOcean/Vultr (~$6/mo), Linode, any Ubuntu 24.04
- **A domain** — an A record pointing at the server IP. Required for a
  trusted TLS certificate (Let's Encrypt). You *can* run without one, but
  browsers will scream.
- **Your build machine** (where you develop) — to produce the jar

## Step 1 — Produce the jar

On your dev machine (single-jar mode, from the README):

```powershell
cd frontend; npm run build; cd ..
Copy-Item frontend\dist\frontend\browser\* backend\src\main\resources\static\
cd backend; .\mvnw.cmd package -DskipTests
```

Copy `backend\target\networth-backend-0.0.1-SNAPSHOT.jar` to the server:

```powershell
scp target\networth-backend-0.0.1-SNAPSHOT.jar user@your-server:/opt/networth/app.jar
```

## Step 2 — Server preparation (Ubuntu 24.04)

```bash
sudo apt update && sudo apt upgrade -y

# Java 25 (Adoptium repo) — or your distro's JDK 25 package
sudo apt install -y wget gpg
wget -qO- https://packages.adoptium.net/artifactory/api/gpg/key/public | sudo gpg --dearmor -o /usr/share/keyrings/adoptium.gpg
echo "deb [signed-by=/usr/share/keyrings/adoptium.gpg] https://packages.adoptium.net/artifactory/deb $(lsb_release -cs) main" | sudo tee /etc/apt/sources.list.d/adoptium.list
sudo apt update && sudo apt install -y temurin-25-jdk

# PostgreSQL
sudo apt install -y postgresql

# nginx + certificate tool
sudo apt install -y nginx certbot python3-certbot-nginx
```

**Caddy alternative** (automatic HTTPS, skip certbot): install from
https://caddyserver.com/docs/install#debian-ubuntu-raspbian — then jump to
the Caddyfile section below and skip the nginx ones.

## Step 3 — Database

```bash
sudo -u postgres createuser networth -P        # set a strong password
sudo -u postgres createdb -O networth networth
```

(PostgreSQL listens on localhost only by default — leave it that way.)

## Step 4 — App config on the server

Create `/opt/networth/application-local.properties`:

```properties
spring.datasource.username=networth
spring.datasource.password=<the password you set>
plaid.client-id=<optional>
plaid.client-secret=<optional>
app.jwt.secret=<paste a fresh 64-char random hex — generate one, never reuse dev's>
```

```bash
sudo chmod 600 /opt/networth/application-local.properties
```

(If you skip this file, pass the same values as `Environment=` lines in the
service unit instead — see next step.)

## Step 5 — Run it as a service (systemd)

`/etc/systemd/system/networth.service`:

```ini
[Unit]
Description=Net Worth Tracker
After=network.target postgresql.service

[Service]
User=www-data
Group=www-data
WorkingDirectory=/opt/networth
ExecStart=/usr/bin/java -jar /opt/networth/app.jar --spring.config.additional-location=file:/opt/networth/application-local.properties
Restart=on-failure
RestartSec=5

# Hardening
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now networth
sudo systemctl status networth      # should be "active (running)"
journalctl -u networth -f           # live logs
```

## Step 6 — nginx reverse proxy + TLS

`/etc/nginx/sites-available/networth`:

```nginx
server {
    listen 80;
    server_name tracker.yourdomain.com;

    # Everything — website and API — is served by the jar on 8080.
    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/networth /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx

# Free TLS certificate + auto-rewrite to HTTPS + auto-renewal:
sudo certbot --nginx -d tracker.yourdomain.com
```

**Caddyfile alternative** (the whole config — HTTPS is automatic):

```
tracker.yourdomain.com {
    reverse_proxy 127.0.0.1:8080
}
```

```bash
sudo systemctl reload caddy
```

## Step 7 — Firewall

```bash
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
sudo ufw enable
```

Point your domain's DNS **A record** at the server IP (before or after —
certbot needs it resolvable).

## Done

Visit `https://tracker.yourdomain.com` → register your account → use it from
any device, including your phone.

---

## Updating the app

```powershell
# dev machine: rebuild (Step 1), then:
scp backend\target\networth-backend-0.0.1-SNAPSHOT.jar user@your-server:/opt/networth/app.jar
```
```bash
sudo systemctl restart networth
```

Database migrations (Flyway) run automatically on boot.

## Security checklist for a public server

- [ ] Fresh random `app.jwt.secret` (never the repo's dev placeholder)
- [ ] Strong PostgreSQL password; database bound to localhost (default)
- [ ] `application-local.properties` chmod 600
- [ ] Unattended security updates: `sudo apt install unattended-upgrades`
- [ ] Registration is OPEN (demo design) — mitigated by the honeypot,
      3-second time-trap, and rate limiting (5 registrations/IP/hour,
      10 auth attempts/IP/15min). If you later want it closed, an
      `app.registration.enabled` toggle is a small addition
- [ ] Optional: fail2ban for SSH; Plaid webhook token if you use webhooks
      (see DEPLOY.md / PLAID.md — behind nginx the URL is
      `https://tracker.yourdomain.com/api/plaid/webhook/<token>`)
- [ ] Optional: put Cloudflare Access in front anyway (DEPLOY.md) for a
      second wall before the app's own login — or skip Cloudflare entirely;
      the app's JWT auth + rate limiting stand on their own

## Troubleshooting

| Symptom | Fix |
|---|---|
| `certbot` fails | DNS A record must point at this server *before* running it |
| 502 Bad Gateway | App not running: `systemctl status networth`, `journalctl -u networth -n 50` |
| App starts but site 404s on refresh | You're not using the single-jar build (SPA fallback lives in it) |
| OOM / slow | 1 GB RAM is tight; add swap or use a 2 GB plan |