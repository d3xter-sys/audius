import { randomBytes } from 'node:crypto';
import { LRUCache } from 'lru-cache';

export interface StoredLyrics {
  title: string;
  artist: string;
  pages: string[];
  note?: string;
}

/** Short-lived storage for paginated lyrics so the pager buttons can render other pages. */
export class LyricsPageStore {
  private readonly cache = new LRUCache<string, StoredLyrics>({ max: 200, ttl: 30 * 60_000 });

  put(lyrics: StoredLyrics): string {
    const id = randomBytes(5).toString('hex');
    this.cache.set(id, lyrics);
    return id;
  }

  get(id: string): StoredLyrics | undefined {
    return this.cache.get(id);
  }
}
