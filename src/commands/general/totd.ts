import { thoughtEmbed } from '../../ui/embeds.js';
import type { Command } from '../types.js';

export const totdCommand: Command = {
  name: 'totd',
  aliases: ['thought'],
  category: 'General',
  description: 'Show a random thought of the day.',
  usage: '',
  async execute(ctx) {
    await ctx.reply({ embeds: [thoughtEmbed(ctx.services.thoughts.next())] });
  },
};
