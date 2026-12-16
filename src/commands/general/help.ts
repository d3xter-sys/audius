import type { EmbedBuilder } from 'discord.js';
import { base, noticeEmbed } from '../../ui/embeds.js';
import { truncate } from '../../utils/format.js';
import type { Command, CommandContext } from '../types.js';

/** Three-to-six word summaries for the overview. `!help <command>` shows the full description. */
const SUMMARY: Record<string, string> = {
  play: 'Play a song or link',
  pause: 'Pause the music',
  resume: 'Resume the music',
  skip: 'Skip to the next song',
  previous: 'Go back one song',
  skipto: 'Jump to a queue position',
  stop: 'Stop and leave voice',
  volume: 'Show or set volume',
  lyrics: 'Show the song lyrics',
  syncedlyrics: 'Lyrics that follow the song',
  queue: 'Show the queue',
  loop: 'Repeat track or queue',
  shuffle: 'Shuffle the queue',
  remove: 'Remove a queued song',
  clear: 'Clear the queue',
  nowplaying: 'Show the current song',
  ping: 'Check bot latency',
  totd: 'Random thought of the day',
  drop: 'Send a random picture',
  help: 'Show this list',
};

function firstSentence(text: string): string {
  const idx = text.search(/[.!?](\s|$)/);
  return idx === -1 ? text : text.slice(0, idx + 1);
}

function usageLine(prefix: string, command: Command): string {
  return `${prefix}${command.name}${command.usage ? ` ${command.usage}` : ''}`;
}

export function overviewEmbed(ctx: CommandContext): EmbedBuilder {
  const { registry } = ctx.services;
  const lines = registry.list().map((c) => {
    const first = c.aliases?.[0];
    const names = `\`${ctx.prefix}${c.name}\`${first ? ` \`${ctx.prefix}${first}\`` : ''}`;
    return `${names}  ${SUMMARY[c.name] ?? truncate(firstSentence(c.description), 40)}`;
  });
  return base().setAuthor({ name: 'Commands' }).setDescription(`${lines.join('\n')}\n\nDetails: \`${ctx.prefix}help <command>\``);
}

export const helpCommand: Command = {
  name: 'help',
  aliases: ['h', 'commands'],
  category: 'General',
  description: 'Show all commands, or details about one command.',
  usage: '[command]',
  examples: ['help', 'help play'],
  async execute(ctx) {
    const wanted = ctx.args[0]?.toLowerCase().replace(ctx.prefix, '');
    if (!wanted) {
      await ctx.reply({ embeds: [overviewEmbed(ctx)] });
      return;
    }
    const command = ctx.services.registry.find(wanted);
    if (!command) {
      await ctx.reply({
        embeds: [noticeEmbed(`There is no command called \`${wanted}\`. Use \`${ctx.prefix}help\` to see all commands.`)],
      });
      return;
    }
    const embed = base()
      .setAuthor({ name: `${ctx.prefix}${command.name}` })
      .setDescription(command.description)
      .addFields({ name: 'Usage', value: `\`${usageLine(ctx.prefix, command)}\`` });
    if (command.aliases && command.aliases.length > 0) {
      embed.addFields({ name: 'Aliases', value: command.aliases.map((a) => `\`${ctx.prefix}${a}\``).join(', ') });
    }
    if (command.examples && command.examples.length > 0) {
      embed.addFields({ name: 'Examples', value: command.examples.map((e) => `\`${ctx.prefix}${e}\``).join('\n') });
    }
    await ctx.reply({ embeds: [embed] });
  },
};
