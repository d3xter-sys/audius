/**
 * Pure authorisation rules. Everything that decides "may this user see that server's data?"
 * lives here so it can be unit-tested without a database or Discord.
 */
export interface SessionGuild {
  id: string;
  name: string;
  icon: string | null;
  /** Discord permission bit field as a decimal string. */
  permissions: string;
  owner?: boolean;
}

export interface AuthContext {
  userId: string;
  guilds: readonly SessionGuild[];
  ownerIds: ReadonlySet<string>;
  /** IDs of guilds the bot is currently a member of. */
  botGuildIds: ReadonlySet<string>;
}

const ADMINISTRATOR = 0x8n;
const MANAGE_GUILD = 0x20n;

export function canManageGuild(guild: Pick<SessionGuild, 'permissions' | 'owner'>): boolean {
  if (guild.owner) return true;
  try {
    const bits = BigInt(guild.permissions);
    return (bits & ADMINISTRATOR) !== 0n || (bits & MANAGE_GUILD) !== 0n;
  } catch {
    return false;
  }
}

export function isOwner(ctx: Pick<AuthContext, 'userId' | 'ownerIds'>): boolean {
  return ctx.ownerIds.has(ctx.userId);
}

export type GuildAccess = { allowed: true; via: 'owner' | 'guild-admin' } | { allowed: false; reason: 'not-found' | 'forbidden' };

/**
 * A user may view a server's analytics when they are a dashboard owner, or are a member of that
 * server with Administrator or Manage Server permission and the bot is in it.
 * Unknown servers and servers the user cannot see produce the same "not-found" result, so
 * guessing IDs reveals nothing.
 */
export function authorizeGuildAccess(ctx: AuthContext, guildId: string): GuildAccess {
  if (!/^\d{15,25}$/.test(guildId)) return { allowed: false, reason: 'not-found' };
  if (isOwner(ctx)) return ctx.botGuildIds.has(guildId) ? { allowed: true, via: 'owner' } : { allowed: false, reason: 'not-found' };
  const membership = ctx.guilds.find((g) => g.id === guildId);
  if (!membership || !ctx.botGuildIds.has(guildId)) return { allowed: false, reason: 'not-found' };
  return canManageGuild(membership) ? { allowed: true, via: 'guild-admin' } : { allowed: false, reason: 'not-found' };
}

/** Guilds the user may view, restricted to those the bot is in. Owners see every bot guild. */
export function accessibleGuildIds(ctx: AuthContext): string[] {
  if (isOwner(ctx)) return [...ctx.botGuildIds];
  return ctx.guilds.filter((g) => ctx.botGuildIds.has(g.id) && canManageGuild(g)).map((g) => g.id);
}
