# AUDIUS

[![CI](https://github.com/d3xter-sys/audius/actions/workflows/ci.yml/badge.svg)](https://github.com/d3xter-sys/audius/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Node 22](https://img.shields.io/badge/node-22-339933)

**Music, uninterrupted.** A Discord music bot controlled with `!` prefix commands (no slash commands), with per-server queues,
a clean Now Playing player, Spotify search, YouTube links, synced lyrics, and an optional web analytics dashboard.

## Features

- Play from a song name, a YouTube link or playlist, or a Spotify track, album or playlist link.
- A minimal Now Playing message with icon buttons (previous, pause/resume, skip, lyrics) and a fresh message for every track.
- Per-server queue with paging, loop modes, shuffle, volume that is remembered per server, and automatic leave when idle or alone.
- Lyrics from LRCLIB, plain with pages or a live synced view.
- `!totd` quotes and `!drop` pictures that you manage as plain files, with no rebuild or restart.
- Retries a failed track before skipping it, falls back across search sources, and reconnects to the audio server on its own.
- Optional Next.js dashboard with per-server analytics and a system health page (Discord sign-in).
- Docker Compose deployment with database backups and one-command rollback.

**Stack:** Node.js 22, TypeScript, discord.js, Shoukaku + Lavalink 4, PostgreSQL + Prisma, Next.js, Docker.

> Spotify is used for **metadata only**. Spotify does not allow bots to stream its audio, so the sound always comes from
> YouTube (or SoundCloud as a fallback) through Lavalink.

## Commands

| Command | What it does |
|---|---|
| `!play <song, YouTube link, Spotify link>` (`!p`) | Play or queue |
| `!pause` / `!resume` | Pause or resume |
| `!skip` / `!previous` (`!back`) / `!skipto <n>` | Move through the queue |
| `!stop` | Stop, clear the queue and leave |
| `!queue [page]` (`!q`) | Show the queue with paging buttons |
| `!loop [off\|track\|queue]` | Set or cycle the loop mode |
| `!volume [1-100]` (`!vol`) | Show or set the volume |
| `!shuffle`, `!remove <n>`, `!clear` | Manage upcoming tracks |
| `!nowplaying` (`!np`) | Re-send the player message |
| `!lyrics`, `!syncedlyrics` | Lyrics for the current track |
| `!totd` | A thought of the day (edit `data/thoughts.txt`) |
| `!drop` | Send a random picture from `data/drops/` |
| `!ping`, `!help [command]` | Latency and help |

Only people in the bot's voice channel can control playback.

## Quick start (your own computer)

You need Node.js 22.12+ and Docker (Docker Desktop on macOS and Windows).

```bash
git clone https://github.com/d3xter-sys/audius.git
cd audius
npm install                 # also generates the database client
cp .env.example .env        # then open .env and fill in DISCORD_TOKEN and LAVALINK_PASSWORD
npm run infra:up            # PostgreSQL, Lavalink and the YouTube cipher helper in Docker (first start takes a minute)
npm run db:deploy           # create the database tables
npm run dev                 # start the bot (or: npm run build && npm start)
```

Then join a voice channel in a server where the bot is and type `!play never gonna give you up`.
Stop the background services with `npm run infra:down`.

YouTube blocks anonymous requests, so for reliable playback do the one-time [YouTube setup](#youtube-setup) below.

### Create the Discord application

1. Open https://discord.com/developers/applications and create an application.
2. **Bot** page: click *Reset Token* and copy it into `DISCORD_TOKEN`. Under *Privileged Gateway Intents* turn on **Message Content Intent**
   (prefix commands cannot work without it).
3. Invite the bot with this link, replacing `YOUR_CLIENT_ID` with the *Application ID* from the General Information page:
   `https://discord.com/oauth2/authorize?client_id=YOUR_CLIENT_ID&permissions=3263488&scope=bot`
   (View Channels, Send Messages, Embed Links, Attach Files, Read Message History, Connect, Speak).

### Spotify (optional)

Create an app at https://developer.spotify.com/dashboard and copy the Client ID and Secret into `SPOTIFY_CLIENT_ID` and
`SPOTIFY_CLIENT_SECRET` (both or neither). Without them, `!play <song name>` searches YouTube directly and Spotify links are declined
with a clear message. Spotify limits apps in development mode, so a playlist link can be refused; an album link or a song name still works.

## Configuration

All settings are environment variables; `.env.example` documents each one.

| Variable | Default | Meaning |
|---|---|---|
| `DISCORD_TOKEN` | required | Bot token |
| `BOT_PREFIX` | `!` | Command prefix |
| `BOT_STATUS` | `!help` | Custom status text under the bot's name |
| `THOUGHTS_FILE` | `data/thoughts.txt` | Quotes for `!totd`, one `text \| author` per line |
| `DROPS_DIR` | `data/drops` | Folder of pictures for `!drop` |
| `LAVALINK_HOST` / `PORT` / `PASSWORD` / `SECURE` | `localhost` / `2333` / required / `false` | Lavalink connection |
| `DATABASE_URL` | unset | PostgreSQL URL. Without it the bot still plays music, but analytics and saved volume/loop are off |
| `SEARCH_SOURCES` | `youtube-music,youtube,soundcloud` | Order of search sources, first match wins |
| `SPOTIFY_CLIENT_ID` / `SPOTIFY_CLIENT_SECRET` / `SPOTIFY_MARKET` | unset | Spotify metadata |
| `IDLE_LEAVE_SECONDS` / `ALONE_LEAVE_SECONDS` | `300` / `60` | Leave after the queue has been empty, or everyone else has left |
| `MAX_QUEUE_SIZE` / `MAX_PLAYLIST_TRACKS` | `500` / `50` | Limits |
| `HEALTH_PORT` | `3001` | `/healthz` and `/readyz` (0 disables) |
| `YT_CIPHER_PASSWORD` | built-in local value | Shared secret between Lavalink and the cipher helper. Set your own on a server |
| `YOUTUBE_PLUGIN_VERSION` | pinned snapshot | youtube-source build used by Lavalink |
| `LYRICS_USER_AGENT` | `AUDIUS/1.0 ...` | Identifies the bot to LRCLIB; add a contact URL or email |
| `DISCORD_CLIENT_ID` / `DISCORD_CLIENT_SECRET` / `DASHBOARD_URL` / `SESSION_SECRET` / `DASHBOARD_OWNER_IDS` | | Dashboard only |

## Your own quotes and pictures

Both are plain files that the bot reads live, so you never need to rebuild or restart it.

- **`!totd` quotes** live in `data/thoughts.txt`, one per line as `Quote text | Author`. Lines starting with `#` are ignored. Save the file and
  the next `!totd` uses it. If the file is missing or empty, built-in quotes are used.
- **`!drop` pictures** are whatever you put in `data/drops/` (png, jpg, gif or webp, up to 8 MB each). The bot picks a random one and shows every
  picture once before repeating. Pictures are git-ignored so your personal files never reach GitHub. The bot needs the **Attach Files**
  permission in the channel.

On a server, add pictures from your computer with:

```bash
scp -i ~/path/to/key ~/Pictures/*.jpg ubuntu@YOUR_SERVER_IP:~/audius/data/drops/
```

## YouTube setup

YouTube blocks bots often, so Lavalink needs three things. Docker Compose already wires up the first two.

1. **A pinned youtube-source build.** `YOUTUBE_PLUGIN_VERSION` pins a snapshot that fixes the TV client. When a normal release
   newer than 1.18.2 includes the fix, switch back to it and set `snapshot: false` in the Lavalink config.
2. **A cipher helper** ([yt-cipher](https://github.com/kikkia/yt-cipher)) that decodes YouTube's player script. It runs as the
   `cipher` service in `docker-compose.yml`, and the Lavalink config already points at it.
3. **An OAuth sign-in with a throwaway Google account** (never your main one):
   1. Make sure `infra/lavalink/application.yml` exists (`npm run infra:up` and `./scripts/deploy.sh` create it from
      `application.example.yml`). That file is git-ignored because it holds your login.
   2. Start Lavalink and read its log: `docker compose logs lavalink | grep -i -A3 "oauth\|google.com/device"`.
      It prints a code and the link `https://www.google.com/device`. Open it and sign in with the throwaway account.
   3. Lavalink then logs a refresh token (`docker compose logs lavalink | grep -i refresh`). Paste it as `refreshToken:` under
      `oauth:` in `infra/lavalink/application.yml` and restart Lavalink, so the sign-in survives restarts.

Treat the refresh token like a password and never commit it.

## Deploy to a VPS (Ubuntu, ARM or x86)

The bot, Lavalink, the cipher helper and PostgreSQL all run in Docker. The bot only makes outbound connections, so you do **not**
need to open any port for music.

1. Install Docker on the server if it is not there yet: `curl -fsSL https://get.docker.com | sudo sh`, then `sudo usermod -aG docker $USER`
   and log in again.
2. `git clone https://github.com/d3xter-sys/audius.git && cd audius`
3. `cp .env.example .env && nano .env`. Set at least `DISCORD_TOKEN`, `LAVALINK_PASSWORD`, `POSTGRES_PASSWORD` and
   `YT_CIPHER_PASSWORD` (long random strings for the last three; `openssl rand -hex 24` makes one), plus the Spotify keys if you use them.
   `DATABASE_URL` is set for you by Docker Compose.
4. `./scripts/deploy.sh`, then add the YouTube `refreshToken` as described above.
5. Check it: `docker compose ps` and `docker compose logs -f bot`.

Useful commands:

```bash
docker compose logs -f bot                # follow the bot's logs
./scripts/deploy.sh                       # update after pulling new code (backs up the database first)
./scripts/rollback.sh                     # go back to the images that ran before the last deploy
./scripts/backup-db.sh                    # write a backup to ./backups (keeps the newest 14)
./scripts/restore-db.sh backups/<file>    # restore a backup (destructive, asks first)
```

PostgreSQL, Lavalink and the cipher helper are never published to the internet. Schedule backups with cron, for example
`0 4 * * * cd ~/audius && ./scripts/backup-db.sh`.

**Datacenter IPs.** YouTube is stricter with cloud server addresses than with home connections. The OAuth sign-in and the cipher helper
are what make it work, but expect it to fail more often than on your own computer. Keep `soundcloud` last in `SEARCH_SOURCES` as a safety net.

### Web dashboard (optional)

Discord sign-in requires HTTPS, so the dashboard needs a domain name pointing at the server (an A record to the server's IP).
Set these in `.env`: `DOMAIN` (for example `audius.example.com`), `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`,
`SESSION_SECRET` (`openssl rand -hex 32`) and `DASHBOARD_OWNER_IDS` (your Discord user ID). In the Discord Developer Portal, under OAuth2,
add `https://YOUR_DOMAIN/api/auth/callback` as a redirect. Then pick one of two ways to serve it:

**A. Nothing else uses ports 80 and 443 on the server.** Open both ports, run `./scripts/init-letsencrypt.sh` (needs `LETSENCRYPT_EMAIL`)
and deploy with `WEB=1 ./scripts/deploy.sh`. This starts the dashboard, a bundled Nginx and a Certbot that renews the certificate.

**B. The server already runs its own web server (nginx) on 80 and 443.** Deploy only the dashboard with `DASHBOARD=1 ./scripts/deploy.sh`;
it listens on `127.0.0.1:3000` and is never exposed directly. Then add a site for it:

```bash
sudo cp infra/nginx/proxy_params /etc/nginx/audius_proxy_params
sed 's/YOUR_DOMAIN/audius.example.com/' infra/nginx/host-site.conf.example | sudo tee /etc/nginx/sites-available/audius
sudo ln -s /etc/nginx/sites-available/audius /etc/nginx/sites-enabled/audius
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d audius.example.com
```

Run it on your own computer instead with `npm run build -w dashboard && npm run start -w dashboard` (http://localhost:3000).
Add your own Discord user ID to `DASHBOARD_OWNER_IDS` to see all servers and the System health page; everyone else sees only the
servers where they have Administrator or Manage Server and the bot is present.

## Development

```bash
npm run typecheck         # type check the bot
npm test                  # bot tests
npm run test -w dashboard # dashboard tests
npm run build:all         # build the bot and the dashboard
```

Tests that need a real PostgreSQL run when `TEST_DATABASE_URL` is set to a database with the migrations applied. They delete rows
from the AUDIUS tables, so use a throwaway database:

```bash
TEST_DATABASE_URL=postgresql://audius:audius@localhost:5432/audius npm test
```

After editing `prisma/schema.prisma`, create a migration with `npm run db:migrate` and commit the new folder in `prisma/migrations`.
See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how the pieces fit together, and [CONTRIBUTING.md](CONTRIBUTING.md) to help out.

## Troubleshooting

| Symptom | Fix |
|---|---|
| Bot is online but ignores commands | Enable **Message Content Intent** in the Developer Portal, then restart the bot |
| `Invalid configuration` on start | The message lists each missing or invalid variable in `.env` |
| `!play` says it cannot reach the audio server | Lavalink is not running or the password differs. Check `docker compose ps` and that `LAVALINK_PASSWORD` matches |
| Lavalink log: `Must find sig function` / `Must find action functions` | YouTube changed its player script. Make sure the `cipher` service is running and the Lavalink config points at it |
| Lavalink log: `UnknownHostException: host.docker.internal` | The cipher URL in `infra/lavalink/application.yml` is wrong for Docker. It should be `http://cipher:8001` (the example file already is) |
| Lavalink log: `Sign in to confirm you're not a bot` / `This video requires login` | Do the OAuth sign-in in [YouTube setup](#youtube-setup) with a throwaway account |
| Lavalink log: `TVHTML5 failed: The page needs to be reloaded` | Bug in youtube-source 1.18.2 and older. Use the pinned snapshot and delete the old plugin volume: `docker volume rm audius_lavalink-plugins`, then restart Lavalink |
| Spotify playlist is refused | Spotify limits playlist reading for apps in development mode. Use an album, a track link or a song name |
| Dashboard sign-in loops back to the login page | `DASHBOARD_URL` must exactly match the address in your browser, and the redirect `.../api/auth/callback` must be listed in Discord's OAuth2 settings |
| `db:deploy` cannot connect | Start the database with `npm run infra:up`; check `DATABASE_URL` and that the password matches `POSTGRES_PASSWORD` |

## Security

Never commit `.env` or `infra/lavalink/application.yml`; both are git-ignored. See [SECURITY.md](SECURITY.md).

## Known limitations

- Audio comes from YouTube through Lavalink. YouTube changes often and blocks some hosting providers, so keep the YouTube plugin current.
- The bot runs as a single process (no sharding), which is fine for hundreds of servers.
- `npm audit` reports advisories in the Prisma CLI's build-time dependencies. They do not ship in the runtime bot or dashboard.

## License

[MIT](LICENSE)
