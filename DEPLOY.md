# Deploy — publish privately with Cloudflare Tunnel + Access

This guide turns your machine into a **real website with a permanent HTTPS
address** that only *you* (and anyone you explicitly allow) can reach — no
server to rent, no port forwarding, no router configuration.

**What you end up with:**

- `https://tracker.yourdomain.com` (any hostname on a domain you own)
- Visitors must pass a Cloudflare **Access** check (one-time code to your
  email) before the app even loads
- Your PC stays private — Cloudflare makes the outbound connection, so
  nothing is exposed on your network

**Cost:** free (Cloudflare free tier + Access free for up to 50 users).
You need a domain — any domain you own, added to Cloudflare's free DNS
(~$10/yr to buy one if you don't have any).

---

## 0. One-time prerequisites

- `cloudflared.exe` — already in the project root (download it again from
  https://github.com/cloudflare/cloudflared/releases if missing)
- A Cloudflare account (free): https://dash.cloudflare.com/sign-up
- A domain added to Cloudflare as a site (Add a Site → Free plan → change
  your registrar's nameservers to the two Cloudflare gives you — takes
  minutes to hours to propagate)

## 1. Log in cloudflared to your account

```powershell
.\cloudflared.exe tunnel login
```

A browser window opens — pick your account. This writes a certificate to
`%USERPROFILE%\.cloudflare\`. Done once.

## 2. Create the tunnel

```powershell
.\cloudflared.exe tunnel create networth
```

Prints a tunnel ID (a UUID). The credentials file is written to
`%USERPROFILE%\.cloudflare\<ID>.json` — **that file is the secret**; keep it
out of any repo (it never lands in the project folder).

## 3. Point a hostname at the tunnel

```powershell
.\cloudflared.exe tunnel route dns networth tracker.yourdomain.com
```

(Replace with your domain/hostname. Cloudflare creates the DNS record for
you.)

## 4. Create the routing config

Copy `cloudflared.yml.example` to `cloudflared.yml` and fill in your tunnel
ID and hostname:

```yaml
tunnel: <your-tunnel-id>
credentials-file: C:\Users\<you>\.cloudflare\<your-tunnel-id>.json

ingress:
  - hostname: tracker.yourdomain.com
    service: http://localhost:8080
  - service: http_status:404
```

**Which port?** Two options:
- `http://localhost:8080` — **single-jar mode** (README → "Single-jar
  mode"): the jar serves the website *and* the API on one port. Cleanest
  for a published instance.
- `http://localhost:4200` — dev mode: the Angular dev server serves the
  site and proxies `/api` to the backend.

## 5. Lock the door: Cloudflare Access (the important part)

Without this, anyone who knows the URL reaches the app's login page (and
could register — registration is open by design). Access puts an
authentication wall *in front* of everything:

1. Open the **Zero Trust** dashboard: https://one.dash.cloudflare.com
   (free — create the organization when prompted, no card needed)
2. **Access → Controls? → Applications → Add an application**
3. Choose **Self-hosted** → Application domain: `tracker.yourdomain.com`
4. **Add a policy**:
   - Name: `Only me`
   - Action: **Allow**
   - Include → **Emails** → your email address
5. Save.

Now every visit first asks for a **one-time passcode sent to your email** —
strangers never see the app at all. To share with someone (a friend, your
phone on another account), add their email to the policy.

## 6. Run it

1. Start the app (single-jar mode recommended — see README)
2. **Double-click `start-tunnel.bat`** (or run the command it contains)
3. Visit `https://tracker.yourdomain.com` — enter the emailed code — done.
   Keep the tunnel window open while it's live.

## No-domain fallback: quick tunnel

No domain? One command gives a random-but-working HTTPS URL (changes on
every restart, no Access wall — the app's own login still applies):

```powershell
.\cloudflared.exe tunnel --url http://localhost:8080
```

Copy the printed `https://….trycloudflare.com` URL. Good for quick demos.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `route dns` says the record exists | Fine — it's already pointing here, or delete the stale record in Cloudflare DNS |
| Tunnel runs but URL won't load | DNS not propagated yet (minutes–hours); check the hostname in Cloudflare DNS |
| "Unable to determine default zone" at login | Your account has no sites yet — add a domain to Cloudflare first |
| Access page loops | Make sure the Access application's domain matches the hostname exactly |
| App loads but API calls fail | The tunnel target port must match what's actually serving (8080 jar vs 4200 dev) |

## Security notes

- The tunnel credentials JSON (`%USERPROFILE%\.cloudflare\*.json`) = full
  control of the tunnel. Like any secret: don't commit, don't share.
- Rotate anytime: `tunnel create` a new one, re-route DNS, update
  `cloudflared.yml`.
- Your real IP stays hidden — Cloudflare proxies every request.
- Plaid Link works through the tunnel (HTTPS, any domain). For **production**
  Plaid keys you'd add the hostname in the Plaid dashboard (see PLAID.md).