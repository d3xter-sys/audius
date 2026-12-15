import { Prisma } from '@/generated/prisma/client';
import { getDb } from './db';
import { fillDays, type DateWindow } from './range';

/**
 * All analytics reads. Every query takes `guildIds` (null = all servers, owners only) and a date
 * window, and every number comes from SQL aggregates, never from loading rows into memory.
 * Identifiers are fixed strings in this file; user input only ever travels as bound parameters.
 */
type GuildIds = string[] | null;

const num = (v: bigint | number | null | undefined): number => (v === null || v === undefined ? 0 : Number(v));

function guildFilter(column: 'e."guildId"' | 'l."guildId"' | 'c."guildId"' | 'u."guildId"' | 'g.id', guildIds: GuildIds): Prisma.Sql {
  return guildIds === null ? Prisma.sql`TRUE` : Prisma.sql`${Prisma.raw(column)} = ANY(${guildIds}::text[])`;
}

const none = (guildIds: GuildIds): boolean => guildIds !== null && guildIds.length === 0;

export interface Overview {
  plays: number;
  listenedMs: number;
  completed: number;
  skipped: number;
  errors: number;
  commands: number;
  commandErrors: number;
  activeGuilds: number;
  listeners: number;
  daily: { day: string; plays: number; listenedHours: number }[];
  topTracks: TopTrack[];
}

export interface TopTrack {
  id: string;
  title: string;
  artist: string;
  plays: number;
  skipped: number;
  completed: number;
  artworkUrl: string | null;
}

export async function getOverview(guildIds: GuildIds, w: DateWindow): Promise<Overview> {
  if (none(guildIds)) return emptyOverview(w);
  const db = getDb();
  const [totals, cmd, people, daily, topTracks] = await Promise.all([
    db.$queryRaw<{ plays: bigint; completed: bigint; skipped: bigint; errors: bigint; listened: bigint; guilds: bigint }[]>`
      SELECT COALESCE(SUM(l.plays),0) AS plays, COALESCE(SUM(l.completed),0) AS completed, COALESCE(SUM(l.skipped),0) AS skipped,
             COALESCE(SUM(l.errors),0) AS errors, COALESCE(SUM(l."listenedMs"),0) AS listened,
             COUNT(DISTINCT l."guildId") FILTER (WHERE l.plays > 0) AS guilds
      FROM "ListeningStatistics" l
      WHERE l.day >= ${w.from}::date AND l.day < ${w.to}::date AND ${guildFilter('l."guildId"', guildIds)}`,
    db.$queryRaw<{ total: bigint; failed: bigint }[]>`
      SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE NOT c.success) AS failed
      FROM "CommandUsage" c
      WHERE c."createdAt" >= ${w.from} AND c."createdAt" < ${w.to} AND ${guildFilter('c."guildId"', guildIds)}`,
    db.$queryRaw<{ listeners: bigint }[]>`
      SELECT COUNT(DISTINCT e."userId") AS listeners
      FROM "PlaybackEvent" e
      WHERE e.type = 'STARTED' AND e."userId" IS NOT NULL AND e."createdAt" >= ${w.from} AND e."createdAt" < ${w.to}
        AND ${guildFilter('e."guildId"', guildIds)}`,
    db.$queryRaw<{ day: string; plays: bigint; listened: bigint }[]>`
      SELECT to_char(l.day, 'YYYY-MM-DD') AS day, SUM(l.plays) AS plays, SUM(l."listenedMs") AS listened
      FROM "ListeningStatistics" l
      WHERE l.day >= ${w.from}::date AND l.day < ${w.to}::date AND ${guildFilter('l."guildId"', guildIds)}
      GROUP BY l.day ORDER BY l.day`,
    getTopTracks(guildIds, w, 5),
  ]);
  const t = totals[0];
  return {
    plays: num(t?.plays),
    listenedMs: num(t?.listened),
    completed: num(t?.completed),
    skipped: num(t?.skipped),
    errors: num(t?.errors),
    commands: num(cmd[0]?.total),
    commandErrors: num(cmd[0]?.failed),
    activeGuilds: num(t?.guilds),
    listeners: num(people[0]?.listeners),
    daily: fillDays(
      w,
      daily.map((d) => ({ day: d.day, plays: num(d.plays), listenedHours: num(d.listened) / 3_600_000 })),
      { plays: 0, listenedHours: 0 },
    ),
    topTracks,
  };
}

function emptyOverview(w: DateWindow): Overview {
  return {
    plays: 0, listenedMs: 0, completed: 0, skipped: 0, errors: 0, commands: 0, commandErrors: 0, activeGuilds: 0, listeners: 0,
    daily: fillDays<{ day: string; plays: number; listenedHours: number }>(w, [], { plays: 0, listenedHours: 0 }),
    topTracks: [],
  };
}

export async function getTopTracks(guildIds: GuildIds, w: DateWindow, limit: number): Promise<TopTrack[]> {
  if (none(guildIds)) return [];
  const rows = await getDb().$queryRaw<
    { id: string; title: string; artist: string; artwork: string | null; plays: bigint; skipped: bigint; completed: bigint }[]
  >`
    SELECT t.id, t.title, t.artist, t."artworkUrl" AS artwork,
           COUNT(*) FILTER (WHERE e.type = 'STARTED') AS plays,
           COUNT(*) FILTER (WHERE e.type = 'SKIPPED') AS skipped,
           COUNT(*) FILTER (WHERE e.type = 'COMPLETED') AS completed
    FROM "PlaybackEvent" e
    JOIN "Track" t ON t.id = e."trackId"
    WHERE e."createdAt" >= ${w.from} AND e."createdAt" < ${w.to} AND ${guildFilter('e."guildId"', guildIds)}
    GROUP BY t.id
    HAVING COUNT(*) FILTER (WHERE e.type = 'STARTED') > 0
    ORDER BY plays DESC, t.title ASC
    LIMIT ${limit}`;
  return rows.map((r) => ({ id: r.id, title: r.title, artist: r.artist, artworkUrl: r.artwork, plays: num(r.plays), skipped: num(r.skipped), completed: num(r.completed) }));
}

export interface Listening {
  daily: { day: string; plays: number; completed: number; skipped: number; errors: number; hours: number }[];
  /** 7 x 24 matrix of plays, index 0 = Sunday (UTC). */
  heatmap: number[][];
  totals: { plays: number; completed: number; skipped: number; errors: number; listenedMs: number };
  avgSessionMinutes: number;
  sessions: number;
}

export async function getListening(guildIds: GuildIds, w: DateWindow): Promise<Listening> {
  const empty = (): Listening => ({
    daily: fillDays<{ day: string; plays: number; completed: number; skipped: number; errors: number; hours: number }>(w, [], { plays: 0, completed: 0, skipped: 0, errors: 0, hours: 0 }),
    heatmap: Array.from({ length: 7 }, () => Array<number>(24).fill(0)),
    totals: { plays: 0, completed: 0, skipped: 0, errors: 0, listenedMs: 0 },
    avgSessionMinutes: 0,
    sessions: 0,
  });
  if (none(guildIds)) return empty();
  const db = getDb();
  const [daily, cells, sessions] = await Promise.all([
    db.$queryRaw<{ day: string; plays: bigint; completed: bigint; skipped: bigint; errors: bigint; listened: bigint }[]>`
      SELECT to_char(l.day, 'YYYY-MM-DD') AS day, SUM(l.plays) AS plays, SUM(l.completed) AS completed, SUM(l.skipped) AS skipped,
             SUM(l.errors) AS errors, SUM(l."listenedMs") AS listened
      FROM "ListeningStatistics" l
      WHERE l.day >= ${w.from}::date AND l.day < ${w.to}::date AND ${guildFilter('l."guildId"', guildIds)}
      GROUP BY l.day ORDER BY l.day`,
    db.$queryRaw<{ dow: number; hour: number; plays: bigint }[]>`
      SELECT EXTRACT(DOW FROM l.day)::int AS dow, l.hour, SUM(l.plays) AS plays
      FROM "ListeningStatistics" l
      WHERE l.day >= ${w.from}::date AND l.day < ${w.to}::date AND ${guildFilter('l."guildId"', guildIds)}
      GROUP BY 1, 2`,
    db.$queryRaw<{ n: bigint; avg_s: number | null }[]>`
      SELECT COUNT(*) AS n, AVG(EXTRACT(EPOCH FROM (s."endedAt" - s."startedAt"))) AS avg_s
      FROM "PlaybackSession" s
      WHERE s."endedAt" IS NOT NULL AND s."startedAt" >= ${w.from} AND s."startedAt" < ${w.to}
        AND ${guildIds === null ? Prisma.sql`TRUE` : Prisma.sql`s."guildId" = ANY(${guildIds}::text[])`}`,
  ]);
  const rows = fillDays(
    w,
    daily.map((d) => ({
      day: d.day, plays: num(d.plays), completed: num(d.completed), skipped: num(d.skipped), errors: num(d.errors), hours: num(d.listened) / 3_600_000,
    })),
    { plays: 0, completed: 0, skipped: 0, errors: 0, hours: 0 },
  );
  const heatmap = empty().heatmap;
  for (const c of cells) {
    const row = heatmap[c.dow];
    if (row && c.hour >= 0 && c.hour < 24) row[c.hour] = num(c.plays);
  }
  return {
    daily: rows,
    heatmap,
    totals: {
      plays: rows.reduce((n, r) => n + r.plays, 0),
      completed: rows.reduce((n, r) => n + r.completed, 0),
      skipped: rows.reduce((n, r) => n + r.skipped, 0),
      errors: rows.reduce((n, r) => n + r.errors, 0),
      listenedMs: Math.round(rows.reduce((n, r) => n + r.hours, 0) * 3_600_000),
    },
    avgSessionMinutes: (sessions[0]?.avg_s ?? 0) / 60,
    sessions: num(sessions[0]?.n),
  };
}

export interface Popular {
  tracks: TopTrack[];
  artists: { artist: string; plays: number; tracks: number }[];
  mostSkipped: TopTrack[];
}

export async function getPopular(guildIds: GuildIds, w: DateWindow): Promise<Popular> {
  if (none(guildIds)) return { tracks: [], artists: [], mostSkipped: [] };
  const [tracks, artists, skipped] = await Promise.all([
    getTopTracks(guildIds, w, 15),
    getDb().$queryRaw<{ artist: string; plays: bigint; tracks: bigint }[]>`
      SELECT t.artist, COUNT(*) AS plays, COUNT(DISTINCT t.id) AS tracks
      FROM "PlaybackEvent" e JOIN "Track" t ON t.id = e."trackId"
      WHERE e.type = 'STARTED' AND e."createdAt" >= ${w.from} AND e."createdAt" < ${w.to} AND ${guildFilter('e."guildId"', guildIds)}
      GROUP BY t.artist ORDER BY plays DESC, t.artist ASC LIMIT 10`,
    getDb().$queryRaw<{ id: string; title: string; artist: string; artwork: string | null; plays: bigint; skipped: bigint; completed: bigint }[]>`
      SELECT t.id, t.title, t.artist, t."artworkUrl" AS artwork,
             COUNT(*) FILTER (WHERE e.type = 'STARTED') AS plays,
             COUNT(*) FILTER (WHERE e.type = 'SKIPPED') AS skipped,
             COUNT(*) FILTER (WHERE e.type = 'COMPLETED') AS completed
      FROM "PlaybackEvent" e JOIN "Track" t ON t.id = e."trackId"
      WHERE e."createdAt" >= ${w.from} AND e."createdAt" < ${w.to} AND ${guildFilter('e."guildId"', guildIds)}
      GROUP BY t.id
      HAVING COUNT(*) FILTER (WHERE e.type = 'SKIPPED') > 0
      ORDER BY skipped DESC, t.title ASC LIMIT 10`,
  ]);
  return {
    tracks,
    artists: artists.map((a) => ({ artist: a.artist, plays: num(a.plays), tracks: num(a.tracks) })),
    mostSkipped: skipped.map((r) => ({ id: r.id, title: r.title, artist: r.artist, artworkUrl: r.artwork, plays: num(r.plays), skipped: num(r.skipped), completed: num(r.completed) })),
  };
}

export interface ServerRow {
  id: string;
  name: string;
  iconHash: string | null;
  active: boolean;
  plays: number;
  listenedMs: number;
  commands: number;
  lastActive: Date | null;
}

export async function getServers(guildIds: GuildIds, w: DateWindow): Promise<ServerRow[]> {
  if (none(guildIds)) return [];
  const rows = await getDb().$queryRaw<
    { id: string; name: string; icon: string | null; active: boolean; plays: bigint; listened: bigint; commands: bigint; last: Date | null }[]
  >`
    SELECT g.id, g.name, g."iconHash" AS icon, g.active,
           COALESCE((SELECT SUM(l.plays) FROM "ListeningStatistics" l WHERE l."guildId" = g.id AND l.day >= ${w.from}::date AND l.day < ${w.to}::date), 0) AS plays,
           COALESCE((SELECT SUM(l."listenedMs") FROM "ListeningStatistics" l WHERE l."guildId" = g.id AND l.day >= ${w.from}::date AND l.day < ${w.to}::date), 0) AS listened,
           (SELECT COUNT(*) FROM "CommandUsage" c WHERE c."guildId" = g.id AND c."createdAt" >= ${w.from} AND c."createdAt" < ${w.to}) AS commands,
           (SELECT MAX(s."startedAt") FROM "PlaybackSession" s WHERE s."guildId" = g.id) AS last
    FROM "Guild" g
    WHERE ${guildFilter('g.id', guildIds)}
    ORDER BY plays DESC, g.name ASC
    LIMIT 200`;
  return rows.map((r) => ({ id: r.id, name: r.name, iconHash: r.icon, active: r.active, plays: num(r.plays), listenedMs: num(r.listened), commands: num(r.commands), lastActive: r.last }));
}

export interface UserRow {
  userId: string;
  username: string;
  avatarHash: string | null;
  tracksRequested: number;
  listenedMs: number;
  commandsUsed: number;
  lastActiveAt: Date;
}

export async function getUsers(guildIds: GuildIds): Promise<{ users: UserRow[]; totalUsers: number; activeLast7d: number }> {
  if (none(guildIds)) return { users: [], totalUsers: 0, activeLast7d: 0 };
  const db = getDb();
  const week = new Date(Date.now() - 7 * 86_400_000);
  const [rows, totals] = await Promise.all([
    db.$queryRaw<
      { id: string; username: string; avatar: string | null; requested: bigint; listened: bigint; commands: bigint; last: Date }[]
    >`
      SELECT usr.id, usr.username, usr."avatarHash" AS avatar, SUM(u."tracksRequested") AS requested, SUM(u."listenedMs") AS listened,
             SUM(u."commandsUsed") AS commands, MAX(u."lastActiveAt") AS last
      FROM "UserStatistics" u JOIN "User" usr ON usr.id = u."userId"
      WHERE ${guildFilter('u."guildId"', guildIds)}
      GROUP BY usr.id
      ORDER BY listened DESC, requested DESC, usr.username ASC
      LIMIT 50`,
    db.$queryRaw<{ total: bigint; active: bigint }[]>`
      SELECT COUNT(DISTINCT u."userId") AS total, COUNT(DISTINCT u."userId") FILTER (WHERE u."lastActiveAt" >= ${week}) AS active
      FROM "UserStatistics" u WHERE ${guildFilter('u."guildId"', guildIds)}`,
  ]);
  return {
    users: rows.map((r) => ({ userId: r.id, username: r.username, avatarHash: r.avatar, tracksRequested: num(r.requested), listenedMs: num(r.listened), commandsUsed: num(r.commands), lastActiveAt: r.last })),
    totalUsers: num(totals[0]?.total),
    activeLast7d: num(totals[0]?.active),
  };
}

export interface CommandStats {
  commands: { command: string; uses: number; failures: number; avgMs: number }[];
  daily: { day: string; uses: number; failures: number }[];
  errors: { code: string; count: number }[];
  total: number;
}

export async function getCommandStats(guildIds: GuildIds, w: DateWindow): Promise<CommandStats> {
  if (none(guildIds)) return { commands: [], daily: fillDays<{ day: string; uses: number; failures: number }>(w, [], { uses: 0, failures: 0 }), errors: [], total: 0 };
  const db = getDb();
  const [commands, daily, errors] = await Promise.all([
    db.$queryRaw<{ command: string; uses: bigint; failures: bigint; avg: number | null }[]>`
      SELECT c.command, COUNT(*) AS uses, COUNT(*) FILTER (WHERE NOT c.success) AS failures, AVG(c."durationMs") AS avg
      FROM "CommandUsage" c
      WHERE c."createdAt" >= ${w.from} AND c."createdAt" < ${w.to} AND ${guildFilter('c."guildId"', guildIds)}
      GROUP BY c.command ORDER BY uses DESC, c.command ASC LIMIT 30`,
    db.$queryRaw<{ day: string; uses: bigint; failures: bigint }[]>`
      SELECT to_char(date_trunc('day', c."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS day, COUNT(*) AS uses,
             COUNT(*) FILTER (WHERE NOT c.success) AS failures
      FROM "CommandUsage" c
      WHERE c."createdAt" >= ${w.from} AND c."createdAt" < ${w.to} AND ${guildFilter('c."guildId"', guildIds)}
      GROUP BY 1 ORDER BY 1`,
    db.$queryRaw<{ code: string; n: bigint }[]>`
      SELECT c."errorCode" AS code, COUNT(*) AS n
      FROM "CommandUsage" c
      WHERE NOT c.success AND c."errorCode" IS NOT NULL AND c."createdAt" >= ${w.from} AND c."createdAt" < ${w.to}
        AND ${guildFilter('c."guildId"', guildIds)}
      GROUP BY c."errorCode" ORDER BY n DESC LIMIT 10`,
  ]);
  const cmds = commands.map((c) => ({ command: c.command, uses: num(c.uses), failures: num(c.failures), avgMs: Math.round(c.avg ?? 0) }));
  return {
    commands: cmds,
    daily: fillDays(w, daily.map((d) => ({ day: d.day, uses: num(d.uses), failures: num(d.failures) })), { uses: 0, failures: 0 }),
    errors: errors.map((e) => ({ code: e.code, count: num(e.n) })),
    total: cmds.reduce((n, c) => n + c.uses, 0),
  };
}

export interface ServiceHealth {
  heartbeat: {
    startedAt: Date; updatedAt: Date; version: string; gatewayStatus: string; gatewayPingMs: number | null; lavalinkStatus: string;
    lavalinkNodes: number; guildCount: number; activeSessions: number; errorsLastHour: number;
  } | null;
  events: { id: string; level: 'INFO' | 'WARN' | 'ERROR'; kind: string; message: string; createdAt: Date }[];
  databaseOk: boolean;
}

export async function getServiceHealth(): Promise<ServiceHealth> {
  const db = getDb();
  const [heartbeat, events] = await Promise.all([
    db.serviceHeartbeat.findUnique({ where: { id: 1 } }),
    db.serviceEvent.findMany({ orderBy: { createdAt: 'desc' }, take: 40 }),
  ]);
  return {
    heartbeat,
    events: events.map((e) => ({ id: String(e.id), level: e.level, kind: e.kind, message: e.message, createdAt: e.createdAt })),
    databaseOk: true,
  };
}

export interface ServerDetail {
  overview: Overview;
  topUsers: UserRow[];
}
