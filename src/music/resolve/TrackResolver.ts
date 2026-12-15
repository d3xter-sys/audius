import { randomUUID } from 'node:crypto';
import { childLogger } from '../../logging/logger.js';
import { UserError, isUserError } from '../../utils/errors.js';
import { mapWithConcurrency } from '../../utils/async.js';
import {
  SpotifyAccessError,
  type SpotifyCollection,
  type SpotifyTrackMeta,
} from '../../integrations/spotify/SpotifyClient.js';
import type { LavalinkTrack, TrackSearchBackend } from '../lavalink/LavalinkService.js';
import type { QueueTrack, Requester } from '../types.js';
import { pickBestMatch } from './matcher.js';
import { parseInput } from './urls.js';

const log = childLogger('resolver');

/** The subset of the Spotify client the resolver needs (lets tests inject a fake). */
export interface SpotifyCatalogue {
  searchTracks(query: string, limit?: number): Promise<SpotifyTrackMeta[]>;
  getTrack(id: string): Promise<SpotifyTrackMeta>;
  getAlbum(id: string, maxTracks: number): Promise<SpotifyCollection>;
  getPlaylist(id: string, maxTracks: number): Promise<SpotifyCollection>;
}

export interface ResolveResult {
  tracks: QueueTrack[];
  collection?: { name: string; kind: 'playlist' | 'album'; total: number };
  /** Tracks in a collection that could not be matched to playable audio. */
  skipped: number;
  /** Optional message explaining a fallback (shown to the user). */
  notice?: string;
}

export interface ResolverOptions {
  backend: TrackSearchBackend;
  spotify: SpotifyCatalogue | null;
  maxPlaylistTracks: number;
  /** Lavalink search prefixes tried in order for song names and Spotify matches. */
  searchPrefixes?: readonly string[];
}

const MAX_FALLBACK_DURATION_MS = 3 * 60 * 60 * 1000;
const SPOTIFY_CANDIDATES_TRIED = 3;
const COLLECTION_CONCURRENCY = 4;

export function explainLoadError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('age')) return 'That video is age-restricted, so I cannot play it.';
  if (m.includes('private')) return 'That video is private.';
  if (m.includes('country') || m.includes('region') || m.includes('not available')) {
    return 'That video is not available from where I am running (region restriction).';
  }
  if (m.includes('sign in') || m.includes('bot') || m.includes('confirm')) {
    return 'YouTube refused to serve that video to the bot right now. Try another track or try again later.';
  }
  return "I couldn't load that video. It may be unavailable or removed.";
}

function cleanArtist(author: string): string {
  return author.replace(/\s*-\s*topic$/i, '').replace(/vevo$/i, '').trim() || author;
}

export class TrackResolver {
  private readonly prefixes: readonly string[];

  constructor(private readonly options: ResolverOptions) {
    this.prefixes = options.searchPrefixes && options.searchPrefixes.length > 0 ? options.searchPrefixes : ['ytmsearch:', 'ytsearch:'];
  }

  async resolve(rawInput: string, requester: Requester): Promise<ResolveResult> {
    const parsed = parseInput(rawInput);
    switch (parsed.type) {
      case 'text':
        if (parsed.query.length === 0) throw new UserError('Tell me what to play: a song name or a link.', 'EMPTY_QUERY');
        if (parsed.query.length > 200) throw new UserError('That search is too long. Keep it under 200 characters.', 'QUERY_TOO_LONG');
        return this.resolveText(parsed.query, requester);
      case 'youtube-video':
        return this.resolveYoutubeUrl(parsed.url, requester, false);
      case 'youtube-playlist':
        return this.resolveYoutubeUrl(parsed.url, requester, true);
      case 'spotify':
        return this.resolveSpotify(parsed.kind, parsed.id, requester);
      case 'unsupported-url':
        throw new UserError(
          `I can't play links from \`${parsed.host}\`. I support YouTube links, Spotify links and song names.`,
          'UNSUPPORTED_URL',
        );
    }
  }

  // ---- YouTube ------------------------------------------------------------------------

  private async resolveYoutubeUrl(url: string, requester: Requester, playlist: boolean): Promise<ResolveResult> {
    const result = await this.options.backend.load(url);
    if (result.type === 'error') throw new UserError(explainLoadError(result.message), 'LOAD_FAILED');
    if (result.type === 'empty' || result.tracks.length === 0) {
      throw new UserError(playlist ? 'That playlist is empty or unavailable.' : "I couldn't find that video.", 'NOT_FOUND');
    }
    if (result.type === 'playlist') {
      const limited = result.tracks.slice(0, this.options.maxPlaylistTracks);
      return {
        tracks: limited.map((t) => this.fromLavalink(t, requester)),
        collection: { name: result.name, kind: 'playlist', total: result.tracks.length },
        skipped: 0,
        ...(result.tracks.length > limited.length
          ? { notice: `Only the first ${limited.length} tracks were added.` }
          : {}),
      };
    }
    const first = result.tracks[0] as LavalinkTrack;
    return { tracks: [this.fromLavalink(first, requester)], skipped: 0 };
  }

  private fromLavalink(track: LavalinkTrack, requester: Requester): QueueTrack {
    const queued: QueueTrack = {
      id: randomUUID(),
      encoded: track.encoded,
      title: track.title,
      artist: cleanArtist(track.author),
      durationMs: track.lengthMs,
      source: track.sourceName,
      identifier: track.identifier,
      isStream: track.isStream,
      requester,
    };
    if (track.uri) queued.uri = track.uri;
    if (track.artworkUrl) queued.artworkUrl = track.artworkUrl;
    return queued;
  }

  // ---- Text search --------------------------------------------------------------------

  private async resolveText(query: string, requester: Requester): Promise<ResolveResult> {
    const spotify = this.options.spotify;
    if (!spotify) return this.searchYoutubeDirect(query, requester);

    let candidates: SpotifyTrackMeta[];
    try {
      candidates = await spotify.searchTracks(query);
    } catch (error) {
      log.warn({ err: error instanceof Error ? error.message : String(error) }, 'Spotify search failed; searching directly');
      const fallback = await this.searchYoutubeDirect(query, requester);
      return { ...fallback, notice: 'Spotify is unavailable right now, so I searched directly.' };
    }
    if (candidates.length === 0) {
      const fallback = await this.searchYoutubeDirect(query, requester);
      return { ...fallback, notice: 'No Spotify result, so I searched directly.' };
    }

    for (const candidate of candidates.slice(0, SPOTIFY_CANDIDATES_TRIED)) {
      const matched = await this.matchOnYoutube(candidate, requester);
      if (matched) return { tracks: [matched], skipped: 0 };
    }
    const top = candidates[0] as SpotifyTrackMeta;
    throw new UserError(
      `I found **${top.title}** by ${top.artists.join(', ')} on Spotify, but no close audio match. Try a YouTube link instead.`,
      'NO_MATCH',
    );
  }

  private async searchYoutubeDirect(query: string, requester: Requester): Promise<ResolveResult> {
    let lastError: string | null = null;
    for (const prefix of this.prefixes) {
      let result;
      try {
        result = await this.options.backend.load(`${prefix}${query}`);
      } catch (error) {
        if (isUserError(error)) throw error;
        continue;
      }
      if (result.type === 'error') {
        lastError = result.message;
        continue;
      }
      const usable = result.tracks.find((t) => !t.isStream && t.lengthMs > 0 && t.lengthMs <= MAX_FALLBACK_DURATION_MS);
      if (usable) return { tracks: [this.fromLavalink(usable, requester)], skipped: 0 };
    }
    if (lastError) throw new UserError(explainLoadError(lastError), 'LOAD_FAILED');
    throw new UserError(`No results for **${query}**. Try different keywords or paste a YouTube link.`, 'NO_RESULTS');
  }

  // ---- Spotify ------------------------------------------------------------------------

  private async resolveSpotify(kind: 'track' | 'album' | 'playlist', id: string, requester: Requester): Promise<ResolveResult> {
    const spotify = this.options.spotify;
    if (!spotify) {
      throw new UserError('Spotify links are not enabled on this bot. Use a song name or a YouTube link.', 'SPOTIFY_DISABLED');
    }
    try {
      if (kind === 'track') {
        const meta = await spotify.getTrack(id);
        const matched = await this.matchOnYoutube(meta, requester);
        if (!matched) {
          throw new UserError(
            `I couldn't find a close audio match for **${meta.title}** by ${meta.artists.join(', ')}.`,
            'NO_MATCH',
          );
        }
        return { tracks: [matched], skipped: 0 };
      }

      const cap = this.options.maxPlaylistTracks;
      const collection = kind === 'album' ? await spotify.getAlbum(id, cap) : await spotify.getPlaylist(id, cap);
      if (collection.tracks.length === 0) throw new UserError(`That ${kind} has no playable tracks.`, 'EMPTY_COLLECTION');

      const matched = await mapWithConcurrency(collection.tracks, COLLECTION_CONCURRENCY, async (meta) => {
        try {
          return await this.matchOnYoutube(meta, requester);
        } catch (error) {
          if (isUserError(error) && error.code === 'LAVALINK_DOWN') throw error;
          log.warn({ title: meta.title }, 'Collection track failed to match');
          return null;
        }
      });
      const tracks = matched.filter((t): t is QueueTrack => t !== null);
      if (tracks.length === 0) throw new UserError(`I couldn't match any tracks from that ${kind}.`, 'NO_MATCH');
      const skipped = collection.tracks.length - tracks.length;
      const capped = collection.total > collection.tracks.length;
      const notes: string[] = [];
      if (capped) notes.push(`Only the first ${collection.tracks.length} of ${collection.total} tracks were added.`);
      if (skipped > 0) notes.push(`${skipped} could not be matched.`);
      return {
        tracks,
        collection: { name: collection.name, kind: collection.kind, total: collection.total },
        skipped,
        ...(notes.length > 0 ? { notice: notes.join(' ') } : {}),
      };
    } catch (error) {
      if (error instanceof SpotifyAccessError) throw this.explainSpotifyError(error, kind);
      throw error;
    }
  }

  private explainSpotifyError(error: SpotifyAccessError, kind: string): UserError {
    if (kind === 'playlist' && (error.status === 403 || error.status === 404)) {
      return new UserError(
        "Spotify didn't let me read that playlist (private, or restricted for this bot's Spotify app). Try an album, a track, or add songs by name.",
        'SPOTIFY_PLAYLIST_DENIED',
      );
    }
    if (error.status === 404) return new UserError("I couldn't find that on Spotify.", 'SPOTIFY_NOT_FOUND');
    if (error.status === 429) return new UserError('Spotify is busy right now. Try again in a few seconds.', 'SPOTIFY_RATE_LIMIT');
    return new UserError("I couldn't reach Spotify right now. Try a song name or a YouTube link instead.", 'SPOTIFY_ERROR');
  }

  /** Finds playable audio for Spotify metadata, verifying that it really is the same song. */
  private async matchOnYoutube(meta: SpotifyTrackMeta, requester: Requester): Promise<QueueTrack | null> {
    const query = `${meta.artists[0] ?? ''} ${meta.title}`.trim();
    for (const prefix of this.prefixes) {
      let result;
      try {
        result = await this.options.backend.load(`${prefix}${query}`);
      } catch (error) {
        if (isUserError(error)) throw error;
        continue;
      }
      if (result.type === 'error' || result.type === 'empty') continue;
      const best = pickBestMatch(
        { title: meta.title, artists: meta.artists, durationMs: meta.durationMs, ...(meta.album ? { album: meta.album } : {}) },
        result.tracks,
      );
      if (best) return this.fromSpotifyMatch(meta, best.track, requester);
    }
    return null;
  }

  private fromSpotifyMatch(meta: SpotifyTrackMeta, audio: LavalinkTrack, requester: Requester): QueueTrack {
    const queued: QueueTrack = {
      id: randomUUID(),
      encoded: audio.encoded,
      title: meta.title,
      artist: meta.artists.join(', ') || cleanArtist(audio.author),
      durationMs: audio.lengthMs,
      source: audio.sourceName,
      identifier: audio.identifier,
      spotifyId: meta.id,
      isStream: false,
      requester,
    };
    if (meta.album) queued.album = meta.album;
    const art = meta.artworkUrl ?? audio.artworkUrl;
    if (art) queued.artworkUrl = art;
    if (audio.uri) queued.uri = audio.uri;
    return queued;
  }
}
