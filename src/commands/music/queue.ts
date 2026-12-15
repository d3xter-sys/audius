import { escapeMarkdown } from 'discord.js';
import type { LoopMode } from '../../music/types.js';
import { queuePagerRow } from '../../ui/components.js';
import { loopLabel, noticeEmbed, queueEmbed } from '../../ui/embeds.js';
import { UserError } from '../../utils/errors.js';
import { parsePositiveInt } from '../parser.js';
import { requireControl, requireGuild } from '../helpers.js';
import type { Command } from '../types.js';

const md = escapeMarkdown;

export const queueCommand: Command = {
  name: 'queue',
  aliases: ['q'],
  category: 'Music',
  description: 'Show the current track and upcoming tracks.',
  usage: '[page]',
  examples: ['queue', 'queue 2'],
  guildOnly: true,
  async execute(raw) {
    const ctx = requireGuild(raw);
    const session = ctx.services.music.sessions.get(ctx.guild.id);
    if (!session) {
      await ctx.reply({ embeds: [noticeEmbed(`The queue is empty. Start with \`${ctx.prefix}play <song name or URL>\`.`)] });
      return;
    }
    let requested = 1;
    if (ctx.args[0] !== undefined) {
      const n = parsePositiveInt(ctx.args[0]);
      if (n === null) throw new UserError(`Usage: \`${ctx.prefix}queue [page]\``, 'USAGE');
      requested = n;
    }
    const { embed, page, pages } = queueEmbed(
      { current: session.current, positionMs: session.getPositionMs(), upcoming: session.upcoming, loop: session.loopMode },
      requested - 1,
    );
    await ctx.reply({
      embeds: [embed],
      components: pages > 1 ? [queuePagerRow(session.shortId, page, pages)] : [],
    });
  },
};

export const loopCommand: Command = {
  name: 'loop',
  aliases: ['repeat'],
  category: 'Music',
  description: 'Set the loop mode: off, track or queue. Without an argument it cycles through the modes.',
  usage: '[off|track|queue]',
  examples: ['loop', 'loop track', 'loop queue', 'loop off'],
  guildOnly: true,
  async execute(raw) {
    const ctx = requireGuild(raw);
    const session = requireControl(ctx);
    let mode: LoopMode;
    const arg = ctx.args[0]?.toLowerCase();
    if (arg === undefined) {
      mode = session.loopMode === 'off' ? 'track' : session.loopMode === 'track' ? 'queue' : 'off';
    } else if (['off', 'none', 'disable', 'disabled', 'no'].includes(arg)) {
      mode = 'off';
    } else if (['track', 'song', 'one', 'current', 'single'].includes(arg)) {
      mode = 'track';
    } else if (['queue', 'all', 'playlist'].includes(arg)) {
      mode = 'queue';
    } else {
      throw new UserError(`Unknown loop mode. Use \`${ctx.prefix}loop off\`, \`${ctx.prefix}loop track\` or \`${ctx.prefix}loop queue\`.`, 'USAGE');
    }
    await session.setLoop(mode);
    await ctx.reply({ embeds: [noticeEmbed(`Loop: **${loopLabel(mode)}**.`)] });
  },
};

export const shuffleCommand: Command = {
  name: 'shuffle',
  aliases: ['mix'],
  category: 'Music',
  description: 'Shuffle the upcoming tracks.',
  usage: '',
  guildOnly: true,
  async execute(raw) {
    const ctx = requireGuild(raw);
    const session = requireControl(ctx);
    const n = await session.shuffle();
    await ctx.reply({ embeds: [noticeEmbed(`Shuffled ${n} upcoming tracks.`)] });
  },
};

export const removeCommand: Command = {
  name: 'remove',
  aliases: ['rm'],
  category: 'Music',
  description: 'Remove a track from the queue by its position.',
  usage: '<position>',
  examples: ['remove 4'],
  guildOnly: true,
  async execute(raw) {
    const ctx = requireGuild(raw);
    const session = requireControl(ctx);
    const position = parsePositiveInt(ctx.args[0]);
    if (position === null || ctx.args.length !== 1) {
      throw new UserError(`Usage: \`${ctx.prefix}remove <position>\`. Use \`${ctx.prefix}queue\` to see positions.`, 'USAGE');
    }
    const removed = await session.remove(position);
    await ctx.reply({ embeds: [noticeEmbed(`Removed **${md(removed.title)}** from the queue.`)] });
  },
};

export const clearCommand: Command = {
  name: 'clear',
  aliases: ['clearqueue'],
  category: 'Music',
  description: 'Clear all upcoming tracks. The current track keeps playing.',
  usage: '',
  guildOnly: true,
  async execute(raw) {
    const ctx = requireGuild(raw);
    const session = requireControl(ctx);
    const n = await session.clearUpcoming();
    await ctx.reply({ embeds: [noticeEmbed(`Cleared ${n} ${n === 1 ? 'track' : 'tracks'} from the queue.`)] });
  },
};
