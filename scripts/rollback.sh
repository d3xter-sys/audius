#!/usr/bin/env bash
# Restores the images that were running before the last deploy.sh.
# Database migrations are NOT reverted; restore a backup with restore-db.sh if a migration must be undone.
set -euo pipefail
cd "$(dirname "$0")/.."

for image in audius/bot audius/dashboard audius/migrate; do
  docker image inspect "$image:previous" >/dev/null 2>&1 || { echo "No previous image for $image." >&2; exit 1; }
done
for image in audius/bot audius/dashboard audius/migrate; do
  docker tag "$image:previous" "$image:latest"
done
SERVICES=(bot); { [ "${WEB:-}" = "1" ] || [ "${DASHBOARD:-}" = "1" ]; } && SERVICES+=(dashboard)
docker compose up -d --no-build --remove-orphans "${SERVICES[@]}"
docker compose ps
