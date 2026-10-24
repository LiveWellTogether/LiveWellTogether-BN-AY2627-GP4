# Server runbook (DV-01)

What runs on the private server:

| Container | Image | Reachable from | Notes |
|---|---|---|---|
| `proxy` | `caddy:2-alpine` | the internet on 80 and 443 | reverse proxy; config in `deploy/Caddyfile` |
| `api` | built from `Dockerfile` | only the proxy, on the compose network | runs as the non-root `node` user |
| `db` | `postgres:16-alpine` | only the API, on the compose network | **no published port**; data in the `pgdata` volume |

Only ports 22 (SSH), 80 and 443 are open on the host. Port 5432 must never answer from the internet.

## 1. Prepare the server (once)

Ubuntu 24.04 is assumed.

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y ca-certificates curl ufw
# Firewall: SSH, HTTP and HTTPS only.
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw --force enable
# Docker Engine and the compose plugin.
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER"   # log out and back in afterwards
docker --version && docker compose version
```

Also: add your SSH key to `~/.ssh/authorized_keys`, set `PasswordAuthentication no` in
`/etc/ssh/sshd_config`, and keep the host patched (`unattended-upgrades`).

## 2. Put the code and the settings on the server

```bash
git clone https://github.com/LiveWellTogether/LiveWellTogether-BN-AY2627-GP4.git
cd LiveWellTogether-BN-AY2627-GP4
cp .env.example .env.production
```

Fill `.env.production` (never commit it). It needs at least:

- `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` (used by compose and the database)
- `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` (long random values)
- `CORS_ORIGINS` (the real web address only)
- `SMTP_*` (Gmail app password) and `FIREBASE_*` (service account)
- `APP_WEB_URL`, `DEEPSEEK_API_KEY`, `AI_MONTHLY_BUDGET_USD`, `AI_ALERT_EMAIL`
- `API_DOMAIN`, `ACME_EMAIL` (the proxy's certificate; see `https.md`)

Leave `MAIL_DRY_RUN` unset and never set `DEMO_MODE` here.

## 3. First deployment

```bash
docker compose --env-file .env.production -f deploy/docker-compose.prod.yml up -d --build
# Create the tables (the image keeps the Prisma CLI for this).
docker compose --env-file .env.production -f deploy/docker-compose.prod.yml run --rm api npx prisma migrate deploy
```

Check:

```bash
docker compose -f deploy/docker-compose.prod.yml ps          # all three healthy
curl -i http://127.0.0.1/                                    # 200 Hello World! through the proxy
ss -lntp | grep -E ':(80|443|5432)\b'                        # only 80 and 443 on the host
docker logs --tail 50 livewell-api-1
```

## 4. Update, restart, roll back

```bash
git pull
docker compose --env-file .env.production -f deploy/docker-compose.prod.yml up -d --build
docker compose --env-file .env.production -f deploy/docker-compose.prod.yml run --rm api npx prisma migrate deploy
```

- Restart one service: `... restart api`
- Stop everything: `... down` (volumes are kept; `down -v` deletes the database - never on the server)
- Roll back: `git checkout <previous commit>` then repeat the update command. Check the database
  migration first: Prisma migrations are forward-only, so restore the backup if a migration must be undone.
- Logs: `docker compose -f deploy/docker-compose.prod.yml logs -f api`

## 5. Follow-ups in other tasks

- HTTPS and HSTS: DV-02, see [`https.md`](https.md).
- Nightly backup and restore drill: DV-03.
- Monitoring and uptime check: DV-06.
- Production secrets checklist: DV-05.
