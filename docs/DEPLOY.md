# Deploying JobPilot AI to a VPS

Target: one small always-on Linux server (2 GB RAM, e.g. Hetzner CX22, DigitalOcean, or any Ubuntu 22.04/24.04 VPS), Docker, and Caddy for HTTPS. The agent, scheduler (weekdays 09:00 server time), database and browser all run in one container.

## 0. What you need

- A VPS with a public IP and SSH access.
- A domain or subdomain (e.g. `jobs.example.com`) with an **A record** pointing to the VPS IP.
- This repository (on GitHub, or copy it with `rsync`).

## 1. Prepare the server

```bash
ssh root@YOUR_SERVER_IP
apt-get update && apt-get install -y docker.io docker-compose-v2 git ufw
timedatectl set-timezone Europe/Stockholm      # the scheduler uses the server's local time
ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw --force enable
```

## 2. Get the code and configure

```bash
git clone YOUR_REPO_URL /opt/jobpilot && cd /opt/jobpilot
cp .env.production.example .env.production
nano .env.production            # set APP_PASSWORD (long and random); keep AUTOMATION_MODE=approval at first
echo "DOMAIN=jobs.example.com" > .env       # read by docker-compose for Caddy
```

Generate a strong password with `openssl rand -base64 24`.

## 3. Start

```bash
docker compose up -d --build
docker compose ps               # app should become "healthy"
docker compose logs -f app
```

Open `https://jobs.example.com`, sign in with `APP_PASSWORD`, then fill in **Settings → Application Profile / CVs / Automation**.

### CV files

CV paths are paths **inside the container**. Copy your PDF into the data volume and register `/app/data/cv.pdf`:

```bash
docker compose cp ./my-cv.pdf app:/app/data/cv.pdf
```

(The volume `jobpilot-data` is mounted at `/app/data`, so the file persists across rebuilds.)

### Migrating your local data (optional)

Instead of re-entering your profile, upload your local database while the app is stopped:

```bash
docker compose stop app
docker compose cp ./data/jobpilot.db app:/app/data/jobpilot.db   # run from your laptop's copy on the server
docker compose start app
```

CV paths stored in it point to your Mac; update them in **Settings → CVs**.

## 4. Health check

`GET /api/health` returns `{"status":"ok"}` (no login needed, no data exposed). Docker uses it for the container healthcheck, and you can point an uptime monitor (UptimeRobot, Better Stack) at `https://jobs.example.com/api/health`.

## 5. Backups

The app writes a consistent snapshot every day after 02:00 server time to `/app/data/backups/jobpilot-YYYY-MM-DD.db` and keeps the newest 14. Each backup is recorded in the Audit Log.

Backups live on the same disk as the database, so also copy them off the server:

```bash
# from your laptop, e.g. weekly
docker compose -f /opt/jobpilot/docker-compose.yml cp app:/app/data/backups ./jobpilot-backups
```

Restore:

```bash
docker compose stop app
docker compose cp ./jobpilot-2026-01-07.db app:/app/data/jobpilot.db
docker compose start app
```

## 6. Updating

```bash
cd /opt/jobpilot && git pull && docker compose up -d --build
```

The database schema migrates automatically on start. Data persists in the volume.

## 7. Security notes

- Login: one password (`APP_PASSWORD`), signed 7-day session cookie, 5 failed attempts lock logins for 15 minutes. Changing `APP_PASSWORD` or `AUTH_SECRET` signs everyone out.
- Production refuses to serve (HTTP 503) when `APP_PASSWORD` is not set.
- Cookies are `Secure` in production, so HTTPS is required. Only for http testing set `INSECURE_COOKIES=1`.
- Port 3000 is bound to `127.0.0.1`; only Caddy (80/443) is public.
- The database holds personal data. Keep the server patched and SSH key-only.
- Start in **approval** mode. Move to autonomous only after you've verified several real submissions.

## 8. Troubleshooting

| Symptom | Check |
| --- | --- |
| 503 "APP_PASSWORD is not configured" | `.env.production` missing or empty value; `docker compose up -d` again |
| Can't log in over http | Cookies are `Secure`; use HTTPS or set `INSECURE_COOKIES=1` temporarily |
| Caddy certificate fails | DNS A record not yet pointing to the server; ports 80/443 open |
| Chromium crashes | Keep `shm_size: 1gb`; check RAM with `free -m` |
| Nothing submitted | `ENABLE_BROWSER_SUBMISSION=true`, mode not Manual, agent not paused, limits |
| Scheduler runs at the wrong hour | Set the server timezone (step 1) |
