#!/usr/bin/env bash
# Builds and starts the production stack. Safe to re-run for updates:
#   1. backs up the database (when it is already running)
#   2. tags the currently running images as ":previous" so `rollback.sh` can restore them
#   3. builds new images, applies migrations, restarts the bot (and the dashboard with WEB=1)
set -euo pipefail
cd "$(dirname "$0")/.."

[ -f .env ] || { echo "Missing .env. Copy .env.example to .env and fill it in." >&2; exit 1; }

# The real Lavalink config (it can hold your YouTube login) is never committed. Create it from the example.
if [ ! -f infra/lavalink/application.yml ]; then
  cp infra/lavalink/application.example.yml infra/lavalink/application.yml
  echo "Created infra/lavalink/application.yml from the example. Add your YouTube refreshToken there (see README)."
fi

if docker compose ps --status running --services 2>/dev/null | grep -qx postgres; then
  ./scripts/backup-db.sh
fi

for image in audius/bot audius/dashboard audius/migrate; do
  docker image inspect "$image:latest" >/dev/null 2>&1 && docker tag "$image:latest" "$image:previous" || true
done

# WEB=1       also build and run the dashboard with the bundled Nginx and Certbot (needs DOMAIN and ports 80/443 free).
# DASHBOARD=1 only the dashboard, on 127.0.0.1:3000, for a server that already has its own web server.
PROFILE_ARGS=()
[ "${WEB:-}" = "1" ] && PROFILE_ARGS=(--profile web)
[ "${DASHBOARD:-}" = "1" ] && PROFILE_ARGS=(--profile dashboard)

docker compose "${PROFILE_ARGS[@]}" build
docker compose "${PROFILE_ARGS[@]}" up -d --remove-orphans
docker compose "${PROFILE_ARGS[@]}" ps
echo "Deployed. Follow logs with: docker compose logs -f bot"
