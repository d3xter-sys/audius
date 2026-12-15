import type { Prisma, PrismaClient } from '../generated/prisma/client.js';
import { childLogger } from '../logging/logger.js';
import type {
  Analytics,
  AnalyticsGuild,
  AnalyticsStatus,
  AnalyticsUser,
  CommandRecord,
  HeartbeatSnapshot,
  PlaybackRecord,
  ServiceLevel,
  SettingsRecord,
} from './types.js';

const log = childLogger('analytics');

type Record =
  | { t: 'guild'; guild: AnalyticsGuild; active: boolean }
  | { t: 'session_start'; id: string; guild: AnalyticsGuild; voiceChannelId: string; at: Date }
  | { t: 'session_end'; id: string; at: Date }
  | { t: 'playback'; r: PlaybackRecord }
  | { t: 'command'; r: CommandRecord }
  | { t: 'settings'; r: SettingsRecord }
  | { t: 'service'; level: ServiceLevel; kind: string; message: string; at: Date };

export interface PrismaAnalyticsOptions {
  flushIntervalMs?: number;
  batchSize?: number;
  maxBuffer?: number;
  maxBackoffMs?: number;
}

function utcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

/**
 * Buffered PostgreSQL recorder. Callers never wait for the database: records are queued in
 * memory and written in batched transactions. If the database is down the buffer is kept
 * (bounded) and retried with backoff, so music playback is never affected.
 *
 * Playback position is never written; listening time is computed once when a track ends.
 */
export class PrismaAnalytics implements Analytics {
  private buffer: Record[] = [];
  private timer: NodeJS.Timeout | null = null;
  private flushing: Promise<void> | null = null;
  private failures = 0;
  private nextAttemptAt = 0;
  private _status: AnalyticsStatus = 'up';
  private errorTimes: number[] = [];

  private readonly flushIntervalMs: number;
  private readonly batchSize: number;
  private readonly maxBuffer: number;
  private readonly maxBackoffMs: number;

  constructor(
    private readonly prisma: PrismaClient,
    options: PrismaAnalyticsOptions = {},
  ) {
    this.flushIntervalMs = options.flushIntervalMs ?? 5000;
    this.batchSize = options.batchSize ?? 200;
    this.maxBuffer = options.maxBuffer ?? 5000;
    this.maxBackoffMs = options.maxBackoffMs ?? 60_000;
  }

  get status(): AnalyticsStatus {
    return this._status;
  }

  async start(): Promise<void> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      // Sessions left open by a crash would otherwise look "active" forever.
      await this.prisma.playbackSession.updateMany({ where: { endedAt: null }, data: { endedAt: new Date() } });
      await this.prisma.serviceEvent.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 30 * 86_400_000) } } });
      this._status = 'up';
    } catch (error) {
      this._status = 'down';
      log.error({ err: error instanceof Error ? error.message : String(error) }, 'Database unreachable at startup; will keep retrying');
    }
    this.timer = setInterval(() => {
      void this.flush();
    }, this.flushIntervalMs);
    this.timer.unref();
  }

  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.nextAttemptAt = 0;
    await this.flush();
    try {
      await this.prisma.$disconnect();
    } catch {
      // already closed
    }
  }

  private push(record: Record): void {
    this.buffer.push(record);
    if (this.buffer.length > this.maxBuffer) {
      const drop = this.buffer.length - this.maxBuffer;
      // Prefer dropping low-value records (service/command events) first.
      const kept: Record[] = [];
      let dropped = 0;
      for (const r of this.buffer) {
        if (dropped < drop && (r.t === 'service' || r.t === 'command')) dropped += 1;
        else kept.push(r);
      }
      this.buffer = dropped < drop ? kept.slice(drop - dropped) : kept;
      log.warn({ dropped: drop }, 'Analytics buffer full; dropped oldest records');
    }
    if (this.buffer.length >= this.batchSize) void this.flush();
  }

  guildSeen(guild: AnalyticsGuild, active: boolean): void {
    this.push({ t: 'guild', guild, active });
  }
  sessionStarted(sessionId: string, guild: AnalyticsGuild, voiceChannelId: string): void {
    this.push({ t: 'session_start', id: sessionId, guild, voiceChannelId, at: new Date() });
  }
  sessionEnded(sessionId: string): void {
    this.push({ t: 'session_end', id: sessionId, at: new Date() });
  }
  playback(record: PlaybackRecord): void {
    this.push({ t: 'playback', r: record });
  }
  command(record: CommandRecord): void {
    this.push({ t: 'command', r: record });
  }
  settings(record: SettingsRecord): void {
    this.push({ t: 'settings', r: record });
  }
  serviceEvent(level: ServiceLevel, kind: string, message: string): void {
    if (level === 'ERROR') this.errorTimes.push(Date.now());
    this.push({ t: 'service', level, kind, message: message.slice(0, 500), at: new Date() });
  }

  recentErrorCount(): number {
    const cutoff = Date.now() - 3_600_000;
    this.errorTimes = this.errorTimes.filter((t) => t >= cutoff);
    return this.errorTimes.length;
  }

  async heartbeat(s: HeartbeatSnapshot): Promise<void> {
    try {
      const now = new Date();
      const data = {
        updatedAt: now,
        version: s.version,
        gatewayStatus: s.gatewayStatus,
        gatewayPingMs: s.gatewayPingMs,
        lavalinkStatus: s.lavalinkStatus,
        lavalinkNodes: s.lavalinkNodes,
        guildCount: s.guildCount,
        activeSessions: s.activeSessions,
        errorsLastHour: this.recentErrorCount(),
      };
      await this.prisma.serviceHeartbeat.upsert({
        where: { id: 1 },
        create: { id: 1, startedAt: s.startedAt, ...data },
        update: { startedAt: s.startedAt, ...data },
      });
      this.markUp();
    } catch (error) {
      this.markDown(error);
    }
  }

  flush(): Promise<void> {
    if (this.flushing) return this.flushing;
    if (this.buffer.length === 0) return Promise.resolve();
    if (Date.now() < this.nextAttemptAt) return Promise.resolve();
    this.flushing = this.drain().finally(() => {
      this.flushing = null;
    });
    return this.flushing;
  }

  private async drain(): Promise<void> {
    while (this.buffer.length > 0) {
      const batch = this.buffer.splice(0, this.batchSize);
      try {
        await this.prisma.$transaction(async (tx) => this.apply(tx, batch), { timeout: 20_000, maxWait: 5000 });
        this.markUp();
      } catch (error) {
        this.buffer = [...batch, ...this.buffer].slice(-this.maxBuffer);
        this.markDown(error);
        return;
      }
    }
  }

  private markUp(): void {
    if (this._status !== 'up') log.info('Database connection restored');
    this._status = 'up';
    this.failures = 0;
    this.nextAttemptAt = 0;
  }

  private markDown(error: unknown): void {
    this.failures += 1;
    const delay = Math.min(this.maxBackoffMs, 2000 * 2 ** Math.min(this.failures, 6));
    this.nextAttemptAt = Date.now() + delay;
    if (this._status !== 'down') {
      log.error({ err: error instanceof Error ? error.message : String(error) }, 'Database write failed; buffering analytics');
    }
    this._status = 'down';
  }

  // ---- transactional writes -----------------------------------------------------------

  private async apply(tx: Prisma.TransactionClient, batch: Record[]): Promise<void> {
    const guilds = new Set<string>();
    const users = new Set<string>();
    const tracks = new Map<string, string>(); // key -> id

    const ensureGuild = async (g: AnalyticsGuild, active?: boolean): Promise<void> => {
      if (guilds.has(g.id) && active === undefined) return;
      guilds.add(g.id);
      await tx.guild.upsert({
        where: { id: g.id },
        create: { id: g.id, name: g.name, iconHash: g.iconHash ?? null, active: active ?? true },
        update: { name: g.name, iconHash: g.iconHash ?? null, ...(active === undefined ? {} : { active }) },
      });
    };
    const ensureUser = async (u: AnalyticsUser): Promise<void> => {
      if (users.has(u.id)) return;
      users.add(u.id);
      await tx.user.upsert({
        where: { id: u.id },
        create: { id: u.id, username: u.username, avatarHash: u.avatarHash ?? null },
        update: { username: u.username, avatarHash: u.avatarHash ?? null, lastSeenAt: new Date() },
      });
    };

    for (const rec of batch) {
      switch (rec.t) {
        case 'guild':
          await ensureGuild(rec.guild, rec.active);
          break;

        case 'session_start':
          await ensureGuild(rec.guild);
          await tx.playbackSession.upsert({
            where: { id: rec.id },
            create: { id: rec.id, guildId: rec.guild.id, voiceChannelId: rec.voiceChannelId, startedAt: rec.at },
            update: {},
          });
          break;

        case 'session_end':
          await tx.playbackSession.updateMany({ where: { id: rec.id, endedAt: null }, data: { endedAt: rec.at } });
          break;

        case 'settings': {
          const r = rec.r;
          await ensureGuild(r.guild);
          const data = {
            ...(r.volume !== undefined ? { volume: r.volume } : {}),
            ...(r.loopMode !== undefined ? { loopMode: r.loopMode } : {}),
            ...(r.textChannelId !== undefined ? { textChannelId: r.textChannelId } : {}),
          };
          await tx.guildSettings.upsert({ where: { guildId: r.guild.id }, create: { guildId: r.guild.id, ...data }, update: data });
          break;
        }

        case 'service':
          await tx.serviceEvent.create({ data: { level: rec.level, kind: rec.kind, message: rec.message, createdAt: rec.at } });
          break;

        case 'command': {
          const r = rec.r;
          await ensureUser(r.user);
          if (r.guild) await ensureGuild(r.guild);
          await tx.commandUsage.create({
            data: {
              guildId: r.guild?.id ?? null,
              userId: r.user.id,
              command: r.command.slice(0, 32),
              success: r.success,
              errorCode: r.errorCode ?? null,
              durationMs: Math.max(0, Math.round(r.durationMs)),
              createdAt: r.at,
            },
          });
          if (r.guild) {
            await tx.userStatistics.upsert({
              where: { guildId_userId: { guildId: r.guild.id, userId: r.user.id } },
              create: { guildId: r.guild.id, userId: r.user.id, commandsUsed: 1, lastActiveAt: r.at },
              update: { commandsUsed: { increment: 1 }, lastActiveAt: r.at },
            });
          }
          break;
        }

        case 'playback': {
          const r = rec.r;
          await ensureGuild(r.guild);
          if (r.user) await ensureUser(r.user);

          let trackId = tracks.get(r.track.key);
          if (!trackId) {
            const row = await tx.track.upsert({
              where: { key: r.track.key },
              create: {
                key: r.track.key,
                source: r.track.source,
                identifier: r.track.identifier,
                spotifyId: r.track.spotifyId ?? null,
                title: r.track.title,
                artist: r.track.artist,
                album: r.track.album ?? null,
                artworkUrl: r.track.artworkUrl ?? null,
                durationMs: r.track.durationMs,
                uri: r.track.uri ?? null,
              },
              update: {
                title: r.track.title,
                artist: r.track.artist,
                album: r.track.album ?? null,
                artworkUrl: r.track.artworkUrl ?? null,
                durationMs: r.track.durationMs,
                uri: r.track.uri ?? null,
              },
              select: { id: true },
            });
            trackId = row.id;
            tracks.set(r.track.key, trackId);
          }

          await tx.playbackSession.upsert({
            where: { id: r.sessionId },
            create: { id: r.sessionId, guildId: r.guild.id, voiceChannelId: r.voiceChannelId, startedAt: r.at },
            update: {},
          });
          if (r.type === 'STARTED') {
            await tx.playbackSession.update({ where: { id: r.sessionId }, data: { tracksPlayed: { increment: 1 } } });
          }

          await tx.playbackEvent.create({
            data: {
              type: r.type,
              guildId: r.guild.id,
              userId: r.user?.id ?? null,
              trackId,
              sessionId: r.sessionId,
              listenedMs: Math.max(0, Math.round(r.listenedMs)),
              errorCode: r.errorCode ?? null,
              createdAt: r.at,
            },
          });

          const counters: Prisma.ListeningStatisticsUpdateInput = {
            ...(r.type === 'STARTED' ? { plays: { increment: 1 } } : {}),
            ...(r.type === 'COMPLETED' ? { completed: { increment: 1 } } : {}),
            ...(r.type === 'SKIPPED' ? { skipped: { increment: 1 } } : {}),
            ...(r.type === 'ERROR' ? { errors: { increment: 1 } } : {}),
            ...(r.listenedMs > 0 ? { listenedMs: { increment: Math.round(r.listenedMs) } } : {}),
          };
          if (Object.keys(counters).length > 0) {
            const day = utcDay(r.at);
            const hour = r.at.getUTCHours();
            await tx.listeningStatistics.upsert({
              where: { guildId_day_hour: { guildId: r.guild.id, day, hour } },
              create: {
                guildId: r.guild.id,
                day,
                hour,
                plays: r.type === 'STARTED' ? 1 : 0,
                completed: r.type === 'COMPLETED' ? 1 : 0,
                skipped: r.type === 'SKIPPED' ? 1 : 0,
                errors: r.type === 'ERROR' ? 1 : 0,
                listenedMs: Math.max(0, Math.round(r.listenedMs)),
              },
              update: counters,
            });
          }

          if (r.user && (r.type === 'STARTED' || r.listenedMs > 0)) {
            await tx.userStatistics.upsert({
              where: { guildId_userId: { guildId: r.guild.id, userId: r.user.id } },
              create: {
                guildId: r.guild.id,
                userId: r.user.id,
                tracksRequested: r.type === 'STARTED' ? 1 : 0,
                listenedMs: BigInt(Math.max(0, Math.round(r.listenedMs))),
                lastActiveAt: r.at,
              },
              update: {
                ...(r.type === 'STARTED' ? { tracksRequested: { increment: 1 } } : {}),
                ...(r.listenedMs > 0 ? { listenedMs: { increment: BigInt(Math.round(r.listenedMs)) } } : {}),
                lastActiveAt: r.at,
              },
            });
          }
          break;
        }
      }
    }
  }
}
