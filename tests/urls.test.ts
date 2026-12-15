import { describe, expect, it } from 'vitest';
import { parseInput } from '../src/music/resolve/urls.js';

const SP = '4uLU6hMCjMI75M1A2tKUQC';
const YT = 'dQw4w9WgXcQ';

describe('parseInput: YouTube', () => {
  it.each([
    [`https://www.youtube.com/watch?v=${YT}`],
    [`https://youtube.com/watch?v=${YT}&t=42s`],
    [`https://m.youtube.com/watch?v=${YT}`],
    [`https://music.youtube.com/watch?v=${YT}`],
    [`https://youtu.be/${YT}?si=abc`],
    [`https://www.youtube.com/shorts/${YT}`],
    [`https://www.youtube.com/embed/${YT}`],
    [`<https://www.youtube.com/watch?v=${YT}>`],
  ])('recognises %s', (url) => {
    expect(parseInput(url)).toMatchObject({ type: 'youtube-video', id: YT, url: `https://www.youtube.com/watch?v=${YT}` });
  });

  it('plays only the video when a watch link also carries a list', () => {
    expect(parseInput(`https://www.youtube.com/watch?v=${YT}&list=PLabc123`).type).toBe('youtube-video');
  });

  it('recognises pure playlist links', () => {
    expect(parseInput('https://www.youtube.com/playlist?list=PLabc123456')).toMatchObject({
      type: 'youtube-playlist',
      listId: 'PLabc123456',
    });
  });

  it('rejects malformed YouTube ids', () => {
    expect(parseInput('https://www.youtube.com/watch?v=short').type).toBe('unsupported-url');
    expect(parseInput('https://youtu.be/').type).toBe('unsupported-url');
  });
});

describe('parseInput: Spotify', () => {
  it.each([
    [`https://open.spotify.com/track/${SP}`, 'track'],
    [`https://open.spotify.com/track/${SP}?si=xyz`, 'track'],
    [`https://open.spotify.com/intl-de/track/${SP}`, 'track'],
    [`https://open.spotify.com/album/${SP}`, 'album'],
    [`https://open.spotify.com/playlist/${SP}`, 'playlist'],
    [`spotify:track:${SP}`, 'track'],
    [`spotify:playlist:${SP}`, 'playlist'],
  ])('recognises %s', (input, kind) => {
    expect(parseInput(input)).toEqual({ type: 'spotify', kind, id: SP });
  });

  it('rejects ids that are not 22 base62 characters', () => {
    expect(parseInput('https://open.spotify.com/track/abc').type).toBe('unsupported-url');
    expect(parseInput('spotify:track:abc').type).toBe('text');
  });

  it('does not support artists or podcasts', () => {
    expect(parseInput(`https://open.spotify.com/artist/${SP}`).type).toBe('unsupported-url');
    expect(parseInput(`https://open.spotify.com/episode/${SP}`).type).toBe('unsupported-url');
  });
});

describe('parseInput: other', () => {
  it('treats plain words as a search', () => {
    expect(parseInput('  daft punk one more time ')).toEqual({ type: 'text', query: 'daft punk one more time' });
  });
  it('empty input is an empty search', () => {
    expect(parseInput('   ')).toEqual({ type: 'text', query: '' });
  });
  it('flags unsupported hosts', () => {
    expect(parseInput('https://soundcloud.com/a/b')).toEqual({ type: 'unsupported-url', host: 'soundcloud.com' });
  });
  it('does not mistake look-alike hosts for YouTube', () => {
    expect(parseInput(`https://youtube.com.evil.example/watch?v=${YT}`).type).toBe('unsupported-url');
    expect(parseInput(`https://notyoutube.com/watch?v=${YT}`).type).toBe('unsupported-url');
  });
  it('treats invalid URLs as text', () => {
    expect(parseInput('http://').type).toBe('text');
  });
});
