#!/usr/bin/env bash
# Writes a compressed PostgreSQL dump to ./backups and keeps the newest 14.
set -euo pipefail
cd "$(dirname "$0")/.."
. ./scripts/lib-env.sh; load_env .env

mkdir -p backups
FILE="backups/audius-$(date -u +%Y%m%dT%H%M%SZ).sql.gz"
docker compose exec -T postgres pg_dump -U "${POSTGRES_USER:-audius}" "${POSTGRES_DB:-audius}" --no-owner | gzip > "$FILE"
echo "Backup written to $FILE ($(du -h "$FILE" | cut -f1))"
ls -1t backups/audius-*.sql.gz | tail -n +15 | xargs -r rm --
