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

On the production server the code is not cloned: the deploy workflow (section 4) uploads it to
`~/livewell-bn`, so the server needs no GitHub access. Cloning as below is fine for a test server.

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
docker compose --env-file .env.production -f deploy/docker-compose.prod.yml ps   # api and db healthy; proxy has no healthcheck, it only shows Up
curl -i http://127.0.0.1/                                    # 200 Hello World! through the proxy
ss -lntp | grep -E ':(80|443|5432)\b'                        # only 80 and 443 on the host
docker logs --tail 50 livewell-api-1
```

Every compose command needs `--env-file .env.production`, because the compose file reads
`POSTGRES_*`, `API_DOMAIN` and `ACME_EMAIL` from it. Run them from the code folder (`~/livewell-bn`).

## 4. Automatic deploy (GitHub Actions)

`.github/workflows/deploy-production.yml` deploys **main** after CI passes on it, so merging a
`uat` -> `main` release PR is the approval step. It can also be started by hand: Actions >
Deploy production > Run workflow.

1. Sends the commit to the server over SSH as a `git archive` (the server holds no GitHub credentials;
   `.env.production` stays on the server).
2. Runs `deploy/deploy.sh`: database dump, `build api`, `prisma migrate deploy`, `up -d`, waits for the
   API healthcheck. If the build or a migration fails, the running containers are left untouched.
3. Smoke test: `https://<API_DOMAIN>/` must return 200.

GitHub environment `production` (only the `main` branch may deploy):

| Name | Kind | Value |
|---|---|---|
| `VPS_HOST` | variable | server IP |
| `API_DOMAIN` | variable | public API host name |
| `VPS_SSH_KEY` | secret | private key of the `deploy` user, only for Actions (`no-pty`, no forwarding) |
| `VPS_KNOWN_HOSTS` | secret | the server's ED25519 host key (`ssh-keyscan -t ed25519 <ip>`), so Actions never trusts a different host |

The free GitHub plan cannot require a reviewer on the environment, so only the PM merges to `main`.
Admin bypass is off, so not even an org owner can deploy another branch. If two merges land close
together, the older run skips itself and only the newest `main` is deployed.

## 5. Manual update, restart, roll back

```bash
cd ~/livewell-bn
bash deploy/deploy.sh                       # same steps as the workflow, for the code already on the server
docker compose --env-file .env.production -f deploy/docker-compose.prod.yml restart api
docker compose --env-file .env.production -f deploy/docker-compose.prod.yml logs -f api
docker compose --env-file .env.production -f deploy/docker-compose.prod.yml down       # volumes are kept; never use down -v on the server, it deletes the database
```

Roll back: run the workflow by hand on an older commit of main, or revert the change and merge again.
Prisma migrations are forward-only, so if a migration must be undone, restore the dump taken just
before that deploy (section 6).

## 6. Backups (DV-03)

`deploy/backup.sh` writes `~/backups/livewell-<label>-<time>.sql.gz` (mode 600) and keeps the newest 14
of each label. It runs nightly from the `deploy` user's crontab and before every deploy (`predeploy`):

```bash
crontab -l            # 30 3 * * * bash /home/deploy/livewell-bn/deploy/backup.sh nightly >> /home/deploy/backups/backup.log 2>&1
```

Restore (stop the API first so nobody writes meanwhile). The dump recreates every table, so the
current schema is emptied first; take a fresh dump before you start, and stop at the first error:

```bash
C="docker compose --env-file .env.production -f deploy/docker-compose.prod.yml"
bash deploy/backup.sh before-restore
$C stop api
$C exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;"'
gunzip -c ~/backups/<file>.sql.gz | $C exec -T db sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
$C start api
```

The dumps are on the same server. Copying them off the server, and a restore drill, are still DV-03 work.

## 7. Follow-ups in other tasks

- HTTPS and HSTS: DV-02, see [`https.md`](https.md).
- Off-site backup copy and restore drill: DV-03.
- Monitoring and uptime check: DV-06.
- Production secrets checklist: DV-05.
