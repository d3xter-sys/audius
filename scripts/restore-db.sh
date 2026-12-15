#!/usr/bin/env bash
# Restores a dump created by backup-db.sh. DESTRUCTIVE: replaces the current database contents.
#   ./scripts/restore-db.sh backups/audius-20260101T000000Z.sql.gz
set -euo pipefail
cd "$(dirname "$0")/.."
. ./scripts/lib-env.sh; load_env .env

FILE="${1:?Usage: $0 <backup.sql.gz>}"
[ -f "$FILE" ] || { echo "No such file: $FILE" >&2; exit 1; }

read -r -p "This replaces ALL data in '${POSTGRES_DB:-audius}'. Type 'restore' to continue: " answer
[ "$answer" = "restore" ] || { echo "Cancelled."; exit 1; }

docker compose stop bot dashboard
docker compose exec -T postgres psql -U "${POSTGRES_USER:-audius}" -d postgres -v ON_ERROR_STOP=1 \
  -c "DROP DATABASE IF EXISTS \"${POSTGRES_DB:-audius}\" WITH (FORCE);" \
  -c "CREATE DATABASE \"${POSTGRES_DB:-audius}\" OWNER \"${POSTGRES_USER:-audius}\";"
gunzip -c "$FILE" | docker compose exec -T postgres psql -U "${POSTGRES_USER:-audius}" -d "${POSTGRES_DB:-audius}" -v ON_ERROR_STOP=1 -q
docker compose up -d bot dashboard
echo "Restore complete."
