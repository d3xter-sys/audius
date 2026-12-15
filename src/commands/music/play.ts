import { escapeMarkdown } from 'discord.js';
import { base, noticeEmbed, trackLink } from '../../ui/embeds.js';
import { SEP } from '../../ui/theme.js';
import { formatDuration, formatLongDuration, pluralize } from '../../utils/format.js';
import { requireGuild } from '../helpers.js';
import type { Command } from '../types.js';

export const playCommand: Command = {
  name: 'play',
  aliases: ['p'],
  category: 'Music',
  description: 'Play a song, or add it to the queue. Accepts a song name, a YouTube link, or a Spotify track, album or playlist link.',
  usage: '<song name or URL>',
  examples: ['play blinding lights', 'play https://youtu.be/dQw4w9WgXcQ', 'p https://open.spotify.com/album/...'],
  guildOnly: true,
  async execute(raw) {
    const ctx = requireGuild(raw);
    const query = ctx.rawArgs;
    if (query.length === 0) {
      await ctx.reply({
        embeds: [noticeEmbed(`Tell me what to play: \`${ctx.prefix}play <song name or URL>\``)],
      });
      return;
    }

    await ctx.channel.sendTyping().catch(() => undefined);
    const { session, resolved, enqueue } = await ctx.services.music.play({
      guild: ctx.guild,
      member: ctx.member,
      textChannel: ctx.channel,
      query,
    });
    void session;

    const lines: string[] = [];
    if (resolved.collection) {
      const total = resolved.tracks.reduce((sum, t) => sum + (t.isStream ? 0 : t.durationMs), 0);
      lines.push(
        `Added ${pluralize(enqueue.added, 'track')} from **${escapeMarkdown(resolved.collection.name)}**${SEP}${formatLongDuration(total)}`,
      );
      if (enqueue.dropped > 0) lines.push(`${pluralize(enqueue.dropped, 'track')} did not fit in the queue.`);
    } else if (!enqueue.startedPlaying) {
      const t = resolved.tracks[0];
      if (t) {
        // "Added to queue" with the song and artist, and a quiet footer: "Up next" or "#3 in queue".
        const embed = base()
          .setAuthor({ name: 'Added to queue' })
          .setDescription([trackLink(t), escapeMarkdown(t.artist), ...(resolved.notice ? [`\n${resolved.notice}`] : [])].join('\n'))
          .setFooter({ text: enqueue.position <= 1 ? 'Up next' : `#${enqueue.position} in queue` });
        await ctx.reply({ embeds: [embed] });
        return;
      }
    }
    if (resolved.notice) lines.push(resolved.notice);
    if (lines.length > 0) await ctx.reply({ embeds: [noticeEmbed(lines.join('\n'))] });
  },
};
