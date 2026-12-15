import { LRUCache } from 'lru-cache';
import { z } from 'zod';
import { childLogger } from '../../logging/logger.js';
import { UserError } from '../../utils/errors.js';

const log = childLogger('spotify');

const API_BASE = 'https://api.spotify.com/v1';
const TOKEN_URL = 'https://accounts.spotify.com/api/token';

export interface SpotifyTrackMeta {
  id: string;
  title: string;
  artists: string[];
  album?: string;
  artworkUrl?: string;
  durationMs: number;
  url?: string;
}

export interface SpotifyCollection {
  kind: 'album' | 'playlist';
  name: string;
  tracks: SpotifyTrackMeta[];
  /** Total tracks reported by Spotify (may exceed `tracks.length` when capped). */
  total: number;
}

/** Spotify refused or could not serve the request (permissions, tier limits, outage). */
export class SpotifyAccessError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = 'SpotifyAccessError';
  }
}

const imageSchema = z.object({ url: z.string(), width: z.number().nullish() });
const artistSchema = z.object({ name: z.string() });
const trackSchema = z.object({
  id: z.string().nullish(),
  name: z.string(),
  duration_ms: z.number(),
  artists: z.array(artistSchema).default([]),
  album: z.object({ name: z.string(), images: z.array(imageSchema).default([]) }).nullish(),
  external_urls: z.object({ spotify: z.string().optional() }).partial().nullish(),
  type: z.string().optional(),
  is_local: z.boolean().optional(),
});
const albumTrackSchema = trackSchema.omit({ album: true });
const searchSchema = z.object({ tracks: z.object({ items: z.array(trackSchema.nullable()) }) });
const albumSchema = z.object({
  name: z.string(),
  images: z.array(imageSchema).default([]),
  total_tracks: z.number().optional(),
  tracks: z.object({ items: z.array(albumTrackSchema.nullable()), next: z.string().nullish() }),
});
const pageSchema = z.object({
  items: z.array(z.unknown()),
  next: z.string().nullish(),
  total: z.number().optional(),
});
const playlistSchema = z.object({ name: z.string() });
const tokenSchema = z.object({ access_token: z.string(), expires_in: z.number() });

type RawTrack = z.infer<typeof trackSchema>;

function bestImage(images: { url: string; width?: number | null | undefined }[] | undefined): string | undefined {
  if (!images || images.length === 0) return undefined;
  // Prefer a medium-sized image (good for embeds), otherwise the first.
  const sorted = [...images].sort((a, b) => Math.abs((a.width ?? 300) - 300) - Math.abs((b.width ?? 300) - 300));
  return sorted[0]?.url;
}

function toMeta(raw: RawTrack, fallbackArtwork?: string, fallbackAlbum?: string): SpotifyTrackMeta | null {
  if (!raw.id || raw.is_local) return null;
  if (raw.type && raw.type !== 'track') return null;
  const meta: SpotifyTrackMeta = {
    id: raw.id,
    title: raw.name,
    artists: raw.artists.map((a) => a.name),
    durationMs: raw.duration_ms,
  };
  const album = raw.album?.name ?? fallbackAlbum;
  if (album) meta.album = album;
  const art = bestImage(raw.album?.images) ?? fallbackArtwork;
  if (art) meta.artworkUrl = art;
  const url = raw.external_urls?.spotify;
  if (url) meta.url = url;
  return meta;
}

export interface SpotifyOptions {
  clientId: string;
  clientSecret: string;
  market?: string | null;
  fetchImpl?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Spotify Web API client (client-credentials flow). Spotify is used for catalogue search and
 * metadata only; audio always comes from a Lavalink audio source.
 */
export class SpotifyClient {
  private token: { value: string; expiresAt: number } | null = null;
  private tokenPromise: Promise<string> | null = null;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly searchCache = new LRUCache<string, SpotifyTrackMeta[]>({ max: 500, ttl: 10 * 60_000 });
  private readonly trackCache = new LRUCache<string, SpotifyTrackMeta>({ max: 1000, ttl: 60 * 60_000 });
  private readonly inFlight = new Map<string, Promise<unknown>>();
  private blockedUntil = 0;

  constructor(private readonly options: SpotifyOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.now = options.now ?? Date.now;
    this.sleep = options.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  private async getToken(): Promise<string> {
    if (this.token && this.token.expiresAt - 60_000 > this.now()) return this.token.value;
    if (this.tokenPromise) return this.tokenPromise;
    this.tokenPromise = (async () => {
      const basic = Buffer.from(`${this.options.clientId}:${this.options.clientSecret}`).toString('base64');
      const response = await this.fetchImpl(TOKEN_URL, {
        method: 'POST',
        headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'grant_type=client_credentials',
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) {
        log.error({ status: response.status }, 'Spotify token request failed');
        throw new SpotifyAccessError('Spotify rejected the configured credentials.', response.status);
      }
      const parsed = tokenSchema.parse(await response.json());
      this.token = { value: parsed.access_token, expiresAt: this.now() + parsed.expires_in * 1000 };
      return parsed.access_token;
    })().finally(() => {
      this.tokenPromise = null;
    });
    return this.tokenPromise;
  }

  /** GET with token handling, a single 429 retry (when short) and shared in-flight requests. */
  private async get<T>(path: string, schema: z.ZodType<T>): Promise<T> {
    const url = path.startsWith('http') ? path : `${API_BASE}${path}`;
    const existing = this.inFlight.get(url);
    if (existing) return existing as Promise<T>;
    const promise = this.request(url, schema).finally(() => this.inFlight.delete(url));
    this.inFlight.set(url, promise);
    return promise;
  }

  private async request<T>(url: string, schema: z.ZodType<T>, retried = false): Promise<T> {
    if (this.blockedUntil > this.now()) {
      throw new SpotifyAccessError('Spotify is rate limiting requests.', 429);
    }
    const token = await this.getToken();
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      throw new SpotifyAccessError(error instanceof Error ? error.message : 'Network error', 0);
    }
    if (response.status === 401 && !retried) {
      this.token = null;
      return this.request(url, schema, true);
    }
    if (response.status === 429) {
      const wait = Number(response.headers.get('retry-after') ?? '1');
      const waitMs = (Number.isFinite(wait) ? wait : 1) * 1000;
      if (!retried && waitMs <= 5000) {
        await this.sleep(waitMs);
        return this.request(url, schema, true);
      }
      this.blockedUntil = this.now() + Math.min(waitMs, 60_000);
      throw new SpotifyAccessError('Spotify is rate limiting requests.', 429);
    }
    if (!response.ok) {
      throw new SpotifyAccessError(`Spotify responded with ${response.status}.`, response.status);
    }
    const json: unknown = await response.json();
    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      log.warn({ issues: parsed.error.issues.slice(0, 3) }, 'Unexpected Spotify response shape');
      throw new SpotifyAccessError('Spotify returned an unexpected response.', 502);
    }
    return parsed.data;
  }

  private marketParam(prefix: '?' | '&'): string {
    return this.options.market ? `${prefix}market=${encodeURIComponent(this.options.market)}` : '';
  }

  /** Searches the catalogue. Spotify caps `limit` at 10 for Personal-tier apps. */
  async searchTracks(query: string, limit = 10): Promise<SpotifyTrackMeta[]> {
    const q = query.trim().slice(0, 200);
    const key = `${q.toLowerCase()}|${limit}`;
    const cached = this.searchCache.get(key);
    if (cached) return cached;
    const path = `/search?type=track&limit=${Math.min(10, Math.max(1, limit))}&q=${encodeURIComponent(q)}${this.marketParam('&')}`;
    const result = await this.get(path, searchSchema);
    const tracks = result.tracks.items.flatMap((item) => {
      const meta = item ? toMeta(item) : null;
      return meta ? [meta] : [];
    });
    for (const t of tracks) this.trackCache.set(t.id, t);
    this.searchCache.set(key, tracks);
    return tracks;
  }

  async getTrack(id: string): Promise<SpotifyTrackMeta> {
    const cached = this.trackCache.get(id);
    if (cached) return cached;
    const raw = await this.get(`/tracks/${id}${this.marketParam('?')}`, trackSchema);
    const meta = toMeta(raw);
    if (!meta) throw new UserError("That Spotify track can't be played.", 'SPOTIFY_UNPLAYABLE');
    this.trackCache.set(id, meta);
    return meta;
  }

  async getAlbum(id: string, maxTracks: number): Promise<SpotifyCollection> {
    const album = await this.get(`/albums/${id}${this.marketParam('?')}`, albumSchema);
    const art = bestImage(album.images);
    const tracks: SpotifyTrackMeta[] = [];
    const push = (items: (z.infer<typeof albumTrackSchema> | null)[]) => {
      for (const item of items) {
        if (!item || tracks.length >= maxTracks) continue;
        const meta = toMeta({ ...item, album: { name: album.name, images: art ? [{ url: art }] : [] } }, art, album.name);
        if (meta) tracks.push(meta);
      }
    };
    push(album.tracks.items);
    let next = album.tracks.next ?? null;
    while (next && tracks.length < maxTracks) {
      const page = await this.get(next, z.object({ items: z.array(albumTrackSchema.nullable()), next: z.string().nullish() }));
      push(page.items);
      next = page.next ?? null;
    }
    return { kind: 'album', name: album.name, tracks, total: album.total_tracks ?? tracks.length };
  }

  /**
   * Playlists: Spotify moved this to `/playlists/{id}/items` in 2026 and restricts who may read
   * which playlists for Personal-tier apps, so failures are reported as SpotifyAccessError.
   */
  async getPlaylist(id: string, maxTracks: number): Promise<SpotifyCollection> {
    const playlist = await this.get(`/playlists/${id}?fields=name`, playlistSchema);
    const tracks: SpotifyTrackMeta[] = [];
    let total = 0;
    let next: string | null = `/playlists/${id}/items?limit=50${this.marketParam('&')}`;
    let usedLegacy = false;
    while (next && tracks.length < maxTracks) {
      let page: z.infer<typeof pageSchema>;
      try {
        page = await this.get(next, pageSchema);
      } catch (error) {
        if (!usedLegacy && tracks.length === 0 && error instanceof SpotifyAccessError && error.status === 404) {
          usedLegacy = true;
          next = `/playlists/${id}/tracks?limit=50${this.marketParam('&')}`;
          continue;
        }
        throw error;
      }
      total = page.total ?? total;
      for (const entry of page.items) {
        if (tracks.length >= maxTracks) break;
        const e = entry as { item?: unknown; track?: unknown } | null;
        const candidate = e?.item ?? e?.track;
        const parsed = trackSchema.safeParse(candidate);
        if (!parsed.success) continue;
        const meta = toMeta(parsed.data);
        if (meta) tracks.push(meta);
      }
      next = page.next ?? null;
    }
    return { kind: 'playlist', name: playlist.name, tracks, total: total || tracks.length };
  }
}
