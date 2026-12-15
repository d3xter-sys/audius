import { PermissionFlagsBits, type Client, type GuildTextBasedChannel } from 'discord.js';
import { childLogger } from '../logging/logger.js';
import type { GuildSessionView, QueueTrack, SessionEndReason } from '../music/types.js';
import { isDiscordGoneError } from '../utils/errors.js';
import { SerialQueue } from '../utils/mutex.js';
import { playerRow } from './components.js';
import { nowPlayingEmbed, type NowPlayingView } from './embeds.js';

const log = childLogger('presenter');

const PROGRESS_INTERVAL_MS = 10_000;

const END_TEXT: Record<SessionEndReason, string> = {
  stopped: 'Playback was stopped and the queue cleared.',
  idle: 'I left the voice channel after being idle.',
  alone: 'I left because everyone else left the voice channel.',
  disconnected: 'I was disconnected from the voice channel.',
  'node-lost': 'I lost the connection to the audio server, so playback stopped.',
  shutdown: 'AUDIUS is restarting. Start playback again in a moment.',
  error: 'Playback stopped because of repeated errors.',
};

interface Slot {
  channelId: string | null;
  messageId: string | null;
  timer: NodeJS.Timeout | null;
  ui: SerialQueue;
  lastTrack: QueueTrack | null;
  closed: boolean;
}

/**
 * Owns the "Now Playing" message per session. Each new track gets a fresh message at the bottom of
 * the channel (the previous one is removed); pause, volume, loop and progress edit it in place.
 * Updates are serialised per session so they cannot land out of order.
 */
export class PlayerPresenter {
  private readonly slots = new Map<string, Slot>();

  constructor(private readonly client: Client) {}

  private slot(session: GuildSessionView): Slot {
    let slot = this.slots.get(session.id);
    if (!slot) {
      slot = { channelId: null, messageId: null, timer: null, ui: new SerialQueue(), lastTrack: null, closed: false };
      this.slots.set(session.id, slot);
    }
    return slot;
  }

  /** A new track started: post a fresh player message and remove the previous one. */
  trackStarted(session: GuildSessionView): void {
    const slot = this.slot(session);
    slot.lastTrack = session.current;
    this.replace(session, slot);
    this.startTimer(session, slot);
  }

  /** Paused/volume/loop/queue changed: re-render in place. */
  refresh(session: GuildSessionView): void {
    const slot = this.slots.get(session.id);
    if (!slot || slot.closed || !slot.messageId || !session.current) return;
    this.upsert(session, slot, false);
  }

  queueFinished(session: GuildSessionView): void {
    const slot = this.slot(session);
    this.stopTimer(slot);
    this.finalize(session, slot, 'finished', 'The queue has finished. Add more with the play command.');
  }

  sessionEnded(session: GuildSessionView, reason: SessionEndReason): void {
    const slot = this.slots.get(session.id);
    if (!slot) return;
    this.stopTimer(slot);
    if (!slot.closed) this.finalize(session, slot, 'stopped', END_TEXT[reason]);
    slot.closed = true;
    // Keep the slot object until pending edits finish, then drop it.
    void slot.ui.push(async () => undefined).finally(() => this.slots.delete(session.id));
  }

  /** Posts a fresh player message at the bottom of `channelId`, removing the old one. */
  async resend(session: GuildSessionView, channelId: string): Promise<void> {
    const slot = this.slot(session);
    await slot.ui.push(async () => {
      const channel = await this.channel(channelId);
      if (!channel) return;
      if (slot.messageId && slot.channelId) {
        const old = await this.channel(slot.channelId);
        await old?.messages.delete(slot.messageId).catch(() => undefined);
      }
      slot.messageId = null;
      slot.channelId = channel.id;
      session.textChannelId = channel.id;
      await this.send(session, slot, channel);
    });
    this.startTimer(session, slot);
  }

  /** Resolves when all queued Discord edits have completed (used during shutdown). */
  async drain(): Promise<void> {
    await Promise.all([...this.slots.values()].map((s) => s.ui.push(async () => undefined)));
  }

  // ---- internals ----------------------------------------------------------------------

  private view(session: GuildSessionView): NowPlayingView {
    return {
      state: session.paused ? 'paused' : 'playing',
      track: session.current,
      positionMs: session.getPositionMs(),
      volume: session.volume,
      loop: session.loopMode,
      upcoming: session.upcoming,
    };
  }

  private payload(session: GuildSessionView) {
    return {
      embeds: [nowPlayingEmbed(this.view(session))],
      components: [
        playerRow({
          sessionId: session.shortId,
          hasTrack: session.current !== null,
          paused: session.paused,
          canPrevious: session.history.length > 0,
        }),
      ],
    };
  }

  /** Sends a new player message, then deletes the old one so the channel is not left with stale players. */
  private replace(session: GuildSessionView, slot: Slot): void {
    void slot.ui
      .push(async () => {
        if (slot.closed) return;
        const channel = await this.channel(session.textChannelId);
        if (!channel) return;
        const oldId = slot.messageId;
        const oldChannelId = slot.channelId;
        slot.messageId = null;
        await this.send(session, slot, channel);
        if (!slot.messageId) {
          // Sending failed; keep whatever was there so progress edits still have a target.
          slot.messageId = oldId;
          slot.channelId = oldChannelId;
          return;
        }
        if (oldId && oldChannelId) {
          const old = await this.channel(oldChannelId);
          await old?.messages.delete(oldId).catch(() => undefined);
        }
      })
      .catch((error: unknown) => log.warn({ err: error instanceof Error ? error.message : String(error) }, 'Player update failed'));
  }

  private upsert(session: GuildSessionView, slot: Slot, allowSend = true): void {
    void slot.ui
      .push(async () => {
        if (slot.closed) return;
        const channel = await this.channel(session.textChannelId);
        if (!channel) return;
        if (slot.messageId && slot.channelId === channel.id) {
          try {
            await channel.messages.edit(slot.messageId, this.payload(session));
            return;
          } catch (error) {
            if (!isDiscordGoneError(error)) {
              log.warn({ err: error instanceof Error ? error.message : String(error) }, 'Player edit failed');
              return;
            }
            slot.messageId = null; // deleted by someone: fall through and send a new one
          }
        }
        if (allowSend) {
          slot.channelId = channel.id;
          await this.send(session, slot, channel);
        }
      })
      .catch((error: unknown) => log.warn({ err: error instanceof Error ? error.message : String(error) }, 'Player update failed'));
  }

  private async send(session: GuildSessionView, slot: Slot, channel: GuildTextBasedChannel): Promise<void> {
    try {
      const message = await channel.send(this.payload(session));
      slot.messageId = message.id;
      slot.channelId = channel.id;
    } catch (error) {
      log.warn({ channelId: channel.id, err: error instanceof Error ? error.message : String(error) }, 'Could not send player message');
    }
  }

  private finalize(
    session: GuildSessionView,
    slot: Slot,
    state: 'finished' | 'stopped',
    text: string,
  ): void {
    void slot.ui
      .push(async () => {
        if (!slot.messageId || !slot.channelId) return;
        const channel = await this.channel(slot.channelId);
        if (!channel) return;
        const view: NowPlayingView = {
          state,
          track: null,
          positionMs: 0,
          volume: session.volume,
          loop: session.loopMode,
          upcoming: [],
          endedText: text,
          lastTrack: slot.lastTrack,
        };
        await channel.messages
          .edit(slot.messageId, { embeds: [nowPlayingEmbed(view)], components: [] })
          .catch((error: unknown) => {
            if (!isDiscordGoneError(error)) log.warn({ err: error instanceof Error ? error.message : String(error) }, 'Final player edit failed');
          });
      })
      .catch(() => undefined);
  }

  private startTimer(session: GuildSessionView, slot: Slot): void {
    this.stopTimer(slot);
    slot.timer = setInterval(() => {
      if (slot.closed || session.paused || !session.current) return;
      this.refresh(session);
    }, PROGRESS_INTERVAL_MS);
    slot.timer.unref();
  }

  private stopTimer(slot: Slot): void {
    if (slot.timer) clearInterval(slot.timer);
    slot.timer = null;
  }

  private async channel(id: string): Promise<GuildTextBasedChannel | null> {
    const cached = this.client.channels.cache.get(id);
    const channel = cached ?? (await this.client.channels.fetch(id).catch(() => null));
    if (!channel || !channel.isTextBased() || channel.isDMBased() || !channel.isSendable()) return null;
    const me = channel.guild.members.me;
    const perms = me ? channel.permissionsFor(me) : null;
    if (perms && !perms.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
      log.warn({ channelId: id }, 'Missing permission to post the player in this channel');
      return null;
    }
    return channel as GuildTextBasedChannel;
  }
}
