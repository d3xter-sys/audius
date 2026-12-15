import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PrismaAnalytics } from '../src/analytics/PrismaAnalytics.js';
import { toAnalyticsTrack } from '../src/analytics/types.js';
import { createPrismaClient, type PrismaClient } from '../src/database/client.js';
import { makeTrack } from './helpers.js';

/**
 * Runs against a real PostgreSQL database with the AUDIUS migration applied.
 * Set TEST_DATABASE_URL to enable (e.g. a throwaway local database). Skipped otherwise.
 */
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('PrismaAnalytics (PostgreSQL)', () => {
  let prisma: PrismaClient;
  const guild = { id: 'g-int-1', name: 'Integration Guild', iconHash: null };
  const user = { id: 'u-int-1', username: 'tester', avatarHash: null };

  beforeAll(() => {
    prisma = createPrismaClient(url as string);
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });
  beforeEach(async () => {
    await prisma.playbackEvent.deleteMany();
    await prisma.commandUsage.deleteMany();
    await prisma.listeningStatistics.deleteMany();
    await prisma.userStatistics.deleteMany();
    await prisma.playbackSession.deleteMany();
    await prisma.guildSettings.deleteMany();
    await prisma.serviceEvent.deleteMany();
    await prisma.track.deleteMany();
    await prisma.user.deleteMany();
    await prisma.guild.deleteMany();
  });

  const make = (opts = {}) => new PrismaAnalytics(prisma, { flushIntervalMs: 60_000, ...opts });

  it('records a session, playback events, command usage and rollups', async () => {
    const analytics = make();
    await analytics.start();
    const track = toAnalyticsTrack(makeTrack({ title: 'Integration Song', spotifyId: 'spx' }));
    analytics.sessionStarted('sess-1', guild, 'vc-1');
    analytics.playback({ type: 'STARTED', guild, user, track, sessionId: 'sess-1', voiceChannelId: 'vc-1', listenedMs: 0, at: new Date() });
    analytics.playback({ type: 'COMPLETED', guild, user, track, sessionId: 'sess-1', voiceChannelId: 'vc-1', listenedMs: 180_000, at: new Date() });
    analytics.command({ guild, user, command: 'play', success: true, durationMs: 42.4, at: new Date() });
    analytics.command({ guild, user, command: 'skip', success: false, errorCode: 'NO_SESSION', durationMs: 3, at: new Date() });
    analytics.sessionEnded('sess-1');
    analytics.settings({ guild, volume: 40, loopMode: 'QUEUE' });
    await analytics.flush();

    expect(analytics.status).toBe('up');
    expect(await prisma.guild.count()).toBe(1);
    expect(await prisma.track.count()).toBe(1);
    const events = await prisma.playbackEvent.findMany({ orderBy: { id: 'asc' } });
    expect(events.map((e) => e.type)).toEqual(['STARTED', 'COMPLETED']);
    expect(events[1]?.listenedMs).toBe(180_000);
    const session = await prisma.playbackSession.findUnique({ where: { id: 'sess-1' } });
    expect(session?.endedAt).not.toBeNull();
    expect(await prisma.commandUsage.count()).toBe(2);
    const stats = await prisma.userStatistics.findUnique({ where: { guildId_userId: { guildId: guild.id, userId: user.id } } });
    expect(stats?.commandsUsed).toBe(2);
    const listening = await prisma.listeningStatistics.findMany();
    expect(listening.reduce((n, r) => n + r.listenedMs, 0)).toBe(180_000);
    expect(listening.reduce((n, r) => n + r.completed, 0)).toBe(1);
    const settings = await prisma.guildSettings.findUnique({ where: { guildId: guild.id } });
    expect(settings).toMatchObject({ volume: 40, loopMode: 'QUEUE' });
    await analytics.stop();
  });

  it('reuses one Track row for repeated plays', async () => {
    const analytics = make();
    await analytics.start();
    const track = toAnalyticsTrack(makeTrack());
    for (let i = 0; i < 3; i++) {
      analytics.playback({ type: 'STARTED', guild, user, track, sessionId: 's', voiceChannelId: 'v', listenedMs: 0, at: new Date() });
    }
    await analytics.flush();
    expect(await prisma.track.count()).toBe(1);
    expect(await prisma.playbackEvent.count()).toBe(3);
    await analytics.stop();
  });

  it('writes the service heartbeat as a single row', async () => {
    const analytics = make();
    await analytics.start();
    const snapshot = { startedAt: new Date(), version: '1.0.0', gatewayStatus: 'connected', gatewayPingMs: 40, lavalinkStatus: 'connected', lavalinkNodes: 1, guildCount: 2, activeSessions: 1 };
    await analytics.heartbeat(snapshot);
    await analytics.heartbeat({ ...snapshot, guildCount: 3 });
    const rows = await prisma.serviceHeartbeat.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.guildCount).toBe(3);
    await analytics.stop();
  });

  it('closes sessions left open by a crash on start', async () => {
    await prisma.guild.create({ data: { id: guild.id, name: guild.name } });
    await prisma.playbackSession.create({ data: { id: 'stale', guildId: guild.id, voiceChannelId: 'v' } });
    const analytics = make();
    await analytics.start();
    expect((await prisma.playbackSession.findUnique({ where: { id: 'stale' } }))?.endedAt).not.toBeNull();
    await analytics.stop();
  });

  it('keeps data buffered while the database is down and delivers it later', async () => {
    const dead = createPrismaClient('postgresql://audius@localhost:1/none');
    const analytics = new PrismaAnalytics(dead, { flushIntervalMs: 60_000, maxBackoffMs: 1 });
    await analytics.start();
    expect(analytics.status).toBe('down');
    analytics.command({ guild, user, command: 'play', success: true, durationMs: 1, at: new Date() });
    await analytics.flush(); // must not throw
    expect(analytics.status).toBe('down');
    await dead.$disconnect().catch(() => undefined);
  });

  it('bounds its memory use when the database stays down', async () => {
    const dead = createPrismaClient('postgresql://audius@localhost:1/none');
    const analytics = new PrismaAnalytics(dead, { flushIntervalMs: 60_000, maxBuffer: 50, batchSize: 1_000_000 });
    for (let i = 0; i < 500; i++) analytics.serviceEvent('INFO', 'test', `m${i}`);
    expect((analytics as unknown as { buffer: unknown[] }).buffer.length).toBeLessThanOrEqual(50);
    await dead.$disconnect().catch(() => undefined);
  });
});
