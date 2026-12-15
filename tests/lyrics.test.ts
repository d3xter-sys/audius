import { describe, expect, it, vi } from 'vitest';
import { findCurrentLineIndex, lrcToPlain, parseLrc, renderSyncedWindow } from '../src/integrations/lyrics/lrc.js';
import { paginateText } from '../src/integrations/lyrics/paginate.js';
import { cleanTitle, lyricsQueryFor } from '../src/integrations/lyrics/metadata.js';
import { LrclibProvider, LyricsProviderError, type LyricsResult } from '../src/integrations/lyrics/LrclibProvider.js';
import { LyricsService } from '../src/integrations/lyrics/LyricsService.js';
import { LyricsPageStore } from '../src/integrations/lyrics/LyricsPageStore.js';
import { makeTrack } from './helpers.js';

describe('LRC parsing', () => {
  const lrc = ['[ar:Artist]', '[ti:Title]', '[00:12.00]First', '[00:05.50]Zero', '[01:02.345]Third', '[00:20]Fourth', 'not a lyric line'].join('\n');

  it('parses, sorts and ignores metadata tags', () => {
    const lines = parseLrc(lrc);
    expect(lines.map((l) => l.text)).toEqual(['Zero', 'First', 'Fourth', 'Third']);
    expect(lines[0]?.timeMs).toBe(5500);
    expect(lines[3]?.timeMs).toBe(62_345);
  });

  it('supports multiple timestamps on one line', () => {
    const lines = parseLrc('[00:10.00][00:30.00]Chorus');
    expect(lines).toEqual([
      { timeMs: 10_000, text: 'Chorus' },
      { timeMs: 30_000, text: 'Chorus' },
    ]);
  });

  it('applies the offset tag', () => {
    expect(parseLrc('[offset:500]\n[00:10.00]Line')[0]?.timeMs).toBe(9500);
    expect(parseLrc('[offset:-500]\n[00:10.00]Line')[0]?.timeMs).toBe(10_500);
  });

  it('keeps empty lines as instrumental markers and handles CRLF', () => {
    const lines = parseLrc('[00:01.00]A\r\n[00:02.00]\r\n[00:03.00]B');
    expect(lines.map((l) => l.text)).toEqual(['A', '', 'B']);
  });

  it('never goes negative', () => {
    expect(parseLrc('[offset:5000]\n[00:01.00]Line')[0]?.timeMs).toBe(0);
  });

  it('finds the current line by position', () => {
    const lines = parseLrc('[00:05.00]a\n[00:10.00]b\n[00:15.00]c');
    expect(findCurrentLineIndex(lines, 0)).toBe(-1);
    expect(findCurrentLineIndex(lines, 5000)).toBe(0);
    expect(findCurrentLineIndex(lines, 9999)).toBe(0);
    expect(findCurrentLineIndex(lines, 10_000)).toBe(1);
    expect(findCurrentLineIndex(lines, 999_999)).toBe(2);
    expect(findCurrentLineIndex([], 5)).toBe(-1);
  });

  it('renders a window with the current line highlighted', () => {
    const lines = parseLrc('[00:01.00]one\n[00:02.00]two\n[00:03.00]\n[00:04.00]four');
    const out = renderSyncedWindow(lines, 1);
    expect(out).toContain('▸ **two**');
    expect(out).toContain('♪');
    expect(out).not.toContain('**one**');
    expect(renderSyncedWindow(lines, -1)).toContain('one');
    expect(renderSyncedWindow([], 0)).toBe('');
  });

  it('converts to plain text', () => {
    expect(lrcToPlain(parseLrc('[00:01.00]a\n[00:02.00]b'))).toBe('a\nb');
  });
});

describe('paginateText', () => {
  it('keeps short text on one page', () => expect(paginateText('a\nb')).toEqual(['a\nb']));
  it('splits on line boundaries within the limit', () => {
    const text = Array.from({ length: 50 }, (_, i) => `line number ${i}`).join('\n');
    const pages = paginateText(text, 100);
    expect(pages.length).toBeGreaterThan(1);
    for (const p of pages) expect(p.length).toBeLessThanOrEqual(100);
    expect(pages.join('\n')).toBe(text);
  });
  it('hard-splits pathological lines', () => {
    const pages = paginateText('x'.repeat(250), 100);
    expect(pages.map((p) => p.length)).toEqual([100, 100, 50]);
  });
  it('always returns at least one page', () => expect(paginateText('')).toEqual(['']));
});

describe('lyrics query building', () => {
  it('cleans YouTube title noise', () => {
    expect(cleanTitle('Song Name (Official Video) [HD]')).toBe('Song Name');
    expect(cleanTitle('Song Name (feat. Someone) | Channel')).toBe('Song Name');
    expect(cleanTitle('Song Name Lyrics')).toBe('Song Name');
  });

  it('splits "Artist - Title" for YouTube tracks', () => {
    const q = lyricsQueryFor(makeTrack({ title: 'Daft Punk - One More Time (Official Video)', artist: 'Daft Punk', durationMs: 320_000 }));
    expect(q).toEqual({ title: 'One More Time', artist: 'Daft Punk', durationSec: 320 });
  });

  it('uses the channel name when the title has no artist', () => {
    const q = lyricsQueryFor(makeTrack({ title: 'Blinding Lights', artist: 'The Weeknd - Topic' }));
    expect(q.artist).toBe('The Weeknd');
  });

  it('trusts Spotify metadata and uses the primary artist', () => {
    const q = lyricsQueryFor(makeTrack({ title: 'Song', artist: 'Main, Featured', spotifyId: 'sp', album: 'Alb' }));
    expect(q).toMatchObject({ title: 'Song', artist: 'Main', album: 'Alb' });
  });
});

function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

const query = { title: 'Blinding Lights', artist: 'The Weeknd', durationSec: 200 };

describe('LrclibProvider', () => {
  it('uses /get first, sends a User-Agent and prefers synced lyrics', async () => {
    const fetchImpl = vi.fn(async () =>
      response({ trackName: 'Blinding Lights', artistName: 'The Weeknd', plainLyrics: 'plain', syncedLyrics: '[00:01.00]synced' }),
    ) as unknown as typeof fetch;
    const provider = new LrclibProvider({ userAgent: 'AUDIUS/test', fetchImpl });
    const result = await provider.find(query);
    expect(result?.synced).toEqual([{ timeMs: 1000, text: 'synced' }]);
    expect(result?.plain).toBe('plain');
    const [url, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/api/get?');
    expect(url).toContain('duration=200');
    expect((init.headers as Record<string, string>)['User-Agent']).toBe('AUDIUS/test');
  });

  it('falls back to search when /get is 404', async () => {
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('/get?')) return response({}, 404);
      return response([
        { trackName: 'Blinding Lights (Karaoke)', artistName: 'Someone', duration: 200, plainLyrics: 'nope' },
        { trackName: 'Blinding Lights', artistName: 'The Weeknd', duration: 201, plainLyrics: 'right one' },
      ]);
    }) as unknown as typeof fetch;
    const result = await new LrclibProvider({ userAgent: 'ua', fetchImpl }).find(query);
    expect(result?.plain).toBe('right one');
  });

  it('returns plain lyrics when only plain exist (synced fallback to plain)', async () => {
    const fetchImpl = vi.fn(async () => response({ trackName: 'x', artistName: 'y', plainLyrics: 'only plain', syncedLyrics: null })) as unknown as typeof fetch;
    const result = await new LrclibProvider({ userAgent: 'ua', fetchImpl }).find(query);
    expect(result?.synced).toBeNull();
    expect(result?.plain).toBe('only plain');
  });

  it('derives plain text from synced lyrics when plain is missing', async () => {
    const fetchImpl = vi.fn(async () => response({ trackName: 'x', artistName: 'y', plainLyrics: null, syncedLyrics: '[00:01.00]a\n[00:02.00]b' })) as unknown as typeof fetch;
    const result = await new LrclibProvider({ userAgent: 'ua', fetchImpl }).find(query);
    expect(result?.plain).toBe('a\nb');
  });

  it('returns null when nothing matches and caches the miss', async () => {
    const fetchImpl = vi.fn(async (input: string | URL | Request) => (String(input).includes('/get?') ? response({}, 404) : response([]))) as unknown as typeof fetch;
    const provider = new LrclibProvider({ userAgent: 'ua', fetchImpl });
    expect(await provider.find(query)).toBeNull();
    const calls = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls.length;
    expect(await provider.find(query)).toBeNull();
    expect((fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls.length).toBe(calls);
  });

  it('caches hits and shares in-flight requests', async () => {
    const fetchImpl = vi.fn(async () => response({ trackName: 'x', artistName: 'y', plainLyrics: 'l' })) as unknown as typeof fetch;
    const provider = new LrclibProvider({ userAgent: 'ua', fetchImpl });
    await Promise.all([provider.find(query), provider.find(query)]);
    await provider.find(query);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('reports outages as LyricsProviderError after one retry', async () => {
    const fetchImpl = vi.fn(async () => response({}, 503)) as unknown as typeof fetch;
    await expect(new LrclibProvider({ userAgent: 'ua', fetchImpl }).find(query)).rejects.toBeInstanceOf(LyricsProviderError);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('reports network failures and rate limits', async () => {
    const down = vi.fn(async () => { throw new Error('ECONNREFUSED'); }) as unknown as typeof fetch;
    await expect(new LrclibProvider({ userAgent: 'ua', fetchImpl: down }).find(query)).rejects.toBeInstanceOf(LyricsProviderError);
    const limited = vi.fn(async () => response({}, 429)) as unknown as typeof fetch;
    await expect(new LrclibProvider({ userAgent: 'ua', fetchImpl: limited }).find(query)).rejects.toThrow(/rate limiting/);
  });

  it('rejects malformed payloads', async () => {
    const fetchImpl = vi.fn(async () => response({ id: 'not-a-number', plainLyrics: 5 })) as unknown as typeof fetch;
    await expect(new LrclibProvider({ userAgent: 'ua', fetchImpl }).find(query)).rejects.toBeInstanceOf(LyricsProviderError);
  });
});

describe('LyricsService', () => {
  const result = (over: Partial<LyricsResult> = {}): LyricsResult => ({
    source: 'LRCLIB', title: 't', artist: 'a', plain: 'plain text', synced: null, instrumental: false, ...over,
  });

  it('returns lyrics for a track', async () => {
    const svc = new LyricsService({ find: async () => result() });
    expect((await svc.forTrack(makeTrack())).plain).toBe('plain text');
  });

  it('turns "none found" into a friendly error', async () => {
    const svc = new LyricsService({ find: async () => null });
    await expect(svc.forTrack(makeTrack())).rejects.toMatchObject({ code: 'LYRICS_NOT_FOUND' });
  });

  it('turns provider outages into a friendly error', async () => {
    const svc = new LyricsService({ find: async () => { throw new LyricsProviderError('down'); } });
    await expect(svc.forTrack(makeTrack())).rejects.toMatchObject({ code: 'LYRICS_UNAVAILABLE' });
  });

  it('explains instrumentals', async () => {
    const svc = new LyricsService({ find: async () => result({ plain: null, instrumental: true }) });
    await expect(svc.forTrack(makeTrack())).rejects.toMatchObject({ code: 'LYRICS_INSTRUMENTAL' });
  });

  it('does not swallow unexpected errors', async () => {
    const svc = new LyricsService({ find: async () => { throw new TypeError('bug'); } });
    await expect(svc.forTrack(makeTrack())).rejects.toBeInstanceOf(TypeError);
  });
});

describe('LyricsPageStore', () => {
  it('stores and retrieves pages by id', () => {
    const store = new LyricsPageStore();
    const id = store.put({ title: 't', artist: 'a', pages: ['p1', 'p2'] });
    expect(store.get(id)?.pages).toEqual(['p1', 'p2']);
    expect(store.get('missing')).toBeUndefined();
  });
});
