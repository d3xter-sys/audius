import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../src/config/env.js';

const base = { DISCORD_TOKEN: 'a'.repeat(30) + '.' + 'b'.repeat(10), LAVALINK_PASSWORD: 'lavalink-secret' };

describe('loadConfig', () => {
  it('applies defaults', () => {
    const c = loadConfig(base);
    expect(c.prefix).toBe('!');
    expect(c.lavalink).toMatchObject({ host: expect.any(String), port: expect.any(Number) });
    expect(c.spotify).toBeNull();
    expect(c.databaseUrl).toBeNull();
    expect(c.maxQueueSize).toBe(500);
  });

  it('uses "<prefix>help" as the status unless BOT_STATUS is set', () => {
    expect(loadConfig(base).statusText).toBe('!help');
    expect(loadConfig({ ...base, BOT_PREFIX: '?' }).statusText).toBe('?help');
    expect(loadConfig({ ...base, BOT_STATUS: '  made by @d3xter  ' }).statusText).toBe('made by @d3xter');
    expect(loadConfig({ ...base, BOT_STATUS: '   ' }).statusText).toBe('!help');
  });

  it('defaults searches to YouTube then SoundCloud and parses SEARCH_SOURCES', () => {
    expect(loadConfig(base).searchPrefixes).toEqual(['ytmsearch:', 'ytsearch:', 'scsearch:']);
    expect(loadConfig({ ...base, SEARCH_SOURCES: 'soundcloud, youtube' }).searchPrefixes).toEqual(['scsearch:', 'ytsearch:']);
    expect(() => loadConfig({ ...base, SEARCH_SOURCES: 'spotify' })).toThrow(/unknown source/);
  });

  it('requires a Discord token', () => {
    expect(() => loadConfig({})).toThrow(ConfigError);
    expect(() => loadConfig({ DISCORD_TOKEN: '   ' })).toThrow(/DISCORD_TOKEN/);
  });

  it('treats empty strings as unset', () => {
    const c = loadConfig({ ...base, SPOTIFY_CLIENT_ID: '', SPOTIFY_CLIENT_SECRET: '', DATABASE_URL: '' });
    expect(c.spotify).toBeNull();
    expect(c.databaseUrl).toBeNull();
  });

  it('requires Spotify credentials as a pair', () => {
    expect(() => loadConfig({ ...base, SPOTIFY_CLIENT_ID: 'x' })).toThrow(/together/);
    expect(() => loadConfig({ ...base, SPOTIFY_CLIENT_SECRET: 'x' })).toThrow(/together/);
    expect(loadConfig({ ...base, SPOTIFY_CLIENT_ID: 'x', SPOTIFY_CLIENT_SECRET: 'y' }).spotify).toMatchObject({ clientId: 'x', clientSecret: 'y' });
  });

  it('validates numbers and reports every problem', () => {
    try {
      loadConfig({ ...base, LAVALINK_PORT: 'abc', MAX_QUEUE_SIZE: '1' });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      expect((error as ConfigError).issues.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('does not leak the token in error messages', () => {
    try {
      loadConfig({ DISCORD_TOKEN: 'super-secret-token-value-that-is-long-enough', LAVALINK_PASSWORD: 'p', LAVALINK_PORT: 'bad' });
    } catch (error) {
      expect(String((error as Error).message)).not.toContain('super-secret-token-value');
    }
  });

  it('parses booleans and overrides', () => {
    const c = loadConfig({ ...base, LAVALINK_SECURE: 'true', BOT_PREFIX: '?', HEALTH_PORT: '0', SPOTIFY_MARKET: 'IN' });
    expect(c.lavalink.secure).toBe(true);
    expect(c.prefix).toBe('?');
    expect(c.healthPort).toBe(0);
  });
});
