#!/usr/bin/env bash
# First-time TLS setup: creates a temporary certificate so nginx can start, then replaces it with a
# real Let's Encrypt certificate. Run once on the server after filling in .env (DOMAIN, LETSENCRYPT_EMAIL).
set -euo pipefail
cd "$(dirname "$0")/.."

. ./scripts/lib-env.sh; load_env .env
: "${DOMAIN:?Set DOMAIN in .env}"
: "${LETSENCRYPT_EMAIL:?Set LETSENCRYPT_EMAIL in .env}"

DATA=./infra/certbot
LIVE="$DATA/conf/live/$DOMAIN"
mkdir -p "$LIVE" "$DATA/www"

if [ -f "$LIVE/fullchain.pem" ] && ! grep -q "AUDIUS-TEMPORARY" "$LIVE/.marker" 2>/dev/null; then
  echo "A certificate for $DOMAIN already exists. Remove $DATA/conf to start over."
  exit 0
fi

echo "Creating a temporary certificate for $DOMAIN..."
openssl req -x509 -nodes -newkey rsa:2048 -days 1 \
  -keyout "$LIVE/privkey.pem" -out "$LIVE/fullchain.pem" -subj "/CN=$DOMAIN" 2>/dev/null
echo "AUDIUS-TEMPORARY" > "$LIVE/.marker"

echo "Starting nginx..."
docker compose up -d --build dashboard nginx

echo "Requesting a Let's Encrypt certificate..."
rm -rf "$LIVE" "$DATA/conf/archive/$DOMAIN" "$DATA/conf/renewal/$DOMAIN.conf"
docker compose run --rm --entrypoint "certbot certonly --webroot -w /var/www/certbot \
  -d $DOMAIN --email $LETSENCRYPT_EMAIL --agree-tos --no-eff-email --non-interactive" certbot

echo "Reloading nginx..."
docker compose exec nginx nginx -s reload
echo "Done. https://$DOMAIN should now serve the dashboard."
