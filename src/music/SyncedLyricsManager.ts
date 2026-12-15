import type { Message } from 'discord.js';
import { findCurrentLineIndex, renderSyncedWindow, type LrcLine } from '../integrations/lyrics/lrc.js';
import { childLogger } from '../logging/logger.js';
import { syncedLyricsEmbed } from '../ui/embeds.js';
import { isDiscordGoneError } from '../utils/errors.js';
import type { GuildSessionView } from './types.js';

const log = childLogger('synced-lyrics');

/** Minimum gap between edits of one lyrics message (keeps us well under Discord's edit limits). */
export const MIN_EDIT_INTERVAL_MS = 3000;
const TICK_MS = 1000;
/** Edits take a moment to appear, so show a line slightly before it is sung. */
export const SYNC_LEAD_MS = 300;

export interface SyncedViewOptions {
  message: Message;
  session: GuildSessionView;
  trackId: string;
  lines: readonly LrcLine[];
  title: string;
  artist: string;
  now?: () => number;
  onStop?: () => void;
}

/** One live, self-updating synced-lyrics message. */
export class SyncedLyricsView {
  private timer: NodeJS.Timeout | null = null;
  private lastIndex = -2;
  private lastEditAt = 0;
  private stopped = false;
  private editing = false;
  private readonly now: () => number;

  constructor(private readonly options: SyncedViewOptions) {
    this.now = options.now ?? Date.now;
  }

  start(): void {
    this.timer = setInterval(() => void this.tick(), TICK_MS);
    this.timer.unref();
  }

  get isStopped(): boolean {
    return this.stopped;
  }

  /** Decides whether the message needs an edit right now. Exposed for testing. */
  async tick(): Promise<void> {
    if (this.stopped || this.editing) return;
    const { session, trackId, lines } = this.options;
    const current = session.current;
    if (!current || current.id !== trackId) {
      await this.stop('Track ended');
      return;
    }
    const index = findCurrentLineIndex(lines, session.getPositionMs() + SYNC_LEAD_MS);
    if (index === this.lastIndex) return;
    if (this.now() - this.lastEditAt < MIN_EDIT_INTERVAL_MS) return;
    await this.render(index);
  }

  private async render(index: number, status?: string): Promise<void> {
    this.editing = true;
    try {
      const text = renderSyncedWindow(this.options.lines, index);
      await this.options.message.edit({
        embeds: [syncedLyricsEmbed({ title: this.options.title, artist: this.options.artist, text, ...(status ? { status } : {}) })],
      });
      this.lastIndex = index;
      this.lastEditAt = this.now();
    } catch (error) {
      if (isDiscordGoneError(error)) {
        this.stopped = true;
        this.clear();
        this.options.onStop?.();
      } else {
        log.warn({ err: error instanceof Error ? error.message : String(error) }, 'Synced lyrics edit failed');
      }
    } finally {
      this.editing = false;
    }
  }

  /** Renders the first frame immediately. */
  async show(): Promise<void> {
    const index = findCurrentLineIndex(this.options.lines, this.options.session.getPositionMs() + SYNC_LEAD_MS);
    await this.render(index);
  }

  async stop(status = 'Stopped'): Promise<void> {
    if (this.stopped) return;
    this.stopped = true;
    this.clear();
    this.options.onStop?.();
    try {
      await this.options.message.edit({
        embeds: [
          syncedLyricsEmbed({
            title: this.options.title,
            artist: this.options.artist,
            text: renderSyncedWindow(this.options.lines, Math.max(0, this.lastIndex)),
            status,
          }),
        ],
      });
    } catch {
      // message gone
    }
  }

  private clear(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}

/** Keeps at most one synced-lyrics view per guild. */
export class SyncedLyricsManager {
  private readonly views = new Map<string, SyncedLyricsView>();

  async begin(guildId: string, view: SyncedLyricsView): Promise<void> {
    await this.stopGuild(guildId, 'Replaced by a newer lyrics view');
    this.views.set(guildId, view);
    await view.show();
    if (!view.isStopped) view.start();
  }

  forget(guildId: string, view: SyncedLyricsView): void {
    if (this.views.get(guildId) === view) this.views.delete(guildId);
  }

  async stopGuild(guildId: string, status = 'Track ended'): Promise<void> {
    const view = this.views.get(guildId);
    if (!view) return;
    this.views.delete(guildId);
    await view.stop(status);
  }

  async stopAll(): Promise<void> {
    await Promise.all([...this.views.keys()].map((id) => this.stopGuild(id, 'AUDIUS is restarting')));
  }
}
