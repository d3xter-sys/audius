import type { Client, Guild, GuildMember, GuildTextBasedChannel, Message, MessageCreateOptions } from 'discord.js';
import type { Analytics } from '../analytics/types.js';
import type { AppConfig } from '../config/env.js';
import type { SettingsService } from '../database/SettingsService.js';
import type { LyricsService } from '../integrations/lyrics/LyricsService.js';
import type { LyricsPageStore } from '../integrations/lyrics/LyricsPageStore.js';
import type { MusicService } from '../music/MusicService.js';
import type { SyncedLyricsManager } from '../music/SyncedLyricsManager.js';
import type { PlayerPresenter } from '../ui/PlayerPresenter.js';
import type { DropService } from '../drops/DropService.js';
import type { ThoughtService } from '../thoughts/ThoughtService.js';
import type { CommandRegistry } from './registry.js';

export type CommandCategory = 'General' | 'Music';

export interface Services {
  config: AppConfig;
  client: Client;
  music: MusicService;
  settings: SettingsService;
  lyrics: LyricsService;
  lyricsPages: LyricsPageStore;
  synced: SyncedLyricsManager;
  presenter: PlayerPresenter;
  analytics: Analytics;
  thoughts: ThoughtService;
  drops: DropService;
  registry: CommandRegistry;
  startedAt: number;
}

export interface CommandContext {
  message: Message;
  commandName: string;
  prefix: string;
  args: string[];
  rawArgs: string;
  services: Services;
  /** Replies without pinging anyone; falls back to a plain send if the original message is gone. */
  reply(options: Omit<MessageCreateOptions, 'reply'>): Promise<Message>;
}

export interface GuildCommandContext extends CommandContext {
  guild: Guild;
  member: GuildMember;
  channel: GuildTextBasedChannel;
}

export interface Command {
  name: string;
  aliases?: string[];
  category: CommandCategory;
  description: string;
  /** Arguments shown after the command name, e.g. "<song name or URL>". */
  usage?: string;
  examples?: string[];
  /** Command only works inside a server. */
  guildOnly?: boolean;
  execute(ctx: CommandContext): Promise<void>;
}
