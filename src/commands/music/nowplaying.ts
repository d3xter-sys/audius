import { requireGuild, requireSession } from '../helpers.js';
import type { Command } from '../types.js';

export const nowPlayingCommand: Command = {
  name: 'nowplaying',
  aliases: ['np', 'current'],
  category: 'Music',
  description: 'Show the player for the current track (moves the player message to this channel).',
  usage: '',
  guildOnly: true,
  async execute(raw) {
    const ctx = requireGuild(raw);
    const session = requireSession(ctx);
    if (!session.current) {
      await ctx.reply({ content: 'Nothing is playing right now.' });
      return;
    }
    await ctx.services.presenter.resend(session, ctx.channel.id);
  },
};
