import { escapeMarkdown } from 'discord.js';
import { noticeEmbed } from '../../ui/embeds.js';
import { UserError } from '../../utils/errors.js';
import { parsePositiveInt } from '../parser.js';
import { requireControl, requireGuild } from '../helpers.js';
import type { Command } from '../types.js';

const md = escapeMarkdown;

export const pauseCommand: Command = {
  name: 'pause',
  category: 'Music',
  description: 'Pause the current track.',
  usage: '',
  guildOnly: true,
  async execute(raw) {
    const ctx = requireGuild(raw);
    const session = requireControl(ctx);
    await session.pause();
    await ctx.reply({ embeds: [noticeEmbed(`Paused. Use \`${ctx.prefix}resume\` to continue.`)] });
  },
};

export const resumeCommand: Command = {
  name: 'resume',
  aliases: ['unpause'],
  category: 'Music',
  description: 'Resume playback.',
  usage: '',
  guildOnly: true,
  async execute(raw) {
    const ctx = requireGuild(raw);
    const session = requireControl(ctx);
    await session.resume();
    await ctx.reply({ embeds: [noticeEmbed('Resumed.')] });
  },
};

export const skipCommand: Command = {
  name: 'skip',
  aliases: ['next', 's'],
  category: 'Music',
  description: 'Skip to the next track.',
  usage: '',
  guildOnly: true,
  async execute(raw) {
    const ctx = requireGuild(raw);
    const session = requireControl(ctx);
    const skipped = session.current;
    const next = await session.skip();
    const name = skipped ? `**${md(skipped.title)}**` : 'the track';
    await ctx.reply({
      embeds: [noticeEmbed(next ? `Skipped ${name}.` : `Skipped ${name}. That was the last track in the queue.`)],
    });
  },
};

export const previousCommand: Command = {
  name: 'previous',
  aliases: ['back', 'prev'],
  category: 'Music',
  description: 'Go back to the previous track.',
  usage: '',
  guildOnly: true,
  async execute(raw) {
    const ctx = requireGuild(raw);
    const session = requireControl(ctx);
    const track = await session.previous();
    await ctx.reply({ embeds: [noticeEmbed(`Back to **${md(track.title)}**.`)] });
  },
};

export const skipToCommand: Command = {
  name: 'skipto',
  aliases: ['jump'],
  category: 'Music',
  description: 'Jump to a position in the queue.',
  usage: '<position>',
  examples: ['skipto 3'],
  guildOnly: true,
  async execute(raw) {
    const ctx = requireGuild(raw);
    const session = requireControl(ctx);
    const position = parsePositiveInt(ctx.args[0]);
    if (position === null || ctx.args.length !== 1) {
      throw new UserError(`Usage: \`${ctx.prefix}skipto <position>\`. Use \`${ctx.prefix}queue\` to see positions.`, 'USAGE');
    }
    const track = await session.skipTo(position);
    await ctx.reply({ embeds: [noticeEmbed(`Skipped to **${md(track.title)}**.`)] });
  },
};

export const stopCommand: Command = {
  name: 'stop',
  aliases: ['leave', 'disconnect'],
  category: 'Music',
  description: 'Stop playback, clear the queue and leave the voice channel.',
  usage: '',
  guildOnly: true,
  async execute(raw) {
    const ctx = requireGuild(raw);
    const session = requireControl(ctx);
    await session.stop('stopped');
    await ctx.reply({ embeds: [noticeEmbed('Stopped playback and cleared the queue.')] });
  },
};
