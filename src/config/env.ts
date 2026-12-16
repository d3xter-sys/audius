import { existsSync } from 'node:fs';
import { z } from 'zod';

const booleanString = z
  .enum(['true', 'false', '1', '0'])
  .default('false')
  .transform((v) => v === 'true' || v === '1');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

  DISCORD_TOKEN: z.string().min(20, 'DISCORD_TOKEN is missing or too short'),
  BOT_PREFIX: z.string().min(1).max(5).default('!'),
  // Text shown as the bot's custom status. Empty means "<prefix>help".
  BOT_STATUS: z.string().max(128).default(''),
  // File with the !totd quotes, one `text | author` per line. Edits are picked up without a restart.
  THOUGHTS_FILE: z.string().min(1).default('data/thoughts.txt'),
  // Folder with the pictures !drop picks from. Add or remove pictures any time, no restart needed.
  DROPS_DIR: z.string().min(1).default('data/drops'),

  LAVALINK_HOST: z.string().min(1).default('localhost'),
  LAVALINK_PORT: z.coerce.number().int().min(1).max(65535).default(2333),
  LAVALINK_PASSWORD: z.string().min(1, 'LAVALINK_PASSWORD is required'),
  LAVALINK_SECURE: booleanString,

  DATABASE_URL: z.string().url().optional(),

  SPOTIFY_CLIENT_ID: z.string().min(1).optional(),
  SPOTIFY_CLIENT_SECRET: z.string().min(1).optional(),
  SPOTIFY_MARKET: z
    .string()
    .length(2)
    .transform((v) => v.toUpperCase())
    .optional(),

  HEALTH_PORT: z.coerce.number().int().min(0).max(65535).default(3001),
  IDLE_LEAVE_SECONDS: z.coerce.number().int().min(10).max(3600).default(300),
  ALONE_LEAVE_SECONDS: z.coerce.number().int().min(10).max(3600).default(60),
  MAX_QUEUE_SIZE: z.coerce.number().int().min(10).max(5000).default(500),
  MAX_PLAYLIST_TRACKS: z.coerce.number().int().min(1).max(500).default(50),
  /** Comma-separated, in order: soundcloud, youtube-music, youtube. Used for song-name searches and Spotify matching. */
  SEARCH_SOURCES: z
    .string()
    .default('youtube-music,youtube,soundcloud')
    .transform((v, ctx) => {
      const map: Record<string, string> = { soundcloud: 'scsearch:', 'youtube-music': 'ytmsearch:', youtube: 'ytsearch:' };
      const out: string[] = [];
      for (const raw of v.split(',')) {
        const key = raw.trim().toLowerCase();
        if (key.length === 0) continue;
        const prefix = map[key];
        if (!prefix) {
          ctx.addIssue({ code: 'custom', message: `unknown source "${key}" (use soundcloud, youtube-music, youtube)` });
          return z.NEVER;
        }
        if (!out.includes(prefix)) out.push(prefix);
      }
      if (out.length === 0) {
        ctx.addIssue({ code: 'custom', message: 'at least one source is required' });
        return z.NEVER;
      }
      return out;
    }),
  LYRICS_USER_AGENT: z.string().min(3).default('AUDIUS/1.0 (Discord music bot)'),
});

export interface AppConfig {
  nodeEnv: 'development' | 'production' | 'test';
  logLevel: string;
  discordToken: string;
  prefix: string;
  statusText: string;
  thoughtsFile: string;
  dropsDir: string;
  lavalink: { host: string; port: number; password: string; secure: boolean };
  databaseUrl: string | null;
  spotify: { clientId: string; clientSecret: string; market: string | null } | null;
  healthPort: number;
  idleLeaveSeconds: number;
  aloneLeaveSeconds: number;
  maxQueueSize: number;
  maxPlaylistTracks: number;
  /** Lavalink search prefixes in priority order, e.g. ['scsearch:']. */
  searchPrefixes: string[];
  lyricsUserAgent: string;
}

export class ConfigError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Invalid configuration:\n${issues.map((i) => `  - ${i}`).join('\n')}`);
    this.name = 'ConfigError';
  }
}

/** Loads `.env` from the working directory (if present) without overriding real environment variables. */
export function loadDotEnv(path = '.env'): void {
  if (existsSync(path)) {
    process.loadEnvFile(path);
  }
}

/** Parses and validates configuration. Empty strings are treated as "not set". */
export function loadConfig(source: NodeJS.ProcessEnv = process.env): AppConfig {
  const cleaned = Object.fromEntries(
    Object.entries(source).filter(([, v]) => v !== undefined && v.trim() !== ''),
  );
  const parsed = envSchema.safeParse(cleaned);
  if (!parsed.success) {
    throw new ConfigError(parsed.error.issues.map((i) => `${i.path.join('.') || 'env'}: ${i.message}`));
  }
  const e = parsed.data;

  if ((e.SPOTIFY_CLIENT_ID && !e.SPOTIFY_CLIENT_SECRET) || (!e.SPOTIFY_CLIENT_ID && e.SPOTIFY_CLIENT_SECRET)) {
    throw new ConfigError(['SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET must be set together']);
  }

  return {
    nodeEnv: e.NODE_ENV,
    logLevel: e.LOG_LEVEL,
    discordToken: e.DISCORD_TOKEN,
    prefix: e.BOT_PREFIX,
    statusText: e.BOT_STATUS.trim() || `${e.BOT_PREFIX}help`,
    thoughtsFile: e.THOUGHTS_FILE,
    dropsDir: e.DROPS_DIR,
    lavalink: {
      host: e.LAVALINK_HOST,
      port: e.LAVALINK_PORT,
      password: e.LAVALINK_PASSWORD,
      secure: e.LAVALINK_SECURE,
    },
    databaseUrl: e.DATABASE_URL ?? null,
    spotify:
      e.SPOTIFY_CLIENT_ID && e.SPOTIFY_CLIENT_SECRET
        ? { clientId: e.SPOTIFY_CLIENT_ID, clientSecret: e.SPOTIFY_CLIENT_SECRET, market: e.SPOTIFY_MARKET ?? null }
        : null,
    healthPort: e.HEALTH_PORT,
    idleLeaveSeconds: e.IDLE_LEAVE_SECONDS,
    aloneLeaveSeconds: e.ALONE_LEAVE_SECONDS,
    maxQueueSize: e.MAX_QUEUE_SIZE,
    maxPlaylistTracks: e.MAX_PLAYLIST_TRACKS,
    searchPrefixes: e.SEARCH_SOURCES,
    lyricsUserAgent: e.LYRICS_USER_AGENT,
  };
}
