import { describe, expect, it, vi } from 'vitest';
import { TrackResolver, explainLoadError, type SpotifyCatalogue } from '../src/music/resolve/TrackResolver.js';
import { pickBestMatch, scoreCandidate, normalizeText } from '../src/music/resolve/matcher.js';
import { SpotifyAccessError, type SpotifyTrackMeta } from '../src/integrations/spotify/SpotifyClient.js';
import type { LoadResult, TrackSearchBackend } from '../src/music/lavalink/LavalinkService.js';
import { makeLavalinkTrack } from './helpers.js';

const requester = { id: 'u1', name: 'Tester' };
const SP = '4uLU6hMCjMI75M1A2tKUQC';
const YT = 'dQw4w9WgXcQ';

const meta = (over: Partial<SpotifyTrackMeta> = {}): SpotifyTrackMeta => ({
  id: 'sp1',
  title: 'Blinding Lights',
  artists: ['The Weeknd'],
  durationMs: 200_000,
  ...over,
});

function backend(handler: (id: string) => LoadResult | Promise<LoadResult>): TrackSearchBackend & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async load(id: string) {
      calls.push(id);
      return handler(id);
    },
  };
}

const search = (...tracks: ReturnType<typeof makeLavalinkTrack>[]): LoadResult => ({ type: 'search', tracks });

describe('matcher', () => {
  it('normalises accents, case and punctuation', () => {
    expect(normalizeText('Beyoncé — Halo (Official Video)')).toContain('beyonce');
  });

  it('accepts the official upload', () => {
    const best = pickBestMatch(meta(), [
      makeLavalinkTrack({ title: 'The Weeknd - Blinding Lights (Official Audio)', author: 'The Weeknd', lengthMs: 200_500 }),
    ]);
    expect(best).not.toBeNull();
  });

  it('prefers the original over covers, remixes and live versions', () => {
    const original = makeLavalinkTrack({ title: 'Blinding Lights', author: 'The Weeknd - Topic', lengthMs: 200_000 });
    const candidates = [
      makeLavalinkTrack({ title: 'Blinding Lights (Cover) - Someone', author: 'Someone', lengthMs: 200_000 }),
      makeLavalinkTrack({ title: 'Blinding Lights (Remix)', author: 'The Weeknd', lengthMs: 200_000 }),
      makeLavalinkTrack({ title: 'Blinding Lights live', author: 'The Weeknd', lengthMs: 200_000 }),
      original,
    ];
    expect(pickBestMatch(meta(), candidates)?.track).toBe(original);
  });

  it('rejects a different song entirely', () => {
    expect(pickBestMatch(meta(), [makeLavalinkTrack({ title: 'Completely Different Song', author: 'Other', lengthMs: 200_000 })])).toBeNull();
  });

  it('rejects results with a wildly different duration', () => {
    const score = scoreCandidate(meta(), makeLavalinkTrack({ title: 'Blinding Lights', author: 'The Weeknd', lengthMs: 600_000 }));
    expect(score.rejected).toBe(true);
    expect(pickBestMatch(meta(), [makeLavalinkTrack({ title: 'Blinding Lights', author: 'The Weeknd', lengthMs: 600_000 })])).toBeNull();
  });

  it('rejects livestreams', () => {
    expect(pickBestMatch(meta(), [makeLavalinkTrack({ title: 'Blinding Lights', author: 'The Weeknd', isStream: true })])).toBeNull();
  });

  it('does not penalise "remix" when the request itself is a remix', () => {
    const remix = meta({ title: 'Blinding Lights (Remix)' });
    const c = makeLavalinkTrack({ title: 'The Weeknd - Blinding Lights (Remix)', author: 'The Weeknd', lengthMs: 200_000 });
    expect(pickBestMatch(remix, [c])).not.toBeNull();
  });
});

describe('TrackResolver: text search', () => {
  it('searches directly when Spotify is not configured', async () => {
    const b = backend(() => search(makeLavalinkTrack({ title: 'Some Song' })));
    const r = new TrackResolver({ backend: b, spotify: null, maxPlaylistTracks: 50, searchPrefixes: ['ytsearch:'] });
    const out = await r.resolve('some song', requester);
    expect(out.tracks).toHaveLength(1);
    expect(b.calls).toEqual(['ytsearch:some song']);
  });

  it('uses only the configured search sources, in order (SoundCloud first, no YouTube)', async () => {
    const b = backend((id) =>
      id.startsWith('scsearch:') ? search(makeLavalinkTrack({ title: 'Some Song' })) : ({ type: 'empty', tracks: [] } as LoadResult),
    );
    const r = new TrackResolver({ backend: b, spotify: null, maxPlaylistTracks: 50, searchPrefixes: ['scsearch:'] });
    await r.resolve('some song', requester);
    expect(b.calls).toEqual(['scsearch:some song']);
    await expect(
      new TrackResolver({ backend: backend(() => ({ type: 'empty', tracks: [] })), spotify: null, maxPlaylistTracks: 50, searchPrefixes: ['scsearch:'] }).resolve('zzz', requester),
    ).rejects.toMatchObject({ code: 'NO_RESULTS' });
  });

  it('falls through to the next configured source when the first finds nothing', async () => {
    const b = backend((id) =>
      id.startsWith('ytsearch:') ? search(makeLavalinkTrack({ title: 'Some Song' })) : ({ type: 'empty', tracks: [] } as LoadResult),
    );
    const r = new TrackResolver({ backend: b, spotify: null, maxPlaylistTracks: 50, searchPrefixes: ['scsearch:', 'ytsearch:'] });
    const out = await r.resolve('some song', requester);
    expect(out.tracks).toHaveLength(1);
    expect(b.calls).toEqual(['scsearch:some song', 'ytsearch:some song']);
  });

  it('skips streams and absurdly long results in direct search', async () => {
    const b = backend(() =>
      search(
        makeLavalinkTrack({ isStream: true, title: 'radio' }),
        makeLavalinkTrack({ lengthMs: 5 * 60 * 60_000, title: 'ten hour loop' }),
        makeLavalinkTrack({ title: 'proper' }),
      ),
    );
    const r = new TrackResolver({ backend: b, spotify: null, maxPlaylistTracks: 50 });
    expect((await r.resolve('q', requester)).tracks[0]?.title).toBe('proper');
  });

  it('reports no results', async () => {
    const r = new TrackResolver({ backend: backend(() => ({ type: 'empty', tracks: [] })), spotify: null, maxPlaylistTracks: 50 });
    await expect(r.resolve('zzzz', requester)).rejects.toMatchObject({ code: 'NO_RESULTS' });
  });

  it('rejects empty and oversized queries', async () => {
    const r = new TrackResolver({ backend: backend(() => search()), spotify: null, maxPlaylistTracks: 50 });
    await expect(r.resolve('   ', requester)).rejects.toMatchObject({ code: 'EMPTY_QUERY' });
    await expect(r.resolve('x'.repeat(201), requester)).rejects.toMatchObject({ code: 'QUERY_TOO_LONG' });
  });

  it('resolves via Spotify metadata then YouTube Music search', async () => {
    const spotify: SpotifyCatalogue = {
      searchTracks: vi.fn(async () => [meta()]),
      getTrack: vi.fn(),
      getAlbum: vi.fn(),
      getPlaylist: vi.fn(),
    };
    const b = backend((id) =>
      id.startsWith('ytmsearch:')
        ? search(makeLavalinkTrack({ title: 'Blinding Lights', author: 'The Weeknd - Topic', lengthMs: 200_000 }))
        : search(),
    );
    const out = await new TrackResolver({ backend: b, spotify, maxPlaylistTracks: 50 }).resolve('blinding lights', requester);
    expect(out.tracks[0]).toMatchObject({ title: 'Blinding Lights', artist: 'The Weeknd', spotifyId: 'sp1' });
    expect(b.calls).toEqual(['ytmsearch:The Weeknd Blinding Lights']);
  });

  it('falls back to ytsearch when ytmsearch finds nothing acceptable', async () => {
    const spotify: SpotifyCatalogue = { searchTracks: async () => [meta()], getTrack: vi.fn(), getAlbum: vi.fn(), getPlaylist: vi.fn() };
    const b = backend((id) =>
      id.startsWith('ytmsearch:') ? ({ type: 'empty', tracks: [] } as LoadResult) : search(makeLavalinkTrack({ title: 'Blinding Lights', author: 'The Weeknd', lengthMs: 200_000 })),
    );
    const out = await new TrackResolver({ backend: b, spotify, maxPlaylistTracks: 50 }).resolve('blinding lights', requester);
    expect(out.tracks).toHaveLength(1);
    expect(b.calls[1]?.startsWith('ytsearch:')).toBe(true);
  });

  it('falls back to YouTube with a notice when Spotify is down', async () => {
    const spotify: SpotifyCatalogue = {
      searchTracks: async () => {
        throw new SpotifyAccessError('down', 503);
      },
      getTrack: vi.fn(),
      getAlbum: vi.fn(),
      getPlaylist: vi.fn(),
    };
    const b = backend(() => search(makeLavalinkTrack({ title: 'Anything' })));
    const out = await new TrackResolver({ backend: b, spotify, maxPlaylistTracks: 50 }).resolve('x', requester);
    expect(out.tracks).toHaveLength(1);
    expect(out.notice).toMatch(/Spotify/);
  });

  it('falls back to YouTube when Spotify has no result', async () => {
    const spotify: SpotifyCatalogue = { searchTracks: async () => [], getTrack: vi.fn(), getAlbum: vi.fn(), getPlaylist: vi.fn() };
    const b = backend(() => search(makeLavalinkTrack({ title: 'Obscure' })));
    const out = await new TrackResolver({ backend: b, spotify, maxPlaylistTracks: 50 }).resolve('obscure', requester);
    expect(out.notice).toMatch(/No Spotify result/);
  });

  it('tells the user when no acceptable audio match exists', async () => {
    const spotify: SpotifyCatalogue = { searchTracks: async () => [meta()], getTrack: vi.fn(), getAlbum: vi.fn(), getPlaylist: vi.fn() };
    const b = backend(() => search(makeLavalinkTrack({ title: 'Nothing like it', author: 'Nobody' })));
    await expect(new TrackResolver({ backend: b, spotify, maxPlaylistTracks: 50 }).resolve('x', requester)).rejects.toMatchObject({
      code: 'NO_MATCH',
    });
  });
});

describe('TrackResolver: URLs', () => {
  it('loads a YouTube video link directly', async () => {
    const b = backend(() => ({ type: 'track', tracks: [makeLavalinkTrack({ title: 'Never Gonna Give You Up' })] }));
    const out = await new TrackResolver({ backend: b, spotify: null, maxPlaylistTracks: 50 }).resolve(`https://youtu.be/${YT}`, requester);
    expect(out.tracks[0]?.title).toBe('Never Gonna Give You Up');
    expect(b.calls).toEqual([`https://www.youtube.com/watch?v=${YT}`]);
  });

  it('caps YouTube playlists and says so', async () => {
    const tracks = Array.from({ length: 8 }, () => makeLavalinkTrack());
    const b = backend(() => ({ type: 'playlist', name: 'Mix', tracks }));
    const out = await new TrackResolver({ backend: b, spotify: null, maxPlaylistTracks: 5 }).resolve(
      'https://www.youtube.com/playlist?list=PLabc123456',
      requester,
    );
    expect(out.tracks).toHaveLength(5);
    expect(out.collection).toEqual({ name: 'Mix', kind: 'playlist', total: 8 });
    expect(out.notice).toMatch(/first 5/);
  });

  it('maps load errors to friendly messages', async () => {
    const b = backend(() => ({ type: 'error', tracks: [], message: 'Sign in to confirm you are not a bot' }));
    await expect(new TrackResolver({ backend: b, spotify: null, maxPlaylistTracks: 5 }).resolve(`https://youtu.be/${YT}`, requester)).rejects.toMatchObject({
      code: 'LOAD_FAILED',
    });
    expect(explainLoadError('This video is private')).toMatch(/private/);
    expect(explainLoadError('age restricted')).toMatch(/age/);
    expect(explainLoadError('something else')).toMatch(/couldn't load/);
  });

  it('reports empty results for a video link', async () => {
    const b = backend(() => ({ type: 'empty', tracks: [] }));
    await expect(new TrackResolver({ backend: b, spotify: null, maxPlaylistTracks: 5 }).resolve(`https://youtu.be/${YT}`, requester)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('refuses unsupported links without calling the backend', async () => {
    const b = backend(() => search());
    await expect(new TrackResolver({ backend: b, spotify: null, maxPlaylistTracks: 5 }).resolve('https://example.com/a', requester)).rejects.toMatchObject({
      code: 'UNSUPPORTED_URL',
    });
    expect(b.calls).toEqual([]);
  });

  it('refuses Spotify links when Spotify is not configured', async () => {
    const b = backend(() => search());
    await expect(
      new TrackResolver({ backend: b, spotify: null, maxPlaylistTracks: 5 }).resolve(`https://open.spotify.com/track/${SP}`, requester),
    ).rejects.toMatchObject({ code: 'SPOTIFY_DISABLED' });
  });
});

describe('TrackResolver: Spotify collections', () => {
  const okBackend = () =>
    backend((id) => {
      const title = id.split(' ').slice(2).join(' ').replace(/^ytm?search:/, '');
      return search(makeLavalinkTrack({ title, author: 'Artist', lengthMs: 200_000 }));
    });

  it('matches album tracks and reports unmatched ones', async () => {
    const spotify: SpotifyCatalogue = {
      searchTracks: vi.fn(),
      getTrack: vi.fn(),
      getAlbum: async () => ({
        kind: 'album',
        name: 'Album',
        total: 3,
        tracks: [
          meta({ id: '1', title: 'Alpha', artists: ['Artist'] }),
          meta({ id: '2', title: 'Beta', artists: ['Artist'] }),
          meta({ id: '3', title: 'Gamma', artists: ['Artist'] }),
        ],
      }),
      getPlaylist: vi.fn(),
    };
    const b = backend((id) => {
      if (id.includes('Beta')) return search(makeLavalinkTrack({ title: 'Unrelated', author: 'Nobody' }));
      const title = id.includes('Alpha') ? 'Alpha' : 'Gamma';
      return search(makeLavalinkTrack({ title, author: 'Artist', lengthMs: 200_000 }));
    });
    const out = await new TrackResolver({ backend: b, spotify, maxPlaylistTracks: 50 }).resolve(`https://open.spotify.com/album/${SP}`, requester);
    expect(out.tracks.map((t) => t.title)).toEqual(['Alpha', 'Gamma']);
    expect(out.skipped).toBe(1);
    expect(out.notice).toMatch(/1 could not be matched/);
  });

  it('explains a denied playlist', async () => {
    const spotify: SpotifyCatalogue = {
      searchTracks: vi.fn(),
      getTrack: vi.fn(),
      getAlbum: vi.fn(),
      getPlaylist: async () => {
        throw new SpotifyAccessError('forbidden', 403);
      },
    };
    await expect(
      new TrackResolver({ backend: okBackend(), spotify, maxPlaylistTracks: 50 }).resolve(`https://open.spotify.com/playlist/${SP}`, requester),
    ).rejects.toMatchObject({ code: 'SPOTIFY_PLAYLIST_DENIED' });
  });

  it('maps Spotify 404 and 429 on tracks', async () => {
    const make = (status: number): SpotifyCatalogue => ({
      searchTracks: vi.fn(),
      getTrack: async () => {
        throw new SpotifyAccessError('x', status);
      },
      getAlbum: vi.fn(),
      getPlaylist: vi.fn(),
    });
    const url = `https://open.spotify.com/track/${SP}`;
    await expect(new TrackResolver({ backend: okBackend(), spotify: make(404), maxPlaylistTracks: 5 }).resolve(url, requester)).rejects.toMatchObject({ code: 'SPOTIFY_NOT_FOUND' });
    await expect(new TrackResolver({ backend: okBackend(), spotify: make(429), maxPlaylistTracks: 5 }).resolve(url, requester)).rejects.toMatchObject({ code: 'SPOTIFY_RATE_LIMIT' });
    await expect(new TrackResolver({ backend: okBackend(), spotify: make(500), maxPlaylistTracks: 5 }).resolve(url, requester)).rejects.toMatchObject({ code: 'SPOTIFY_ERROR' });
  });
});
