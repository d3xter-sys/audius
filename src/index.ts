import { NoopAnalytics } from './analytics/NoopAnalytics.js';
import { PrismaAnalytics } from './analytics/PrismaAnalytics.js';
import type { Analytics } from './analytics/types.js';
import { CommandDispatcher } from './commands/dispatcher.js';
import { createCommandRegistry } from './commands/index.js';
import type { Services } from './commands/types.js';
import { ConfigError, loadConfig, loadDotEnv } from './config/env.js';
import { createPrismaClient, type PrismaClient } from './database/client.js';
import { SettingsService } from './database/SettingsService.js';
import { createDiscordClient } from './discord/client.js';
import { InteractionHandler } from './events/interactionCreate.js';
import { registerEvents } from './events/index.js';
import { HeartbeatService } from './health/HeartbeatService.js';
import { startHealthServer } from './health/healthServer.js';
import { StatusProvider } from './health/StatusProvider.js';
import { LrclibProvider } from './integrations/lyrics/LrclibProvider.js';
import { LyricsPageStore } from './integrations/lyrics/LyricsPageStore.js';
import { LyricsService } from './integrations/lyrics/LyricsService.js';
import { SpotifyClient } from './integrations/spotify/SpotifyClient.js';
import { logger } from './logging/logger.js';
import { LavalinkService } from './music/lavalink/LavalinkService.js';
import { MusicService } from './music/MusicService.js';
import { TrackResolver } from './music/resolve/TrackResolver.js';
import { SessionManager } from './music/session/SessionManager.js';
import { SyncedLyricsManager } from './music/SyncedLyricsManager.js';
import { ThoughtService } from './thoughts/ThoughtService.js';
import { fileQuoteProvider } from './thoughts/quoteFile.js';
import { DropService } from './drops/DropService.js';
import { PlayerPresenter } from './ui/PlayerPresenter.js';
import { errorMessage } from './utils/errors.js';

async function main(): Promise<void> {
  loadDotEnv();

  let config;
  try {
    config = loadConfig();
  } catch (error) {
    if (error instanceof ConfigError) {
      logger.fatal(`\n${error.message}\n\nCopy .env.example to .env and fill in the missing values.`);
      process.exit(1);
    }
    throw error;
  }

  const startedAt = Date.now();
  logger.info({ prefix: config.prefix, spotify: config.spotify !== null, database: config.databaseUrl !== null }, 'Starting AUDIUS');

  // --- persistence (optional) ---
  let prisma: PrismaClient | null = null;
  let analytics: Analytics = new NoopAnalytics();
  if (config.databaseUrl) {
    prisma = createPrismaClient(config.databaseUrl);
    analytics = new PrismaAnalytics(prisma);
  } else {
    logger.warn('DATABASE_URL is not set: analytics and saved settings are disabled');
  }
  await analytics.start();

  // --- discord + audio ---
  const client = createDiscordClient();
  const lavalink = new LavalinkService(client, config); // must exist before client.login()
  const spotify = config.spotify
    ? new SpotifyClient({ clientId: config.spotify.clientId, clientSecret: config.spotify.clientSecret, market: config.spotify.market })
    : null;
  if (!spotify) logger.warn('Spotify credentials not set: song-name searches will use YouTube directly');

  const sessions = new SessionManager();
  const settings = new SettingsService(prisma, analytics);
  const presenter = new PlayerPresenter(client);
  const synced = new SyncedLyricsManager();
  const resolver = new TrackResolver({ backend: lavalink, spotify, maxPlaylistTracks: config.maxPlaylistTracks,
    searchPrefixes: config.searchPrefixes,
  });
  const music = new MusicService({ client, config, lavalink, resolver, sessions, settings, presenter, synced, analytics });
  const status = new StatusProvider(client, lavalink, analytics, sessions, startedAt);
  const heartbeat = new HeartbeatService(status, analytics);

  const services: Services = {
    config,
    client,
    music,
    settings,
    lyrics: new LyricsService(new LrclibProvider({ userAgent: config.lyricsUserAgent })),
    lyricsPages: new LyricsPageStore(),
    synced,
    presenter,
    analytics,
    thoughts: new ThoughtService(fileQuoteProvider(config.thoughtsFile)),
    drops: new DropService(config.dropsDir),
    registry: createCommandRegistry(),
    startedAt,
  };

  lavalink.setEvents({
    onNodeReady: (reconnected) => {
      analytics.serviceEvent('INFO', 'lavalink', reconnected ? 'Lavalink reconnected' : 'Lavalink connected');
    },
    onNodeLost: () => {
      analytics.serviceEvent('ERROR', 'lavalink', 'Lost connection to Lavalink');
      void music.endAll('node-lost');
    },
  });

  registerEvents({
    client,
    services,
    dispatcher: new CommandDispatcher(services),
    interactions: new InteractionHandler(services),
  });

  const healthServer = startHealthServer(config.healthPort, () => status.snapshot());

  // --- graceful shutdown ---
  let shuttingDown = false;
  const shutdown = async (signal: string, exitCode = 0): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Shutting down');
    const force = setTimeout(() => {
      logger.error('Shutdown timed out; forcing exit');
      process.exit(1);
    }, 20_000);
    force.unref();
    try {
      heartbeat.stop();
      healthServer?.close();
      await synced.stopAll();
      await music.endAll('shutdown');
      await presenter.drain();
      analytics.serviceEvent('INFO', 'process', `Shutting down (${signal})`);
      await analytics.stop();
      await lavalink.shutdown();
      await client.destroy();
    } catch (error) {
      logger.error({ err: errorMessage(error) }, 'Error during shutdown');
      exitCode = exitCode || 1;
    }
    process.exit(exitCode);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('unhandledRejection', (reason) => {
    logger.error({ err: errorMessage(reason) }, 'Unhandled promise rejection');
    analytics.serviceEvent('ERROR', 'process', `Unhandled rejection: ${errorMessage(reason)}`);
  });
  process.on('uncaughtException', (error) => {
    logger.fatal({ err: error.message, stack: error.stack }, 'Uncaught exception');
    void shutdown('uncaughtException', 1);
  });

  await client.login(config.discordToken);
  heartbeat.start();
}

main().catch((error: unknown) => {
  logger.fatal({ err: errorMessage(error) }, 'Fatal startup error');
  process.exit(1);
});
