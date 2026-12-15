import { noticeEmbed } from '../../ui/embeds.js';
import { UserError } from '../../utils/errors.js';
import { requireControl, requireGuild } from '../helpers.js';
import type { Command } from '../types.js';

/** Accepts "50" or "50%" and returns an integer 1-100, or null when invalid. */
export function parseVolume(input: string | undefined): number | null {
  if (input === undefined) return null;
  const m = /^(\d{1,3})%?$/.exec(input);
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 1 && n <= 100 ? n : null;
}

export const volumeCommand: Command = {
  name: 'volume',
  aliases: ['vol'],
  category: 'Music',
  description: 'Show or set the playback volume (1-100). The setting is remembered for this server.',
  usage: '[1-100]',
  examples: ['volume', 'volume 60', 'vol 100'],
  guildOnly: true,
  async execute(raw) {
    const ctx = requireGuild(raw);
    const { music, settings } = ctx.services;
    const session = music.sessions.get(ctx.guild.id);

    if (ctx.args.length === 0) {
      const volume = session ? session.volume : (await settings.get(ctx.guild.id)).volume;
      await ctx.reply({ embeds: [noticeEmbed(`Volume is **${volume}%**.`)] });
      return;
    }

    const volume = parseVolume(ctx.args[0]);
    if (volume === null || ctx.args.length !== 1) {
      throw new UserError(`Volume must be a whole number from 1 to 100, for example \`${ctx.prefix}volume 60\`.`, 'USAGE');
    }

    if (session) {
      requireControl(ctx);
      await session.setVolume(volume);
    } else {
      settings.save({ id: ctx.guild.id, name: ctx.guild.name, iconHash: ctx.guild.icon }, { volume });
    }
    await ctx.reply({ embeds: [noticeEmbed(`Volume set to **${volume}%**.`)] });
  },
};
