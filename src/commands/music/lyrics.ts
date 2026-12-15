import { lyricsPagerRow } from '../../ui/components.js';
import { lyricsEmbed, syncedLyricsEmbed } from '../../ui/embeds.js';
import { paginateText } from '../../integrations/lyrics/paginate.js';
import { SyncedLyricsView } from '../../music/SyncedLyricsManager.js';
import { UserError } from '../../utils/errors.js';
import { requireGuild, requireSession } from '../helpers.js';
import type { Command, GuildCommandContext } from '../types.js';

async function sendStandardLyrics(ctx: GuildCommandContext, note?: string): Promise<void> {
  const session = requireSession(ctx);
  const track = session.current;
  if (!track) throw new UserError('Nothing is playing right now.', 'NOT_PLAYING');

  await ctx.channel.sendTyping().catch(() => undefined);
  const { result, plain } = await ctx.services.lyrics.forTrack(track);
  const pages = paginateText(plain);
  const stored = { title: result.title, artist: result.artist, pages, ...(note ? { note } : {}) };
  const id = ctx.services.lyricsPages.put(stored);
  await ctx.reply({
    embeds: [
      lyricsEmbed({
        title: result.title,
        artist: result.artist,
        text: pages[0] ?? '',
        page: 0,
        pages: pages.length,
        ...(note ? { note } : {}),
      }),
    ],
    components: pages.length > 1 ? [lyricsPagerRow(id, 0, pages.length)] : [],
  });
}

export const lyricsCommand: Command = {
  name: 'lyrics',
  aliases: ['ly'],
  category: 'Music',
  description: 'Show the lyrics of the current track.',
  usage: '',
  guildOnly: true,
  async execute(raw) {
    await sendStandardLyrics(requireGuild(raw));
  },
};

export const syncedLyricsCommand: Command = {
  name: 'syncedlyrics',
  aliases: ['sl', 'synclyrics'],
  category: 'Music',
  description: 'Show timestamped lyrics that follow the song. Falls back to normal lyrics when unavailable.',
  usage: '',
  guildOnly: true,
  async execute(raw) {
    const ctx = requireGuild(raw);
    const session = requireSession(ctx);
    const track = session.current;
    if (!track) throw new UserError('Nothing is playing right now.', 'NOT_PLAYING');

    await ctx.channel.sendTyping().catch(() => undefined);
    const { result } = await ctx.services.lyrics.forTrack(track);

    if (!result.synced || result.synced.length === 0) {
      await sendStandardLyrics(ctx, 'No timestamps available');
      return;
    }
    if (session.current?.id !== track.id) {
      throw new UserError('The track changed while I was fetching lyrics. Try again.', 'TRACK_CHANGED');
    }

    const message = await ctx.reply({
      embeds: [syncedLyricsEmbed({ title: result.title, artist: result.artist, text: 'Loading lyrics…' })],
    });
    const manager = ctx.services.synced;
    const guildId = ctx.guild.id;
    const view: SyncedLyricsView = new SyncedLyricsView({
      message,
      session,
      trackId: track.id,
      lines: result.synced,
      title: result.title,
      artist: result.artist,
      onStop: () => manager.forget(guildId, view),
    });
    await manager.begin(guildId, view);
  },
};
