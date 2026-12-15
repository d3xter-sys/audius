import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { lyricsId, playerId, queueId } from './customIds.js';

export interface PlayerControlState {
  sessionId: string;
  hasTrack: boolean;
  paused: boolean;
  canPrevious: boolean;
}

/**
 * Icon-only player controls: previous, pause/resume, skip, lyrics.
 * Controls that make no sense in the current state are disabled.
 */
export function playerRow(state: PlayerControlState): ActionRowBuilder<ButtonBuilder> {
  const { sessionId, hasTrack, paused, canPrevious } = state;
  const button = (action: 'previous' | 'pause' | 'resume' | 'skip' | 'lyrics', emoji: string, disabled: boolean) =>
    new ButtonBuilder()
      .setCustomId(playerId(sessionId, action))
      .setEmoji(emoji)
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disabled);
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    button('previous', '⏮️', !canPrevious),
    paused ? button('resume', '▶️', !hasTrack) : button('pause', '⏸️', !hasTrack),
    button('skip', '⏭️', !hasTrack),
    button('lyrics', '🎵', !hasTrack),
  );
}

/** Controls for a message whose session is gone: everything disabled. */
export function disabledPlayerRow(sessionId: string): ActionRowBuilder<ButtonBuilder> {
  return playerRow({ sessionId, hasTrack: false, paused: false, canPrevious: false });
}

function pagerRow(
  idFor: (page: number) => string,
  page: number,
  pages: number,
): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(idFor(Math.max(0, page - 1)))
      .setLabel('Previous')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(page <= 0),
    new ButtonBuilder()
      .setCustomId(`audius:noop:${page}:x`)
      .setLabel(`${page + 1} / ${pages}`)
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(true),
    new ButtonBuilder()
      .setCustomId(idFor(Math.min(pages - 1, page + 1)))
      .setLabel('Next')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(page >= pages - 1),
  );
}

export const queuePagerRow = (sessionId: string, page: number, pages: number) =>
  pagerRow((p) => queueId(sessionId, p), page, pages);

export const lyricsPagerRow = (id: string, page: number, pages: number) =>
  pagerRow((p) => lyricsId(id, p), page, pages);
