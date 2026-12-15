import type { GuildSession } from '../music/session/GuildSession.js';
import { assertCanControl } from '../music/access.js';
import { UserError } from '../utils/errors.js';
import type { CommandContext, GuildCommandContext } from './types.js';

/** Narrows a context to a guild context or throws a friendly error (used in DMs). */
export function requireGuild(ctx: CommandContext): GuildCommandContext {
  const { message } = ctx;
  if (!message.inGuild() || !message.member) {
    throw new UserError('This command only works inside a server.', 'GUILD_ONLY');
  }
  const channel = message.channel;
  if (!channel.isTextBased() || channel.isDMBased()) {
    throw new UserError('This command only works in a server text channel.', 'GUILD_ONLY');
  }
  return Object.assign(ctx, { guild: message.guild, member: message.member, channel }) as GuildCommandContext;
}

/** Returns the guild's session if the user is allowed to control it. */
export function requireControl(ctx: GuildCommandContext): GuildSession {
  const session = ctx.services.music.sessions.get(ctx.guild.id);
  assertCanControl(session, ctx.member.voice.channelId);
  return session as GuildSession;
}

/** Returns the guild's session (for read-only commands) or throws. */
export function requireSession(ctx: GuildCommandContext): GuildSession {
  const session = ctx.services.music.sessions.get(ctx.guild.id);
  if (!session) throw new UserError('Nothing is playing in this server.', 'NO_SESSION');
  return session;
}

