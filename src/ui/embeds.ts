import { EmbedBuilder, escapeMarkdown } from 'discord.js';
import type { LoopMode, QueueTrack } from '../music/types.js';
import { formatDuration, formatLongDuration, formatUptime, pluralize, progressBar, truncate } from '../utils/format.js';
import { COLORS, SEP, footerWith } from './theme.js';

export function base(color: number = COLORS.neutral): EmbedBuilder {
  return new EmbedBuilder().setColor(color);
}

const md = (text: string): string => escapeMarkdown(text);

export function noticeEmbed(description: string, title?: string): EmbedBuilder {
  const embed = base().setDescription(truncate(description, 4000));
  if (title) embed.setTitle(title);
  return embed;
}

export function errorEmbed(message: string): EmbedBuilder {
  return base(COLORS.alert).setDescription(truncate(message, 4000));
}

export function trackLink(track: QueueTrack, max = 60): string {
  const title = md(truncate(track.title, max));
  return track.uri ? `[${title}](${track.uri})` : title;
}

export function loopLabel(mode: LoopMode): string {
  return mode === 'off' ? 'Off' : mode === 'track' ? 'Track' : 'Queue';
}

// ---- Now Playing ------------------------------------------------------------------------

export interface NowPlayingView {
  state: 'playing' | 'paused' | 'finished' | 'stopped';
  track: QueueTrack | null;
  positionMs: number;
  volume: number;
  loop: LoopMode;
  upcoming: readonly QueueTrack[];
  /** Shown when state is finished/stopped. */
  endedText?: string;
  /** The last track that played, for the finished/stopped state. */
  lastTrack?: QueueTrack | null;
}

export function nowPlayingEmbed(view: NowPlayingView): EmbedBuilder {
  if (view.state === 'finished' || view.state === 'stopped') {
    const embed = base(COLORS.paused).setAuthor({ name: view.state === 'finished' ? 'Queue finished' : 'Stopped' });
    const last = view.lastTrack;
    embed.setDescription(
      last
        ? `${view.endedText ?? 'Playback ended.'}\n\nLast played: ${trackLink(last)} by ${md(last.artist)}`
        : (view.endedText ?? 'Playback ended.'),
    );
    return embed;
  }

  const track = view.track as QueueTrack;
  const paused = view.state === 'paused';
  const embed = base(paused ? COLORS.paused : COLORS.accent)
    .setAuthor({ name: paused ? 'Paused' : 'Now playing' })
    .setTitle(truncate(track.title, 250));
  if (track.uri) embed.setURL(track.uri);
  if (track.artworkUrl) embed.setThumbnail(track.artworkUrl);

  const timeline = track.isStream
    ? 'Live stream'
    : `\`${formatDuration(view.positionMs)}\`  ${progressBar(view.positionMs, track.durationMs)}  \`${formatDuration(track.durationMs)}\``;
  embed.setDescription(`${md(track.artist)}\n${timeline}`);

  // One quiet footer line: who asked, plus only the settings that differ from the defaults.
  const details = [`Requested by ${truncate(track.requester.name, 24)}`];
  if (view.volume !== 100) details.push(`Vol ${view.volume}%`);
  if (view.loop !== 'off') details.push(`Loop ${loopLabel(view.loop).toLowerCase()}`);
  const next = view.upcoming[0];
  if (next) details.push(`Next: ${truncate(next.title, 40)}`);
  embed.setFooter({ text: details.join(SEP) });
  return embed;
}

// ---- Queue ------------------------------------------------------------------------------

export const QUEUE_PAGE_SIZE = 10;

export function queuePageCount(upcomingCount: number): number {
  return Math.max(1, Math.ceil(upcomingCount / QUEUE_PAGE_SIZE));
}

export interface QueueView {
  current: QueueTrack | null;
  positionMs: number;
  upcoming: readonly QueueTrack[];
  loop: LoopMode;
}

export function queueEmbed(view: QueueView, page: number): { embed: EmbedBuilder; page: number; pages: number } {
  const pages = queuePageCount(view.upcoming.length);
  const safePage = Math.min(Math.max(0, page), pages - 1);
  const embed = base().setAuthor({ name: 'Queue' });

  const sections: string[] = [];
  if (view.current) {
    const c = view.current;
    sections.push(
      `**Now playing**\n${trackLink(c)} by ${md(c.artist)}${SEP}\`${formatDuration(view.positionMs)} / ${formatDuration(c.durationMs)}\`${SEP}${md(truncate(c.requester.name, 24))}`,
    );
  } else {
    sections.push('**Now playing**\nNothing right now.');
  }

  if (view.upcoming.length === 0) {
    sections.push('**Up next**\nThe queue is empty. Add something with the play command.');
  } else {
    const start = safePage * QUEUE_PAGE_SIZE;
    const slice = view.upcoming.slice(start, start + QUEUE_PAGE_SIZE);
    const lines = slice.map(
      (t, i) =>
        `\`${String(start + i + 1).padStart(2, ' ')}.\` ${trackLink(t, 48)} by ${md(truncate(t.artist, 32))}${SEP}\`${formatDuration(t.durationMs)}\``,
    );
    sections.push(`**Up next**\n${lines.join('\n')}`);
  }
  embed.setDescription(truncate(sections.join('\n\n'), 4000));

  const totalMs = view.upcoming.reduce((sum, t) => sum + (t.isStream ? 0 : t.durationMs), 0);
  const parts = [`Page ${safePage + 1}/${pages}`, pluralize(view.upcoming.length, 'track')];
  if (view.upcoming.length > 0) parts.push(formatLongDuration(totalMs));
  if (view.loop !== 'off') parts.push(`Loop: ${loopLabel(view.loop)}`);
  embed.setFooter({ text: footerWith(parts.join(SEP)) });
  return { embed, page: safePage, pages };
}

// ---- Lyrics -----------------------------------------------------------------------------

export function lyricsEmbed(args: {
  title: string;
  artist: string;
  text: string;
  page: number;
  pages: number;
  note?: string;
}): EmbedBuilder {
  const embed = base()
    .setAuthor({ name: 'Lyrics' })
    .setTitle(truncate(args.title, 250))
    .setDescription(args.text.length > 0 ? truncate(args.text, 4000) : '—');
  const footer = [args.artist, args.pages > 1 ? `Page ${args.page + 1}/${args.pages}` : null, 'via LRCLIB']
    .filter(Boolean)
    .join(SEP);
  embed.setFooter({ text: footerWith(args.note ? `${args.note}${SEP}${footer}` : footer) });
  return embed;
}

export function syncedLyricsEmbed(args: {
  title: string;
  artist: string;
  text: string;
  status?: string;
}): EmbedBuilder {
  return base()
    .setAuthor({ name: 'Synced lyrics' })
    .setTitle(truncate(args.title, 250))
    .setDescription(args.text.length > 0 ? truncate(args.text, 4000) : '—')
    .setFooter({ text: footerWith([args.artist, args.status ?? 'via LRCLIB'].join(SEP)) });
}

// ---- General ----------------------------------------------------------------------------

export function pingEmbed(args: { responseMs: number; apiMs: number; uptimeMs: number }): EmbedBuilder {
  return base()
    .setAuthor({ name: 'Status' })
    .addFields(
      { name: 'Response', value: `${Math.round(args.responseMs)} ms`, inline: true },
      { name: 'Discord API', value: args.apiMs >= 0 ? `${Math.round(args.apiMs)} ms` : 'n/a', inline: true },
      { name: 'Uptime', value: formatUptime(args.uptimeMs), inline: true },
    );
}

export function thoughtEmbed(quote: { text: string; author: string }): EmbedBuilder {
  return base().setAuthor({ name: 'Thought of the day' }).setDescription(`“${quote.text}”\n\n— ${quote.author}`);
}
