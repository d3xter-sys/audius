import { LRUCache } from 'lru-cache';
import type { Analytics, AnalyticsGuild } from '../analytics/types.js';
import { childLogger } from '../logging/logger.js';
import type { LoopMode } from '../music/types.js';
import type { PrismaClient } from './client.js';

const log = childLogger('settings');

export interface GuildPrefs {
  volume: number;
  loopMode: LoopMode;
  textChannelId: string | null;
}

export const DEFAULT_PREFS: Readonly<GuildPrefs> = { volume: 100, loopMode: 'off', textChannelId: null };

const toLoop = (v: string): LoopMode => (v === 'TRACK' ? 'track' : v === 'QUEUE' ? 'queue' : 'off');
const fromLoop = (m: LoopMode): 'OFF' | 'TRACK' | 'QUEUE' => (m === 'track' ? 'TRACK' : m === 'queue' ? 'QUEUE' : 'OFF');

/**
 * Per-guild preferences (volume, loop mode, last text channel). Reads are cached and fall back
 * to defaults if the database is slow or down; writes go through the buffered analytics recorder.
 */
export class SettingsService {
  private readonly cache = new LRUCache<string, GuildPrefs>({ max: 5000, ttl: 10 * 60_000 });

  constructor(
    private readonly prisma: PrismaClient | null,
    private readonly analytics: Analytics,
    private readonly readTimeoutMs = 2000,
  ) {}

  async get(guildId: string): Promise<GuildPrefs> {
    const cached = this.cache.get(guildId);
    if (cached) return { ...cached };
    if (!this.prisma) return { ...DEFAULT_PREFS };

    try {
      const row = await Promise.race([
        this.prisma.guildSettings.findUnique({ where: { guildId } }),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('settings read timed out')), this.readTimeoutMs)),
      ]);
      const prefs: GuildPrefs = row
        ? { volume: row.volume, loopMode: toLoop(row.loopMode), textChannelId: row.textChannelId }
        : { ...DEFAULT_PREFS };
      this.cache.set(guildId, prefs);
      return { ...prefs };
    } catch (error) {
      log.warn({ guildId, err: error instanceof Error ? error.message : String(error) }, 'Using default settings');
      return { ...DEFAULT_PREFS };
    }
  }

  /** Updates the cache immediately and persists asynchronously. */
  save(guild: AnalyticsGuild, patch: Partial<GuildPrefs>): void {
    const current = this.cache.get(guild.id) ?? { ...DEFAULT_PREFS };
    this.cache.set(guild.id, { ...current, ...patch });
    this.analytics.settings({
      guild,
      ...(patch.volume !== undefined ? { volume: patch.volume } : {}),
      ...(patch.loopMode !== undefined ? { loopMode: fromLoop(patch.loopMode) } : {}),
      ...(patch.textChannelId !== undefined && patch.textChannelId !== null ? { textChannelId: patch.textChannelId } : {}),
    });
  }
}
