import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { z } from 'zod';
import type { Prisma } from '@/generated/prisma/client';
import { accessibleGuildIds, authorizeGuildAccess, isOwner, type AuthContext, type SessionGuild } from './authorize';
import { decrypt, encrypt, randomToken, sha256Hex } from './crypto';
import { getDb } from './db';
import { DiscordAuthError, fetchGuilds } from './discord';
import { getEnv } from './env';

export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const GUILD_REFRESH_MS = 10 * 60 * 1000;

export function sessionCookieName(): string {
  return getEnv().secureCookies ? '__Host-audius_session' : 'audius_session';
}

export function oauthCookieName(): string {
  return getEnv().secureCookies ? '__Host-audius_oauth' : 'audius_oauth';
}

const guildListSchema = z.array(
  z.object({ id: z.string(), name: z.string(), icon: z.string().nullable(), permissions: z.string(), owner: z.boolean().optional() }),
);

export interface DashboardSession {
  id: string;
  userId: string;
  username: string;
  avatarHash: string | null;
  guilds: SessionGuild[];
}

export async function createSession(input: {
  userId: string;
  username: string;
  avatarHash: string | null;
  accessToken: string;
  guilds: SessionGuild[];
}): Promise<{ token: string; expiresAt: Date }> {
  const env = getEnv();
  const token = randomToken(32);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  const db = getDb();
  await db.dashboardSession.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  await db.dashboardSession.create({
    data: {
      id: sha256Hex(token),
      userId: input.userId,
      username: input.username,
      avatarHash: input.avatarHash,
      accessTokenEnc: encrypt(input.accessToken, env.sessionSecret),
      guildsJson: input.guilds as unknown as Prisma.InputJsonValue,
      guildsFetchedAt: new Date(),
      expiresAt,
    },
  });
  return { token, expiresAt };
}

export async function destroySession(token: string): Promise<void> {
  await getDb().dashboardSession.deleteMany({ where: { id: sha256Hex(token) } });
}

/** Loads the session for the current request, refreshing the server list when it is stale. */
export const getSession = cache(async (): Promise<DashboardSession | null> => {
  const store = await cookies();
  const token = store.get(sessionCookieName())?.value;
  if (!token || token.length < 20 || token.length > 200) return null;

  const db = getDb();
  const id = sha256Hex(token);
  const row = await db.dashboardSession.findUnique({ where: { id } });
  if (!row) return null;
  if (row.expiresAt.getTime() <= Date.now()) {
    await db.dashboardSession.deleteMany({ where: { id } });
    return null;
  }

  let guilds: SessionGuild[] = [];
  const parsed = guildListSchema.safeParse(row.guildsJson);
  if (parsed.success) guilds = parsed.data;

  if (Date.now() - row.guildsFetchedAt.getTime() > GUILD_REFRESH_MS) {
    try {
      const fresh = await fetchGuilds(decrypt(row.accessTokenEnc, getEnv().sessionSecret));
      guilds = fresh;
      await db.dashboardSession.update({ where: { id }, data: { guildsJson: fresh as unknown as Prisma.InputJsonValue, guildsFetchedAt: new Date() } });
    } catch (error) {
      if (error instanceof DiscordAuthError && (error.status === 401 || error.status === 403)) {
        // The user revoked access: the session is no longer valid.
        await db.dashboardSession.deleteMany({ where: { id } });
        return null;
      }
      // Discord is unreachable or rate limiting: keep the previous snapshot for now.
    }
  }

  return { id, userId: row.userId, username: row.username, avatarHash: row.avatarHash, guilds };
});

/** Guilds the bot is currently in (from the bot's own database records). */
export async function botGuildIds(): Promise<Set<string>> {
  const rows = await getDb().guild.findMany({ where: { active: true }, select: { id: true } });
  return new Set(rows.map((r) => r.id));
}

export async function getAuthContext(session: DashboardSession): Promise<AuthContext> {
  return { userId: session.userId, guilds: session.guilds, ownerIds: getEnv().ownerIds, botGuildIds: await botGuildIds() };
}

/** For pages: sends visitors without a session to the login page. */
export async function requireSession(): Promise<DashboardSession> {
  const session = await getSession();
  if (!session) redirect('/login');
  return session;
}

export async function requireOwner(): Promise<DashboardSession> {
  const session = await requireSession();
  if (!isOwner({ userId: session.userId, ownerIds: getEnv().ownerIds })) redirect('/?denied=1');
  return session;
}

export interface Scope {
  /** null = every server (owners only); otherwise the server IDs the viewer may see. */
  guildIds: string[] | null;
  guild: { id: string; name: string } | null;
  options: { id: string; name: string }[];
  isOwner: boolean;
}

/**
 * Resolves which servers a request may read. `requestedGuildId` comes from the URL and is
 * always checked against the viewer's permissions; a forbidden or unknown value falls back
 * to the viewer's default scope instead of revealing anything.
 */
export async function resolveScope(session: DashboardSession, requestedGuildId?: string): Promise<Scope> {
  const ctx = await getAuthContext(session);
  const owner = isOwner(ctx);
  const allowedIds = accessibleGuildIds(ctx);
  const names = await getDb().guild.findMany({ where: { id: { in: allowedIds } }, select: { id: true, name: true }, orderBy: { name: 'asc' } });

  if (requestedGuildId && authorizeGuildAccess(ctx, requestedGuildId).allowed) {
    const guild = names.find((n) => n.id === requestedGuildId) ?? null;
    return { guildIds: [requestedGuildId], guild, options: names, isOwner: owner };
  }
  return { guildIds: owner ? null : allowedIds, guild: null, options: names, isOwner: owner };
}
