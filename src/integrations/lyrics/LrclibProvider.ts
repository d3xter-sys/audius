import { LRUCache } from 'lru-cache';
import { z } from 'zod';
import { childLogger } from '../../logging/logger.js';
import { tokenize } from '../../music/resolve/matcher.js';
import { lrcToPlain, parseLrc, type LrcLine } from './lrc.js';
import type { LyricsQuery } from './metadata.js';

const log = childLogger('lyrics');

export interface LyricsResult {
  source: 'LRCLIB';
  title: string;
  artist: string;
  plain: string | null;
  synced: LrcLine[] | null;
  instrumental: boolean;
}

/** The lyrics service could not be reached or answered with an error (not the same as "no lyrics"). */
export class LyricsProviderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LyricsProviderError';
  }
}

const recordSchema = z.object({
  id: z.number().optional(),
  trackName: z.string().nullish(),
  name: z.string().nullish(),
  artistName: z.string().nullish(),
  albumName: z.string().nullish(),
  duration: z.number().nullish(),
  instrumental: z.boolean().nullish(),
  plainLyrics: z.string().nullish(),
  syncedLyrics: z.string().nullish(),
});
type LrclibRecord = z.infer<typeof recordSchema>;

export interface LrclibOptions {
  userAgent: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

/** Client for https://lrclib.net (free, no API key). Docs: https://lrclib.net/docs */
export class LrclibProvider {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly hits = new LRUCache<string, LyricsResult>({ max: 500, ttl: 6 * 60 * 60_000 });
  private readonly misses = new LRUCache<string, true>({ max: 1000, ttl: 10 * 60_000 });
  private readonly inFlight = new Map<string, Promise<LyricsResult | null>>();

  constructor(private readonly options: LrclibOptions) {
    this.baseUrl = options.baseUrl ?? 'https://lrclib.net/api';
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 8000;
  }

  private cacheKey(q: LyricsQuery): string {
    return `${tokenize(q.artist).join(' ')}|${tokenize(q.title).join(' ')}|${q.durationSec ?? ''}`;
  }

  /** Returns lyrics, or null when the provider has none. Throws LyricsProviderError on outages. */
  async find(query: LyricsQuery): Promise<LyricsResult | null> {
    const key = this.cacheKey(query);
    const hit = this.hits.get(key);
    if (hit) return hit;
    if (this.misses.has(key)) return null;
    const pending = this.inFlight.get(key);
    if (pending) return pending;

    const promise = this.lookup(query)
      .then((result) => {
        if (result) this.hits.set(key, result);
        else this.misses.set(key, true);
        return result;
      })
      .finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, promise);
    return promise;
  }

  private async lookup(q: LyricsQuery): Promise<LyricsResult | null> {
    // 1. Exact lookup by signature.
    const params = new URLSearchParams({ track_name: q.title, artist_name: q.artist });
    if (q.album) params.set('album_name', q.album);
    if (q.durationSec) params.set('duration', String(q.durationSec));
    const exact = await this.getJson(`/get?${params.toString()}`, recordSchema, true);
    if (exact) {
      const mapped = this.toResult(exact, q);
      if (mapped) return mapped;
    }

    // 2. Search by fields, then by free text.
    const searches = [
      new URLSearchParams({ track_name: q.title, artist_name: q.artist }),
      new URLSearchParams({ q: `${q.artist} ${q.title}` }),
    ];
    for (const search of searches) {
      const list = await this.getJson(`/search?${search.toString()}`, z.array(recordSchema), false);
      if (!list || list.length === 0) continue;
      const best = this.pickBest(list, q);
      if (best) {
        const mapped = this.toResult(best, q);
        if (mapped) return mapped;
      }
    }
    return null;
  }

  private pickBest(records: LrclibRecord[], q: LyricsQuery): LrclibRecord | null {
    const wanted = tokenize(q.title);
    const candidates = records.filter((r) => {
      const name = r.trackName ?? r.name ?? '';
      const tokens = new Set(tokenize(name));
      const covered = wanted.length === 0 ? 0 : wanted.filter((t) => tokens.has(t)).length / wanted.length;
      if (covered < 0.6) return false;
      if (q.durationSec && r.duration && Math.abs(r.duration - q.durationSec) > 6) return false;
      return Boolean(r.plainLyrics || r.syncedLyrics || r.instrumental);
    });
    if (candidates.length === 0) return null;
    const artistTokens = new Set(tokenize(q.artist));
    const score = (r: LrclibRecord): number => {
      const a = tokenize(r.artistName ?? '');
      const artistHit = a.length > 0 && a.filter((t) => artistTokens.has(t)).length / a.length >= 0.5 ? 2 : 0;
      return artistHit + (r.syncedLyrics ? 1 : 0);
    };
    return [...candidates].sort((x, y) => score(y) - score(x))[0] ?? null;
  }

  private toResult(r: LrclibRecord, q: LyricsQuery): LyricsResult | null {
    const synced = r.syncedLyrics ? parseLrc(r.syncedLyrics) : [];
    const plain = r.plainLyrics?.trim() || (synced.length > 0 ? lrcToPlain(synced) : '');
    const instrumental = Boolean(r.instrumental);
    if (!instrumental && plain.length === 0 && synced.length === 0) return null;
    return {
      source: 'LRCLIB',
      title: r.trackName ?? r.name ?? q.title,
      artist: r.artistName ?? q.artist,
      plain: plain.length > 0 ? plain : null,
      synced: synced.length > 0 ? synced : null,
      instrumental,
    };
  }

  /** GET JSON with one retry on network errors and 5xx. `notFoundIsNull` maps 404 to null. */
  private async getJson<T>(path: string, schema: z.ZodType<T>, notFoundIsNull: boolean): Promise<T | null> {
    let lastError = 'unknown error';
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
          headers: { 'User-Agent': this.options.userAgent, Accept: 'application/json' },
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        if (response.status === 404 && notFoundIsNull) return null;
        if (response.status === 404) return [] as unknown as T;
        if (response.status === 429) throw new LyricsProviderError('The lyrics service is rate limiting requests.');
        if (response.status >= 500) {
          lastError = `HTTP ${response.status}`;
          continue;
        }
        if (!response.ok) throw new LyricsProviderError(`Lyrics service responded with ${response.status}.`);
        const parsed = schema.safeParse(await response.json());
        if (!parsed.success) {
          log.warn({ issues: parsed.error.issues.slice(0, 2) }, 'Unexpected LRCLIB response');
          throw new LyricsProviderError('The lyrics service returned an unexpected response.');
        }
        return parsed.data;
      } catch (error) {
        if (error instanceof LyricsProviderError) throw error;
        lastError = error instanceof Error ? error.message : String(error);
      }
    }
    log.warn({ err: lastError }, 'LRCLIB request failed');
    throw new LyricsProviderError('The lyrics service is not reachable right now.');
  }
}

