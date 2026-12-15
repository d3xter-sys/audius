import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('dashboard queries (PostgreSQL)', () => {
  let db: Awaited<ReturnType<typeof import('@/lib/db').getDb>>;
  let q: typeof import('@/lib/queries');
  let range: typeof import('@/lib/range');

  const G1 = '200000000000000001';
  const G2 = '200000000000000002';
  const U1 = '100000000000000001';
  const U2 = '100000000000000002';

  beforeAll(async () => {
    Object.assign(process.env, {
      DATABASE_URL: url,
      DISCORD_CLIENT_ID: '123456789012345678',
      DISCORD_CLIENT_SECRET: 'secret-secret-secret',
      DASHBOARD_URL: 'http://localhost:3000',
      SESSION_SECRET: 'x'.repeat(40),
    });
    db = (await import('@/lib/db')).getDb();
    q = await import('@/lib/queries');
    range = await import('@/lib/range');

    await db.playbackEvent.deleteMany();
    await db.commandUsage.deleteMany();
    await db.listeningStatistics.deleteMany();
    await db.userStatistics.deleteMany();
    await db.playbackSession.deleteMany();
    await db.serviceEvent.deleteMany();
    await db.serviceHeartbeat.deleteMany();
    await db.track.deleteMany();
    await db.user.deleteMany();
    await db.guild.deleteMany();

    await db.guild.createMany({ data: [{ id: G1, name: 'Alpha' }, { id: G2, name: 'Beta' }] });
    await db.user.createMany({ data: [{ id: U1, username: 'ann' }, { id: U2, username: 'bob' }] });
    const t1 = await db.track.create({ data: { key: 'yt:a', source: 'youtube', identifier: 'a', title: 'Song A', artist: 'Artist 1', durationMs: 1000 } });
    const t2 = await db.track.create({ data: { key: 'yt:b', source: 'youtube', identifier: 'b', title: 'Song B', artist: 'Artist 2', durationMs: 1000 } });
    const now = new Date();
    const ev = (guildId: string, userId: string, trackId: string, type: 'STARTED' | 'COMPLETED' | 'SKIPPED', listenedMs = 0) =>
      ({ guildId, userId, trackId, type, listenedMs, createdAt: now });
    await db.playbackEvent.createMany({
      data: [
        ev(G1, U1, t1.id, 'STARTED'), ev(G1, U1, t1.id, 'COMPLETED', 60_000),
        ev(G1, U2, t1.id, 'STARTED'), ev(G1, U2, t1.id, 'SKIPPED', 10_000),
        ev(G2, U2, t2.id, 'STARTED'), ev(G2, U2, t2.id, 'COMPLETED', 30_000),
      ],
    });
    const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    await db.listeningStatistics.createMany({
      data: [
        { guildId: G1, day, hour: 10, plays: 2, completed: 1, skipped: 1, errors: 0, listenedMs: 70_000 },
        { guildId: G2, day, hour: 11, plays: 1, completed: 1, skipped: 0, errors: 0, listenedMs: 30_000 },
      ],
    });
    await db.userStatistics.createMany({
      data: [
        { guildId: G1, userId: U1, tracksRequested: 1, listenedMs: 60_000n, commandsUsed: 3 },
        { guildId: G1, userId: U2, tracksRequested: 1, listenedMs: 10_000n, commandsUsed: 1 },
        { guildId: G2, userId: U2, tracksRequested: 1, listenedMs: 30_000n, commandsUsed: 2 },
      ],
    });
    await db.commandUsage.createMany({
      data: [
        { guildId: G1, userId: U1, command: 'play', success: true, durationMs: 20, createdAt: now },
        { guildId: G1, userId: U1, command: 'skip', success: false, errorCode: 'NO_SESSION', durationMs: 4, createdAt: now },
        { guildId: G2, userId: U2, command: 'play', success: true, durationMs: 30, createdAt: now },
      ],
    });
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  const w = () => range.windowFor('7d');

  it('aggregates overview across all servers (owner scope)', async () => {
    const o = await q.getOverview(null, w());
    expect(o.plays).toBe(3);
    expect(o.completed).toBe(2);
    expect(o.skipped).toBe(1);
    expect(o.listeners).toBe(2);
    expect(o.activeGuilds).toBe(2);
    expect(o.commands).toBe(3);
    expect(o.commandErrors).toBe(1);
    expect(o.daily).toHaveLength(7);
    expect(o.daily.reduce((n, d) => n + d.plays, 0)).toBe(3);
    expect(o.topTracks[0]).toMatchObject({ title: 'Song A', plays: 2 });
  });

  it('restricts every query to the permitted servers', async () => {
    const o = await q.getOverview([G2], w());
    expect(o.plays).toBe(1);
    expect(o.commands).toBe(1);
    expect(o.topTracks.map((t) => t.title)).toEqual(['Song B']);
    const popular = await q.getPopular([G2], w());
    expect(popular.tracks.map((t) => t.title)).toEqual(['Song B']);
    expect(popular.mostSkipped).toEqual([]);
    const users = await q.getUsers([G2]);
    expect(users.users.map((u) => u.username)).toEqual(['bob']);
    expect(users.users[0]?.tracksRequested).toBe(1);
    const servers = await q.getServers([G2], w());
    expect(servers.map((s) => s.name)).toEqual(['Beta']);
    const cmds = await q.getCommandStats([G2], w());
    expect(cmds.total).toBe(1);
    const listening = await q.getListening([G2], w());
    expect(listening.totals.plays).toBe(1);
  });

  it('returns nothing (not everything) for an empty permitted list', async () => {
    expect((await q.getOverview([], w())).plays).toBe(0);
    expect(await q.getServers([], w())).toEqual([]);
    expect((await q.getUsers([])).users).toEqual([]);
    expect((await q.getPopular([], w())).tracks).toEqual([]);
    expect((await q.getCommandStats([], w())).total).toBe(0);
  });

  it('treats hostile IDs as inert bound parameters', async () => {
    const o = await q.getOverview([`${G1}' OR '1'='1`, '"; DROP TABLE "Guild"; --'], w());
    expect(o.plays).toBe(0);
    expect(await db.guild.count()).toBe(2);
  });

  it('builds listening stats, heatmap and top lists', async () => {
    const l = await q.getListening(null, w());
    expect(l.totals).toMatchObject({ plays: 3, completed: 2, skipped: 1 });
    expect(l.heatmap.flat().reduce((a, b) => a + b, 0)).toBe(3);
    const p = await q.getPopular(null, w());
    expect(p.artists[0]).toMatchObject({ artist: 'Artist 1', plays: 2 });
    expect(p.mostSkipped[0]).toMatchObject({ title: 'Song A', skipped: 1 });
  });

  it('merges one person across servers and counts activity', async () => {
    const u = await q.getUsers(null);
    const bob = u.users.find((x) => x.username === 'bob');
    expect(bob).toMatchObject({ tracksRequested: 2, commandsUsed: 3 });
    expect(u.totalUsers).toBe(2);
  });

  it('reports command statistics', async () => {
    const c = await q.getCommandStats(null, w());
    expect(c.commands.find((x) => x.command === 'play')).toMatchObject({ uses: 2, failures: 0 });
    expect(c.commands.find((x) => x.command === 'skip')).toMatchObject({ uses: 1, failures: 1 });
    expect(c.errors).toEqual([{ code: 'NO_SESSION', count: 1 }]);
    expect(c.daily.reduce((n, d) => n + d.uses, 0)).toBe(3);
  });

  it('reads service health', async () => {
    await db.serviceHeartbeat.create({ data: { id: 1, startedAt: new Date(), updatedAt: new Date(), version: '1.0.0', gatewayStatus: 'connected', lavalinkStatus: 'connected' } });
    await db.serviceEvent.create({ data: { level: 'ERROR', kind: 'lavalink', message: 'Lost connection' } });
    const h = await q.getServiceHealth();
    expect(h.heartbeat?.version).toBe('1.0.0');
    expect(h.events[0]).toMatchObject({ level: 'ERROR', kind: 'lavalink' });
  });
});
