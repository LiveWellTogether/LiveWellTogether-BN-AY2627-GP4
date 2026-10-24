#!/usr/bin/env bash
# Database backup (DV-03). Nightly from cron, and before every deploy (deploy.sh).
# Writes ~/backups/livewell-<label>-<time>.sql.gz and keeps the newest 14 of each label.
# These copies live on the same server; an off-site copy is still a DV-03 follow-up.
set -euo pipefail
cd "$(dirname "$0")/.."

label="${1:-nightly}"
dir="$HOME/backups"
mkdir -p "$dir"
chmod 700 "$dir"
file="$dir/livewell-$label-$(date +%Y%m%d-%H%M%S).sql.gz"

# Read the database name and user from the container itself, so no secret is needed here.
docker compose --env-file .env.production -f deploy/docker-compose.prod.yml exec -T db \
  sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner' | gzip > "$file.tmp"
mv "$file.tmp" "$file"
chmod 600 "$file"

ls -1t "$dir"/livewell-"$label"-*.sql.gz | tail -n +15 | xargs -r rm -f
echo "Backup written: $file ($(du -h "$file" | cut -f1))"
