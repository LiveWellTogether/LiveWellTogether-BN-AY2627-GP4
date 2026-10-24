#!/usr/bin/env bash
# Production update, run on the server by .github/workflows/deploy-production.yml (or by hand).
# Order: back up the database, build the new image, apply migrations, then restart.
# If the build or a migration fails, the running containers are left untouched.
set -euo pipefail
cd "$(dirname "$0")/.."

compose() { docker compose --env-file .env.production -f deploy/docker-compose.prod.yml "$@"; }

test -f .env.production || { echo ".env.production is missing (see docs/deploy/server-runbook.md)"; exit 1; }
echo "Deploying revision $(cat REVISION 2>/dev/null || echo unknown)"

# Migrations are forward-only, so keep a dump from just before every update.
if [ -n "$(compose ps --status running -q db 2>/dev/null)" ]; then
  bash deploy/backup.sh predeploy
fi

compose build api
compose up -d db
compose run --rm api npx prisma migrate deploy
# Compose does not always notice a rebuilt image, so always recreate the API container.
compose up -d --remove-orphans --force-recreate --no-deps api
compose up -d --remove-orphans

# Wait for the API healthcheck (Dockerfile) before reporting success.
for _ in $(seq 1 30); do
  status=$(docker inspect -f '{{.State.Health.Status}}' "$(compose ps -q api)" 2>/dev/null || true)
  if [ "$status" = "healthy" ]; then
    docker image prune -f >/dev/null
    compose ps
    echo "Deploy finished"
    exit 0
  fi
  sleep 3
done
compose logs --tail 50 api
echo "API did not become healthy"
exit 1
