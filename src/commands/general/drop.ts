import { AttachmentBuilder, PermissionFlagsBits } from 'discord.js';
import { UserError } from '../../utils/errors.js';
import type { Command } from '../types.js';

export const dropCommand: Command = {
  name: 'drop',
  category: 'General',
  description: 'Send a random picture from the collection.',
  usage: '',
  async execute(ctx) {
    const { message } = ctx;
    if (message.inGuild()) {
      const me = message.guild.members.me;
      const perms = me ? message.channel.permissionsFor(me) : null;
      if (perms && !perms.has(PermissionFlagsBits.AttachFiles)) {
        throw new UserError('I need the **Attach Files** permission in this channel to send pictures.', 'NO_ATTACH_FILES');
      }
    }

    const pick = await ctx.services.drops.next();
    if (!pick) throw new UserError('There are no pictures to drop yet.', 'NO_DROPS');

    // A generic file name keeps the real file names private.
    const file = new AttachmentBuilder(pick.path, { name: `drop${pick.extension}` });
    await ctx.reply({ files: [file] });
  },
};
