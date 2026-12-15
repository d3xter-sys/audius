# AUDIUS architecture

AUDIUS is a prefix-command Discord music bot (`!play`, `!queue`, ...) with a web analytics dashboard.
There are no slash commands anywhere in the code (a test enforces this).

## Components

```
Discord  <──gateway──>  Bot (Node.js, discord.js)  ──REST/WebSocket──>  Lavalink  ──>  YouTube
                           │       │
                           │       └── Spotify Web API (metadata only), LRCLIB (lyrics)
                           ▼
                      PostgreSQL  <──  Dashboard (Next.js)  <── Nginx (TLS) <── browser
```

| Part | Where | Notes |
|---|---|---|
| Bot entry point | `src/index.ts` | Wires everything, graceful shutdown, health server |
| Commands | `src/commands` | One file per command group, a registry, a dispatcher and a parser |
| Music engine | `src/music` | Pure queue, per-guild sessions, Lavalink adapter, resolver |
| Integrations | `src/integrations` | Spotify client, LRCLIB provider, LRC parsing |
| UI | `src/ui` | Embeds, buttons, the edit-in-place Now Playing presenter |
| Analytics | `src/analytics` | Buffered, batched writes to PostgreSQL (never blocks playback) |
| Database | `prisma/` | Schema and migrations (Prisma 7, driver adapter `pg`) |
| Dashboard | `dashboard/` | Next.js 16, Tailwind 4, Recharts, Discord OAuth2 |
| Deployment | `Dockerfile`, `docker-compose.yml`, `infra/`, `scripts/` | Postgres, Lavalink, bot, dashboard, Nginx, Certbot |

## Design decisions

**Per-guild isolation.** Each server has its own `GuildSession` (queue, history, volume, loop mode, text channel) behind an async mutex,
so button presses, commands and Lavalink events never interleave. Sessions never share state.

**Stale events are discarded.** The audio player has a `generation` counter that increases on every `play`/`stop`. A track-end event
from a track that was already replaced (for example a skip racing a natural end) carries an old generation and is ignored.

**Queue rules** live in `src/music/queue/MusicQueue.ts`, a pure class with no Discord or database imports. Previous replays the last
finished track and puts the interrupted one back at the front. Track loop repeats on natural end only, queue loop recycles finished tracks.

**Now Playing message.** One message per session, edited in place. Button custom IDs include the session's short ID
(`audius:p:<session>:<action>`), so an old message cannot control a newer session; it is disabled instead. Pressing a button requires being
in the bot's voice channel, and rapid repeat presses are ignored.

**Spotify never plays audio.** Spotify supplies metadata. The resolver searches YouTube Music, then YouTube, scores each candidate
(title/artist coverage, duration, unwanted words such as live/cover/remix) and only accepts a confident match. If nothing matches, the user is told.
Without Spotify credentials, song names are searched on YouTube directly.

**Lyrics** come from LRCLIB (free, no key). Synced lyrics update one message, at most every 3 seconds, and fall back to plain lyrics.

**Analytics** are queued in memory and written in batched transactions. If PostgreSQL is down, records are kept in a bounded buffer
and retried with backoff. Playback position is never written; listening time is computed once when a track ends. Hourly roll-up tables
(`ListeningStatistics`, `UserStatistics`) keep dashboard queries fast.

**Dashboard security.** Discord OAuth2 (authorization code + PKCE + state). The browser only holds an opaque random token in an
HttpOnly, SameSite cookie; the database stores its SHA-256 hash and the Discord access token encrypted with AES-256-GCM.
Every query is filtered by the server IDs the viewer may see: members with Administrator or Manage Server in a server the bot is in,
or the user IDs listed in `DASHBOARD_OWNER_IDS` (all servers, plus System health). A forged server ID gets a 404, identical to a missing one.

**Reliability.** Lavalink sessions resume after short disconnects. If the node is lost, sessions end with a message instead of hanging.
Failed tracks are skipped, and after three consecutive failures the session stops. Idle and empty-channel timers disconnect the bot.
`/healthz` and `/readyz` (default port 3001) report liveness and readiness.

## Data model

`Guild`, `User`, `Track`, `PlaybackSession`, `PlaybackEvent`, `CommandUsage`, `GuildSettings`, `UserStatistics`,
`ListeningStatistics`, plus `ServiceHeartbeat`, `ServiceEvent` (system health) and `DashboardSession` (dashboard sign-ins).
See `prisma/schema.prisma`.

## Testing

`npm test` runs the bot unit tests (queue, sessions, guild isolation, parser, URLs, matcher, resolver, Spotify, lyrics, access rules,
config, no-slash-commands scan). Tests that need PostgreSQL run when `TEST_DATABASE_URL` points at a database with the migration applied.
`npm run test -w dashboard` covers authorization rules, crypto, rate limiting, date ranges and the SQL queries.
