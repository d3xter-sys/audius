import { MessageFlags, type ButtonInteraction, type Interaction } from 'discord.js';
import type { Services } from '../commands/types.js';
import { childLogger } from '../logging/logger.js';
import { assertCanControl } from '../music/access.js';
import type { GuildSession } from '../music/session/GuildSession.js';
import { disabledPlayerRow, lyricsPagerRow, queuePagerRow } from '../ui/components.js';
import { parseCustomId, type PlayerAction } from '../ui/customIds.js';
import { errorEmbed, lyricsEmbed, queueEmbed } from '../ui/embeds.js';
import { paginateText } from '../integrations/lyrics/paginate.js';
import { errorMessage, isDiscordGoneError, isUserError } from '../utils/errors.js';
import { CooldownGate } from '../utils/mutex.js';

const log = childLogger('interactions');

/** Window in which a repeated press of the same control is ignored (double-clicks). */
const REPEAT_WINDOW_MS = 600;

/**
 * Handles AUDIUS message-component interactions (player buttons, queue and lyrics pagers).
 * Everything else is ignored: the bot has no slash commands or other application commands.
 */
export class InteractionHandler {
  private readonly gate = new CooldownGate();

  constructor(private readonly services: Services) {}

  async handle(interaction: Interaction): Promise<void> {
    if (!interaction.isButton()) return;
    const parsed = parseCustomId(interaction.customId);
    if (!parsed) return;

    try {
      if (!interaction.inGuild()) return;
      switch (parsed.scope) {
        case 'player':
          await this.handlePlayer(interaction, parsed.sessionId, parsed.action);
          break;
        case 'queue':
          await this.handleQueuePage(interaction, parsed.sessionId, parsed.page);
          break;
        case 'lyrics':
          await this.handleLyricsPage(interaction, parsed.lyricsId, parsed.page);
          break;
      }
    } catch (error) {
      if (isDiscordGoneError(error)) return; // expired interaction or deleted message
      log.error({ customId: interaction.customId, err: errorMessage(error) }, 'Interaction failed');
      await this.safeNotify(interaction, 'Something went wrong. Please try again.');
    }
  }

  private async handlePlayer(interaction: ButtonInteraction<'cached' | 'raw'>, sessionId: string, action: PlayerAction): Promise<void> {
    const guildId = interaction.guildId as string;
    const session = this.services.music.sessions.get(guildId);

    // An old message must never control a newer session.
    if (!session || session.shortId !== sessionId) {
      await interaction.update({ components: [disabledPlayerRow(sessionId)] }).catch(() => undefined);
      await interaction
        .followUp({
          flags: MessageFlags.Ephemeral,
          embeds: [errorEmbed('This player is no longer active. Use the newest player message, or start playback again.')],
        })
        .catch(() => undefined);
      return;
    }

    // Lyrics are read-only, so anyone can open them, in or out of the voice channel.
    if (action === 'lyrics') {
      await this.showLyrics(interaction, session);
      return;
    }

    const userVoiceChannel = interaction.guild?.voiceStates.cache.get(interaction.user.id)?.channelId ?? null;
    try {
      assertCanControl(session, userVoiceChannel);
    } catch (error) {
      if (isUserError(error)) {
        await interaction.reply({ flags: MessageFlags.Ephemeral, embeds: [errorEmbed(error.message)] });
        return;
      }
      throw error;
    }

    await interaction.deferUpdate();
    if (!this.gate.tryAcquire(`${guildId}:${action}`, REPEAT_WINDOW_MS)) return;

    try {
      await this.runAction(session, action);
    } catch (error) {
      if (isUserError(error)) {
        await interaction.followUp({ flags: MessageFlags.Ephemeral, embeds: [errorEmbed(error.message)] }).catch(() => undefined);
        return;
      }
      throw error;
    }
  }

  private async runAction(session: GuildSession, action: PlayerAction): Promise<void> {
    switch (action) {
      case 'previous':
        await session.previous();
        return;
      case 'pause':
        await session.pause();
        return;
      case 'resume':
        await session.resume();
        return;
      case 'skip':
        await session.skip();
        return;
      case 'stop':
        await session.stop('stopped');
        return;
      case 'lyrics':
        return; // handled before runAction
    }
  }

  /** Shows the lyrics of the current track to the person who pressed the button only. */
  private async showLyrics(interaction: ButtonInteraction<'cached' | 'raw'>, session: GuildSession): Promise<void> {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const track = session.current;
    if (!track) {
      await interaction.editReply({ embeds: [errorEmbed('Nothing is playing right now.')] });
      return;
    }
    try {
      const { result, plain } = await this.services.lyrics.forTrack(track);
      const pages = paginateText(plain);
      const id = this.services.lyricsPages.put({ title: result.title, artist: result.artist, pages });
      await interaction.editReply({
        embeds: [lyricsEmbed({ title: result.title, artist: result.artist, text: pages[0] ?? '', page: 0, pages: pages.length })],
        components: pages.length > 1 ? [lyricsPagerRow(id, 0, pages.length)] : [],
      });
    } catch (error) {
      const message = isUserError(error) ? error.message : "I couldn't fetch the lyrics right now.";
      await interaction.editReply({ embeds: [errorEmbed(message)] }).catch(() => undefined);
    }
  }

  private async handleQueuePage(interaction: ButtonInteraction<'cached' | 'raw'>, sessionId: string, page: number): Promise<void> {
    const session = this.services.music.sessions.get(interaction.guildId as string);
    if (!session || session.shortId !== sessionId) {
      await interaction.reply({
        flags: MessageFlags.Ephemeral,
        embeds: [errorEmbed(`This queue view has expired. Run \`${this.services.config.prefix}queue\` again.`)],
      });
      return;
    }
    const view = queueEmbed(
      { current: session.current, positionMs: session.getPositionMs(), upcoming: session.upcoming, loop: session.loopMode },
      page,
    );
    await interaction.update({
      embeds: [view.embed],
      components: view.pages > 1 ? [queuePagerRow(session.shortId, view.page, view.pages)] : [],
    });
  }

  private async handleLyricsPage(interaction: ButtonInteraction<'cached' | 'raw'>, lyricsId: string, page: number): Promise<void> {
    const stored = this.services.lyricsPages.get(lyricsId);
    if (!stored) {
      await interaction.reply({
        flags: MessageFlags.Ephemeral,
        embeds: [errorEmbed(`These lyrics have expired. Run \`${this.services.config.prefix}lyrics\` again.`)],
      });
      return;
    }
    const safePage = Math.min(Math.max(0, page), stored.pages.length - 1);
    await interaction.update({
      embeds: [
        lyricsEmbed({
          title: stored.title,
          artist: stored.artist,
          text: stored.pages[safePage] ?? '',
          page: safePage,
          pages: stored.pages.length,
          ...(stored.note ? { note: stored.note } : {}),
        }),
      ],
      components: [lyricsPagerRow(lyricsId, safePage, stored.pages.length)],
    });
  }

  private async safeNotify(interaction: ButtonInteraction<'cached' | 'raw'> | Interaction, text: string): Promise<void> {
    if (!interaction.isButton()) return;
    try {
      const payload = { flags: MessageFlags.Ephemeral, embeds: [errorEmbed(text)] } as const;
      if (interaction.deferred || interaction.replied) await interaction.followUp(payload);
      else await interaction.reply(payload);
    } catch {
      // interaction expired; nothing more to do
    }
  }
}
