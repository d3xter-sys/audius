import { pingEmbed } from '../../ui/embeds.js';
import type { Command } from '../types.js';

export const pingCommand: Command = {
  name: 'ping',
  category: 'General',
  description: 'Show response time, Discord API latency and uptime.',
  usage: '',
  async execute(ctx) {
    const responseMs = Math.max(0, Date.now() - ctx.message.createdTimestamp);
    const apiMs = ctx.services.client.ws.ping;
    await ctx.reply({
      embeds: [pingEmbed({ responseMs, apiMs, uptimeMs: Date.now() - ctx.services.startedAt })],
    });
  },
};
