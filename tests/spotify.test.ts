import { describe, expect, it, vi } from 'vitest';
import { SpotifyAccessError, SpotifyClient } from '../src/integrations/spotify/SpotifyClient.js';

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

const rawTrack = (id: string, name = 'Song') => ({
  id,
  name,
  duration_ms: 180_000,
  type: 'track',
  artists: [{ name: 'Artist' }],
  album: { name: 'Album', images: [{ url: 'https://img/300', width: 300 }] },
  external_urls: { spotify: `https://open.spotify.com/track/${id}` },
});

function client(handler: (url: string, init?: RequestInit) => Response | Promise<Response>, extra: Partial<ConstructorParameters<typeof SpotifyClient>[0]> = {}) {
  const calls: string[] = [];
  const fetchImpl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push(url);
    if (url.includes('accounts.spotify.com')) return json({ access_token: 'tok', expires_in: 3600 });
    return handler(url, init);
  }) as unknown as typeof fetch;
  const spotify = new SpotifyClient({ clientId: 'id', clientSecret: 'secret', fetchImpl, sleep: async () => undefined, ...extra });
  return { spotify, calls, fetchImpl };
}

describe('SpotifyClient', () => {
  it('searches, maps results, caps limit at 10 and caches', async () => {
    const { spotify, calls } = client(() => json({ tracks: { items: [rawTrack('a'), null, rawTrack('b')] } }));
    const first = await spotify.searchTracks('hello world', 50);
    expect(first.map((t) => t.id)).toEqual(['a', 'b']);
    expect(first[0]).toMatchObject({ title: 'Song', artists: ['Artist'], album: 'Album', durationMs: 180_000 });
    expect(calls.find((c) => c.includes('/search'))).toContain('limit=10');
    await spotify.searchTracks('HELLO world', 50);
    expect(calls.filter((c) => c.includes('/search'))).toHaveLength(1);
  });

  it('sends client credentials as Basic auth and reuses the token', async () => {
    const { spotify, fetchImpl } = client(() => json({ tracks: { items: [] } }));
    await spotify.searchTracks('a');
    await spotify.searchTracks('b');
    const tokenCalls = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls.filter(([u]) => String(u).includes('accounts.spotify.com'));
    expect(tokenCalls).toHaveLength(1);
    const init = tokenCalls[0]?.[1] as RequestInit;
    expect((init.headers as Record<string, string>).Authorization).toBe(`Basic ${Buffer.from('id:secret').toString('base64')}`);
  });

  it('coalesces concurrent token requests', async () => {
    const { spotify, fetchImpl } = client(() => json({ tracks: { items: [] } }));
    await Promise.all([spotify.searchTracks('a'), spotify.searchTracks('b'), spotify.searchTracks('c')]);
    const tokenCalls = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls.filter(([u]) => String(u).includes('accounts.spotify.com'));
    expect(tokenCalls).toHaveLength(1);
  });

  it('refreshes an expired token', async () => {
    let now = 0;
    const { spotify, fetchImpl } = client(() => json({ tracks: { items: [] } }), { now: () => now });
    await spotify.searchTracks('a');
    now += 3_600_000;
    await spotify.searchTracks('b');
    const tokenCalls = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls.filter(([u]) => String(u).includes('accounts.spotify.com'));
    expect(tokenCalls).toHaveLength(2);
  });

  it('reports rejected credentials', async () => {
    const fetchImpl = vi.fn(async () => json({ error: 'invalid_client' }, 400)) as unknown as typeof fetch;
    const spotify = new SpotifyClient({ clientId: 'x', clientSecret: 'y', fetchImpl });
    await expect(spotify.searchTracks('a')).rejects.toBeInstanceOf(SpotifyAccessError);
  });

  it('retries once after a short 429', async () => {
    let n = 0;
    const { spotify } = client(() => (++n === 1 ? json({}, 429, { 'retry-after': '1' }) : json({ tracks: { items: [rawTrack('a')] } })));
    expect(await spotify.searchTracks('a')).toHaveLength(1);
    expect(n).toBe(2);
  });

  it('gives up on long rate limits and blocks further calls for a while', async () => {
    let now = 0;
    let n = 0;
    const { spotify } = client(() => { n++; return json({}, 429, { 'retry-after': '30' }); }, { now: () => now });
    await expect(spotify.searchTracks('a')).rejects.toMatchObject({ status: 429 });
    await expect(spotify.searchTracks('b')).rejects.toMatchObject({ status: 429 });
    expect(n).toBe(1);
    now += 31_000;
    await expect(spotify.searchTracks('c')).rejects.toMatchObject({ status: 429 });
    expect(n).toBe(2);
  });

  it('rejects unexpected response shapes', async () => {
    const { spotify } = client(() => json({ nope: true }));
    await expect(spotify.searchTracks('a')).rejects.toMatchObject({ status: 502 });
  });

  it('turns network errors into access errors', async () => {
    const { spotify } = client(() => { throw new Error('socket hang up'); });
    await expect(spotify.searchTracks('a')).rejects.toBeInstanceOf(SpotifyAccessError);
  });

  it('gets a track and passes the market', async () => {
    const { spotify, calls } = client(() => json(rawTrack('trackid')), { market: 'IN' });
    expect((await spotify.getTrack('trackid')).id).toBe('trackid');
    expect(calls.find((c) => c.includes('/tracks/trackid'))).toContain('market=IN');
  });

  it('skips local files and non-tracks', async () => {
    const { spotify } = client(() =>
      json({ tracks: { items: [{ ...rawTrack('a'), is_local: true }, { ...rawTrack('b'), type: 'episode' }, rawTrack('c')] } }),
    );
    expect((await spotify.searchTracks('x')).map((t) => t.id)).toEqual(['c']);
  });

  it('reads albums with pagination and respects the cap', async () => {
    const t = (id: string) => ({ id, name: id, duration_ms: 1000, type: 'track', artists: [{ name: 'A' }] });
    const { spotify } = client((url) => {
      if (url.includes('offset=2')) return json({ items: [t('3'), t('4')], next: null });
      return json({ name: 'Alb', images: [], total_tracks: 4, tracks: { items: [t('1'), t('2')], next: 'https://api.spotify.com/v1/albums/x/tracks?offset=2' } });
    });
    const album = await spotify.getAlbum('x', 3);
    expect(album.tracks.map((x) => x.id)).toEqual(['1', '2', '3']);
    expect(album.total).toBe(4);
    expect(album.tracks[0]?.album).toBe('Alb');
  });

  it('reads playlists from the /items endpoint and accepts both item and track keys', async () => {
    const { spotify, calls } = client((url) => {
      if (url.includes('/items')) return json({ items: [{ item: rawTrack('a') }, { track: rawTrack('b') }, { item: null }], total: 3, next: null });
      return json({ name: 'My Mix' });
    });
    const pl = await spotify.getPlaylist('plid', 50);
    expect(pl.name).toBe('My Mix');
    expect(pl.tracks.map((t) => t.id)).toEqual(['a', 'b']);
    expect(calls.some((c) => c.includes('/playlists/plid/items'))).toBe(true);
  });

  it('falls back to the legacy /tracks endpoint on 404', async () => {
    const { spotify } = client((url) => {
      if (url.includes('/items')) return json({}, 404);
      if (url.includes('/tracks?')) return json({ items: [{ track: rawTrack('a') }], total: 1, next: null });
      return json({ name: 'Legacy' });
    });
    expect((await spotify.getPlaylist('plid', 50)).tracks).toHaveLength(1);
  });

  it('surfaces forbidden playlists as access errors', async () => {
    const { spotify } = client((url) => (url.includes('/items') ? json({}, 403) : json({ name: 'Private' })));
    await expect(spotify.getPlaylist('plid', 50)).rejects.toMatchObject({ status: 403 });
  });
});
